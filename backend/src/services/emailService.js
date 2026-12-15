import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import nodemailer from "nodemailer";

/**
 * RoseSparke Email Delivery Service
 *
 * Delivery priority:
 * 1. Brevo Transactional Email HTTPS API (BREVO_API_KEY) — Port 443, works on Render Free Tier
 * 2. Resend Transactional Email HTTPS API (RESEND_API_KEY) — Port 443, works on Render Free Tier
 * 3. Hardened Nodemailer SMTP (SMTP_USER/SMTP_PASS) — IPv4-first with Port 465 -> 587 failover
 * 4. Dev console simulation fallback if no provider is configured
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMAIL_LOGO_PATH = path.resolve(__dirname, "../assets/rosesparke-email-logo.png");
const EMAIL_LOGO_CID = "rosesparke-logo@rosesparke.com";
const RESEND_LOGO_CID = "rosesparke-logo";
const HTTP_TIMEOUT_MS = 15000;

const maskEmailForLog = (email) => {
  const clean = String(email || "").trim();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return "[redacted]";
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
};

const stripHeaderInjection = (value) =>
  String(value || "")
    .replace(/[\r\n"]/g, "")
    .trim();

const stripMatchingOuterQuotes = (value) => {
  let out = String(value || "").trim();
  while (
    out.length >= 2 &&
    ((out.startsWith('"') && out.endsWith('"')) ||
      (out.startsWith("'") && out.endsWith("'")))
  ) {
    out = out.slice(1, -1).trim();
  }
  return out;
};

const cleanEnvValue = (value) => stripMatchingOuterQuotes(value);

const isPlaceholderValue = (value) => {
  const clean = cleanEnvValue(value);
  return (
    !clean ||
    /^your_/i.test(clean) ||
    /^<.+>$/.test(clean) ||
    /placeholder/i.test(clean)
  );
};

const getBrevoApiKey = () => {
  const key = cleanEnvValue(process.env.BREVO_API_KEY).replace(/^Bearer\s+/i, "").trim();
  return isPlaceholderValue(key) ? "" : key;
};

const getResendApiKey = () => {
  const key = cleanEnvValue(process.env.RESEND_API_KEY).replace(/^Bearer\s+/i, "").trim();
  return isPlaceholderValue(key) ? "" : key;
};

const isAllowSandboxInProd = () =>
  cleanEnvValue(process.env.ALLOW_SANDBOX_IN_PROD).toLowerCase() === "true";

const SMTP_CONNECTION_TIMEOUT_MS = 8000;
const SMTP_GREETING_TIMEOUT_MS = 8000;
const SMTP_SOCKET_TIMEOUT_MS = 15000;

let cachedSmtpTransporter = null;
let cachedSmtpKey = "";
let cachedLogoBuffer = undefined;

const getEmailLogoBuffer = () => {
  if (cachedLogoBuffer !== undefined) {
    return cachedLogoBuffer;
  }
  try {
    if (fs.existsSync(EMAIL_LOGO_PATH)) {
      cachedLogoBuffer = fs.readFileSync(EMAIL_LOGO_PATH);
      return cachedLogoBuffer;
    }
  } catch (error) {
    console.warn(`[Email Service] Failed to read email logo asset: ${error.message}`);
  }
  cachedLogoBuffer = null;
  return null;
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const isPublicHttpsOrigin = (value) => {
  if (!value || typeof value !== "string") return "";
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return "";
    return parsed.origin;
  } catch {
    return "";
  }
};

export const resolvePublicLogoUrl = () => {
  const explicit = (process.env.EMAIL_LOGO_URL || "").trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol === "https:") return parsed.toString();
    } catch {
      // Ignore invalid EMAIL_LOGO_URL
    }
  }

  const candidateOrigins = [
    process.env.CLIENT_URL,
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
  ];

  for (const candidate of candidateOrigins) {
    const origin = isPublicHttpsOrigin(candidate);
    if (origin) {
      return `${origin}/rosesparke-email-logo.png`;
    }
  }

  return "";
};

export const parseFromAddress = (rawFrom, fallbackEmail = "") => {
  const raw = stripHeaderInjection(stripMatchingOuterQuotes(rawFrom));
  const fallback = stripHeaderInjection(stripMatchingOuterQuotes(fallbackEmail));

  if (raw) {
    const angleMatch = raw.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>$/);
    if (angleMatch) {
      const parsedName =
        stripHeaderInjection(angleMatch[1]).replace(/^['"]|['"]$/g, "").trim() || "RoseSparke";
      const parsedEmail = stripHeaderInjection(angleMatch[2]);
      return {
        name: parsedName,
        email: parsedEmail,
        formatted: `"${parsedName}" <${parsedEmail}>`,
      };
    }

    if (/^[^\s<>@]+@[^\s<>@]+$/.test(raw)) {
      return {
        name: "RoseSparke",
        email: raw,
        formatted: `"RoseSparke" <${raw}>`,
      };
    }
  }

  if (fallback && /^[^\s<>@]+@[^\s<>@]+$/.test(fallback)) {
    return {
      name: "RoseSparke",
      email: fallback,
      formatted: `"RoseSparke" <${fallback}>`,
    };
  }

  return { name: "RoseSparke", email: "", formatted: "" };
};

const fetchWithTimeout = async (url, options, timeoutMs = HTTP_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const getSmtpCredentials = () => {
  const user = cleanEnvValue(process.env.SMTP_USER) || cleanEnvValue(process.env.EMAIL_USER);
  let pass = cleanEnvValue(process.env.SMTP_PASS) || cleanEnvValue(process.env.EMAIL_PASS);
  const host = cleanEnvValue(process.env.SMTP_HOST);

  if (!user || !pass || isPlaceholderValue(user) || isPlaceholderValue(pass)) return null;

  const isGmail = !host || host.toLowerCase().includes("gmail.com");
  if (isGmail) {
    const stripped = pass.replace(/\s+/g, "");
    if (stripped.length === 16) {
      pass = stripped;
    }
  }

  return { user, pass, host, isGmail };
};

const getSmtpTransportConfigs = (creds) => {
  const baseTimeouts = {
    family: 4,
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    auth: {
      user: creds.user,
      pass: creds.pass,
    },
  };

  if (creds.host) {
    const port = Number(cleanEnvValue(process.env.SMTP_PORT)) || 587;
    const rawSecure = cleanEnvValue(process.env.SMTP_SECURE).toLowerCase();
    const secure = rawSecure !== "" ? rawSecure === "true" : port === 465;

    return [
      {
        label: `${creds.host}:${port}`,
        options: {
          host: creds.host,
          port,
          secure,
          ...(secure ? {} : { requireTLS: true }),
          ...baseTimeouts,
        },
      },
    ];
  }

  // Gmail default: try SMTPS 465 first, fail over to STARTTLS 587 on network/port issues
  return [
    {
      label: "smtp.gmail.com:465",
      options: {
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        ...baseTimeouts,
      },
    },
    {
      label: "smtp.gmail.com:587",
      options: {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        ...baseTimeouts,
      },
    },
  ];
};

const isRetryableSmtpNetworkError = (error) => {
  const code = String(error?.code || "").toUpperCase();
  const message = String(error?.message || "").toLowerCase();
  return (
    ["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN"].includes(
      code
    ) ||
    message.includes("timeout") ||
    message.includes("greeting never received") ||
    message.includes("socket close")
  );
};

const resetCachedSmtpTransporter = () => {
  if (cachedSmtpTransporter) {
    try {
      cachedSmtpTransporter.close();
    } catch {
      // ignore close errors
    }
  }
  cachedSmtpTransporter = null;
  cachedSmtpKey = "";
};

const sendViaBrevoApi = async ({ to, subject, textContent, buildHtml }) => {
  const apiKey = getBrevoApiKey();
  if (/^xsmtpsib-/i.test(apiKey)) {
    throw new Error(
      "BREVO_API_KEY contains a Brevo SMTP key (xsmtpsib-...). Generate an API v3 key (xkeysib-...) under Brevo -> Settings -> SMTP & API -> API Keys."
    );
  }

  const rawFrom = cleanEnvValue(process.env.BREVO_FROM) || cleanEnvValue(process.env.SMTP_FROM);
  const fallbackEmail = cleanEnvValue(process.env.SMTP_USER) || cleanEnvValue(process.env.EMAIL_USER);
  const sender = parseFromAddress(rawFrom, fallbackEmail);

  if (!sender.email) {
    throw new Error("Brevo sender email is not configured. Set BREVO_FROM or SMTP_USER.");
  }

  const publicLogoUrl = resolvePublicLogoUrl();
  const htmlContent = buildHtml({ logoSrc: publicLogoUrl });

  const response = await fetchWithTimeout("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender: { name: sender.name, email: sender.email },
      to: [{ email: to }],
      subject,
      textContent,
      htmlContent,
    }),
  });

  const bodyText = await response.text();
  let parsed = {};
  try {
    parsed = bodyText ? JSON.parse(bodyText) : {};
  } catch {
    parsed = { message: bodyText };
  }

  if (!response.ok) {
    throw new Error(
      `Brevo API HTTP ${response.status}: ${parsed.message || parsed.code || bodyText || "Request failed"}`
    );
  }

  const messageId = parsed.messageId || "brevo-accepted";
  console.log(`[Email Sent][Brevo HTTPS] Delivered to ${maskEmailForLog(to)} (MessageId: ${messageId})`);
  return { success: true, provider: "brevo", messageId };
};

const CONSUMER_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

const sendViaResendApi = async ({ to, subject, textContent, buildHtml }) => {
  const apiKey = getResendApiKey();
  const isProd = process.env.NODE_ENV === "production";
  const allowStagingOnboarding = isAllowSandboxInProd();
  const explicitResendFrom = cleanEnvValue(process.env.RESEND_FROM);
  const smtpFromFallback = cleanEnvValue(process.env.SMTP_FROM);
  let sender = parseFromAddress(
    explicitResendFrom || smtpFromFallback,
    !isProd || allowStagingOnboarding ? "onboarding@resend.dev" : ""
  );

  const senderDomain = sender.email.split("@")[1]?.toLowerCase() || "";
  const isOnboardingSender = sender.email.toLowerCase() === "onboarding@resend.dev";
  const isInvalidResendSender =
    !sender.email ||
    !senderDomain ||
    CONSUMER_WEBMAIL_DOMAINS.has(senderDomain) ||
    (isProd && !allowStagingOnboarding && isOnboardingSender);

  if (isInvalidResendSender) {
    if (isProd && !allowStagingOnboarding) {
      throw new Error(
        "Resend sender email is not configured with a verified custom domain (set RESEND_FROM in production)."
      );
    }
    console.warn(
      `[Email Service][Resend] Ignoring unverified sender domain "${senderDomain || "empty"}" in ${isProd ? "staging" : "development"}. ` +
        `Using "RoseSparke <onboarding@resend.dev>". Set RESEND_FROM with your verified custom domain in production.`
    );
    sender = {
      name: "RoseSparke",
      email: "onboarding@resend.dev",
      formatted: '"RoseSparke" <onboarding@resend.dev>',
    };
  }

  const logoBuffer = getEmailLogoBuffer();
  const publicLogoUrl = resolvePublicLogoUrl();
  const useInlineCid = Boolean(logoBuffer);
  const logoSrc = useInlineCid ? `cid:${RESEND_LOGO_CID}` : publicLogoUrl;

  const htmlContent = buildHtml({ logoSrc });

  const payload = {
    from: sender.formatted,
    to: [to],
    subject,
    text: textContent,
    html: htmlContent,
    ...(useInlineCid
      ? {
          attachments: [
            {
              filename: "rosesparke-logo.png",
              content: logoBuffer.toString("base64"),
              content_id: RESEND_LOGO_CID,
            },
          ],
        }
      : {}),
  };

  const response = await fetchWithTimeout("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const bodyText = await response.text();
  let parsed = {};
  try {
    parsed = bodyText ? JSON.parse(bodyText) : {};
  } catch {
    parsed = { message: bodyText };
  }

  if (!response.ok) {
    throw new Error(
      `Resend API HTTP ${response.status}: ${parsed.message || parsed.name || bodyText || "Request failed"}`
    );
  }

  const messageId = parsed.id || "resend-accepted";
  console.log(`[Email Sent][Resend HTTPS] Delivered to ${maskEmailForLog(to)} (MessageId: ${messageId})`);
  return { success: true, provider: "resend", messageId };
};

const sendViaSmtp = async ({ to, subject, textContent, buildHtml, creds }) => {
  const logoBuffer = getEmailLogoBuffer();
  const htmlContent = buildHtml({
    logoSrc: logoBuffer ? `cid:${EMAIL_LOGO_CID}` : resolvePublicLogoUrl(),
  });

  const attachments = logoBuffer
    ? [
        {
          filename: "rosesparke-logo.png",
          content: logoBuffer,
          cid: EMAIL_LOGO_CID,
          contentDisposition: "inline",
          contentType: "image/png",
        },
      ]
    : [];

  const sender = parseFromAddress(process.env.SMTP_FROM, creds.user);
  const mailPayload = {
    from: sender.formatted,
    to,
    subject,
    text: textContent,
    html: htmlContent,
    attachments,
  };

  const configs = getSmtpTransportConfigs(creds);
  let lastError = null;

  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const cacheKey = `${cfg.label}:${creds.user}`;
    let mailTransporter;

    if (cachedSmtpTransporter && cachedSmtpKey === cacheKey) {
      mailTransporter = cachedSmtpTransporter;
    } else {
      resetCachedSmtpTransporter();
      mailTransporter = nodemailer.createTransport(cfg.options);
      cachedSmtpTransporter = mailTransporter;
      cachedSmtpKey = cacheKey;
      console.log(`[Email Service] SMTP Transporter initialized (${cfg.label}) for: ${creds.user}`);
    }

    try {
      const info = await mailTransporter.sendMail(mailPayload);
      console.log(`[Email Sent][SMTP ${cfg.label}] Delivered to ${maskEmailForLog(to)} (MessageId: ${info.messageId})`);
      return { success: true, provider: "smtp", messageId: info.messageId };
    } catch (error) {
      lastError = error;
      resetCachedSmtpTransporter();
      const canRetryNextPort = i < configs.length - 1 && isRetryableSmtpNetworkError(error);
      console.error(
        `[Email Delivery Error][SMTP ${cfg.label}] Failed to send to ${maskEmailForLog(to)}:`,
        {
          code: error.code,
          responseCode: error.responseCode,
          command: error.command,
          message: error.message,
        }
      );
      if (!canRetryNextPort) {
        break;
      }
      console.warn(`[Email Service] Retrying SMTP delivery via fallback transport (${configs[i + 1].label})...`);
    }
  }

  if (lastError && isRetryableSmtpNetworkError(lastError)) {
    console.error(
      `[Email Service Hint] Outbound SMTP ports (465/587) timed out or were blocked. ` +
        `If hosted on Render Free Tier, Render blocks outbound SMTP ports 25/465/587 — ` +
        `set BREVO_API_KEY (recommended, 300 free emails/day over HTTPS port 443) or RESEND_API_KEY in environment variables.`
    );
  }

  throw lastError || new Error("SMTP delivery failed");
};

/**
 * Build branded HTML markup for the 6-digit OTP verification email.
 * Uses email-safe table layouts, responsive digit boxes, and brand logo image.
 */
export const buildOtpEmailHtml = ({
  otp,
  purpose = "verification",
  subject = "",
  logoSrc = `cid:${EMAIL_LOGO_CID}`,
} = {}) => {
  const digits = String(otp ?? "").trim().split("");
  const heading =
    purpose === "host-pin-reset"
      ? "Host Security PIN Reset"
      : purpose === "forgot-password"
      ? "Password Reset Request"
      : "Verify Your Account";
  const description =
    purpose === "host-pin-reset"
      ? "Use the 6-digit verification code below to reset your RoseSparke Host Workstation Security PIN."
      : purpose === "forgot-password"
      ? "Use the 6-digit verification code below to reset your password on RoseSparke."
      : "Use the 6-digit verification code below to complete your login or registration on RoseSparke.";

  const digitCellsHtml = digits
    .map((digit, index) => {
      const spacer =
        index < digits.length - 1
          ? `<td class="otp-digit-spacer" width="9" style="width: 9px; font-size: 1px; line-height: 1px;">&nbsp;</td>`
          : "";
      return `
        <td
          class="otp-digit-box"
          align="center"
          valign="middle"
          width="54"
          height="58"
          bgcolor="#141026"
          style="width: 54px; height: 58px; background-color: #141026; background-image: linear-gradient(180deg, #17122d 0%, #120e24 100%); border: 1.5px solid #563a84; border-top-color: #523985; border-bottom-color: #6b3b75; border-radius: 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 28px; font-weight: 800; line-height: 1; color: #ffffff; text-align: center; mso-line-height-rule: exactly;"
        >${escapeHtml(digit)}</td>${spacer}`;
    })
    .join("");

  const rawLogoSrc = String(logoSrc || "").trim();
  const safeLogoSrc =
    /^https:\/\//i.test(rawLogoSrc) || /^cid:[a-zA-Z0-9._@+-]+$/i.test(rawLogoSrc)
      ? rawLogoSrc
      : "";

  const brandHeaderHtml = safeLogoSrc
    ? `<img
        src="${escapeHtml(safeLogoSrc)}"
        alt="RoseSparke"
        width="210"
        height="46"
        style="display: block; margin: 0 auto; width: 210px; max-width: 82%; height: auto; border: 0; outline: none; text-decoration: none; font-size: 24px; font-weight: 800; color: #a855f7;"
      />`
    : `<h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; color: #a855f7;">RoseSparke</h1>`;

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(subject || heading)}</title>
    <style>
      @media only screen and (max-width: 520px) {
        .email-outer { padding: 20px 10px !important; }
        .email-header { padding: 26px 16px 20px 16px !important; }
        .email-body { padding: 28px 14px 26px 14px !important; }
        .email-subtitle { letter-spacing: 1.5px !important; font-size: 10px !important; }
        .otp-digit-box {
          width: 40px !important;
          height: 46px !important;
          font-size: 22px !important;
          border-radius: 10px !important;
        }
        .otp-digit-spacer { width: 6px !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: #050510; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#050510" class="email-outer" style="background-color: #050510; padding: 40px 15px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0a0b1d" style="max-width: 500px; width: 100%; background-color: #0a0b1d; border: 1px solid #242138; border-radius: 24px; overflow: hidden; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.7);">
            <!-- Header -->
            <tr>
              <td align="center" bgcolor="#120d23" class="email-header" style="padding: 32px 20px 24px 20px; background-color: #120d23; background-image: linear-gradient(180deg, #160f2b 0%, #110c21 100%); border-bottom: 1px solid #221f34;">
                ${brandHeaderHtml}
                <p class="email-subtitle" style="margin: 10px 0 0 0; font-size: 11px; font-weight: 500; text-transform: uppercase; letter-spacing: 2.2px; color: #a78bfa;">
                  LIVE 1-ON-1 CALLING &amp; SOCIAL PLATFORM
                </p>
              </td>
            </tr>

            <!-- Content -->
            <tr>
              <td bgcolor="#0a0b1d" class="email-body" style="padding: 34px 24px 32px 24px; background-color: #0a0b1d;">
                <h2 style="margin: 0 0 14px 0; font-size: 20px; font-weight: 700; color: #ffffff; text-align: center; letter-spacing: -0.2px;">
                  ${heading}
                </h2>
                <p style="margin: 0 0 28px 0; font-size: 13.5px; line-height: 1.65; color: #9ca3af; text-align: center;">
                  ${description}
                </p>

                <!-- 6-Digit OTP Boxes -->
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin: 0 auto; border-collapse: separate; border-spacing: 0;">
                  <tr>
                    ${digitCellsHtml}
                  </tr>
                </table>

                <p style="margin: 28px 0 0 0; font-size: 12px; line-height: 1.65; color: #6b7280; text-align: center;">
                  &#9201;&#65039; This code will expire in <strong style="color: #f43f5e;">10 minutes</strong>.<br>
                  Never share this code with anyone. RoseSparke staff will never ask for your code.
                </p>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td bgcolor="#070714" style="padding: 20px 25px; background-color: #070714; border-top: 1px solid #1a192b; text-align: center;">
                <p style="margin: 0; font-size: 11px; line-height: 1.6; color: #4b5563;">
                  &copy; ${new Date().getFullYear()} RoseSparke India. All rights reserved.<br>
                  Adults Only (18+) &bull; Section 79 IT Act Compliant
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

const dispatchTransactionalEmail = async ({
  to,
  subject,
  textContent,
  buildHtml,
  logContext = "email",
  devSimulationLines = [],
}) => {
  const hasBrevo = Boolean(getBrevoApiKey());
  const hasResend = Boolean(getResendApiKey());
  const smtpCreds = getSmtpCredentials();

  if (!hasBrevo && !hasResend && !smtpCreds) {
    if (process.env.NODE_ENV === "production") {
      console.error(
        `[Email Delivery Error] No email provider configured in production (cannot deliver ${logContext} to ${maskEmailForLog(to)}).`
      );
      return {
        success: false,
        error: "Email delivery service is not configured.",
      };
    }

    const detailLines =
      devSimulationLines.length > 0
        ? devSimulationLines.map((line) => `[DEV EMAIL SIMULATION] ${line}`).join("\n")
        : `[DEV EMAIL SIMULATION] Subject: ${subject}`;
    console.log(
      `\n=======================================================\n` +
        `[DEV EMAIL SIMULATION] To: ${maskEmailForLog(to)}\n` +
        `${detailLines}\n` +
        `=======================================================\n`
    );
    return {
      success: true,
      simulated: true,
      message: "Email provider not configured. Email logged to development console.",
    };
  }

  const errors = [];

  if (hasBrevo) {
    try {
      return await sendViaBrevoApi({ to, subject, textContent, buildHtml });
    } catch (error) {
      console.error(
        `[Email Delivery Error][Brevo HTTPS] Failed to send ${logContext} to ${maskEmailForLog(to)}:`,
        error.message
      );
      errors.push(`Brevo: ${error.message}`);
    }
  }

  if (hasResend) {
    try {
      return await sendViaResendApi({ to, subject, textContent, buildHtml });
    } catch (error) {
      console.error(
        `[Email Delivery Error][Resend HTTPS] Failed to send ${logContext} to ${maskEmailForLog(to)}:`,
        error.message
      );
      errors.push(`Resend: ${error.message}`);
    }
  }

  if (smtpCreds) {
    try {
      return await sendViaSmtp({ to, subject, textContent, buildHtml, creds: smtpCreds });
    } catch (error) {
      errors.push(`SMTP: ${error.message}`);
    }
  }

  const combinedError = errors.join(" | ") || "Email delivery failed";
  console.error(
    `[Email Delivery Failed] All configured providers failed for ${logContext} to ${maskEmailForLog(to)}: ${combinedError}`
  );

  return {
    success: false,
    error: combinedError,
  };
};

/**
 * Send 6-Digit OTP Email
 * @param {string} to - Recipient email address
 * @param {string} otp - 6-digit numeric OTP code
 * @param {string} purpose - "verification" | "login" | "forgot-password"
 */
export const sendOtpEmail = async (to, otp, purpose = "verification") => {
  // Never include plaintext OTP in the email Subject header (leaks on lock screens & mail gateway logs)
  const subject =
    purpose === "host-pin-reset"
      ? "Reset Your RoseSparke Host Security PIN - Verification Code"
      : purpose === "forgot-password"
      ? "Reset Your RoseSparke Password - Security Code"
      : "Your RoseSparke Verification Code";

  const textContent = `Your RoseSparke verification code is: ${otp}\n\nThis 6-digit code will expire in 10 minutes.\nNever share this code with anyone.\n\n- RoseSparke Team`;

  return dispatchTransactionalEmail({
    to,
    subject,
    textContent,
    buildHtml: ({ logoSrc }) =>
      buildOtpEmailHtml({
        otp,
        purpose,
        subject,
        logoSrc,
      }),
    logContext: `${purpose} OTP`,
    devSimulationLines: [`Purpose: ${purpose}`, `>>> YOUR OTP CODE IS: ${otp} <<<`],
  });
};

/**
 * Build branded HTML markup for the Statutory Grievance Acknowledgment email (IT Rules 2021 Rule 3(2)).
 */
export const buildGrievanceAckEmailHtml = ({
  ticketNumber = "",
  complainantName = "",
  incidentType = "General Grievance",
  reportedUserId = "",
  submittedAt = new Date(),
  logoSrc = `cid:${EMAIL_LOGO_CID}`,
} = {}) => {
  const rawLogoSrc = String(logoSrc || "").trim();
  const safeLogoSrc =
    /^https:\/\//i.test(rawLogoSrc) || /^cid:[a-zA-Z0-9._@+-]+$/i.test(rawLogoSrc)
      ? rawLogoSrc
      : "";

  const brandHeaderHtml = safeLogoSrc
    ? `<img
        src="${escapeHtml(safeLogoSrc)}"
        alt="RoseSparke"
        width="210"
        height="46"
        style="display: block; margin: 0 auto; width: 210px; max-width: 82%; height: auto; border: 0; outline: none; text-decoration: none; font-size: 24px; font-weight: 800; color: #a855f7;"
      />`
    : `<h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; color: #a855f7;">RoseSparke</h1>`;

  const greetingName = String(complainantName || "").trim() || "Valued User";
  const formattedTime = new Date(submittedAt || Date.now()).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  const reportedRow =
    reportedUserId && String(reportedUserId).toLowerCase() !== "unspecified"
      ? `<tr>
          <td style="padding: 8px 0; font-size: 12px; color: #9ca3af; border-top: 1px solid #1e1b33;">Reported Reference</td>
          <td align="right" style="padding: 8px 0; font-size: 12px; font-weight: 600; color: #e5e7eb; border-top: 1px solid #1e1b33;">${escapeHtml(reportedUserId)}</td>
        </tr>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Grievance Received - ${escapeHtml(ticketNumber)}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #050510; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#050510" style="background-color: #050510; padding: 36px 15px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0a0b1d" style="max-width: 520px; width: 100%; background-color: #0a0b1d; border: 1px solid #242138; border-radius: 24px; overflow: hidden;">
            <tr>
              <td align="center" bgcolor="#120d23" style="padding: 28px 20px 22px 20px; background-color: #120d23; border-bottom: 1px solid #221f34;">
                ${brandHeaderHtml}
                <p style="margin: 10px 0 0 0; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 2px; color: #34d399;">
                  GRIEVANCE REDRESSAL ACKNOWLEDGMENT
                </p>
              </td>
            </tr>
            <tr>
              <td bgcolor="#0a0b1d" style="padding: 30px 24px;">
                <p style="margin: 0 0 12px 0; font-size: 14px; color: #f3f4f6;">
                  Hello <strong>${escapeHtml(greetingName)}</strong>,
                </p>
                <p style="margin: 0 0 20px 0; font-size: 13px; line-height: 1.65; color: #9ca3af;">
                  This is an official acknowledgment that your grievance has been registered with the RoseSparke Grievance Redressal Desk under Rule 3(2) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021.
                </p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#111229" style="background-color: #111229; border: 1px solid #2a2744; border-radius: 16px; padding: 14px 16px;">
                  <tr>
                    <td style="padding: 6px 0; font-size: 12px; color: #9ca3af;">Reference Ticket</td>
                    <td align="right" style="padding: 6px 0; font-size: 13px; font-weight: 800; font-family: monospace; color: #34d399;">${escapeHtml(ticketNumber)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 0; font-size: 12px; color: #9ca3af; border-top: 1px solid #1e1b33;">Category</td>
                    <td align="right" style="padding: 8px 0; font-size: 12px; font-weight: 600; color: #ffffff; border-top: 1px solid #1e1b33;">${escapeHtml(incidentType)}</td>
                  </tr>
                  ${reportedRow}
                  <tr>
                    <td style="padding: 8px 0; font-size: 12px; color: #9ca3af; border-top: 1px solid #1e1b33;">Received (IST)</td>
                    <td align="right" style="padding: 8px 0; font-size: 12px; color: #d1d5db; border-top: 1px solid #1e1b33;">${escapeHtml(formattedTime)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 0; font-size: 12px; color: #9ca3af; border-top: 1px solid #1e1b33;">Statutory SLA</td>
                    <td align="right" style="padding: 8px 0; font-size: 12px; font-weight: 600; color: #fbbf24; border-top: 1px solid #1e1b33;">Acknowledged (&le;24h) &bull; Resolution &le;15 Days</td>
                  </tr>
                </table>

                <p style="margin: 20px 0 0 0; font-size: 12px; line-height: 1.65; color: #9ca3af;">
                  Please quote your reference ticket <strong style="color: #ffffff;">${escapeHtml(ticketNumber)}</strong> in any follow-up correspondence to <span style="color: #fb7185;">grievance@rosesparke.com</span> (CC: legal@rosesparke.com).
                </p>
              </td>
            </tr>
            <tr>
              <td bgcolor="#070714" style="padding: 18px 24px; background-color: #070714; border-top: 1px solid #1a192b; text-align: center;">
                <p style="margin: 0; font-size: 11px; line-height: 1.6; color: #6b7280;">
                  &copy; ${new Date().getFullYear()} RoseSparke India. All rights reserved.<br>
                  IT Rules 2021 Rule 3(2) Statutory Grievance Desk
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

/**
 * Send automatic Grievance Redressal Acknowledgment Email (meets 24-hour IT Rules 2021 SLA).
 */
export const sendGrievanceAckEmail = async ({
  to,
  ticketNumber,
  complainantName = "",
  incidentType = "General Grievance",
  reportedUserId = "",
  submittedAt = new Date(),
} = {}) => {
  const subject = `RoseSparke Grievance Acknowledgment — Ticket ${ticketNumber}`;
  const greetingName = String(complainantName || "").trim() || "Valued User";
  const textContent =
    `Hello ${greetingName},\n\n` +
    `Your grievance has been officially registered with the RoseSparke Grievance Redressal Desk.\n\n` +
    `Reference Ticket: ${ticketNumber}\n` +
    `Incident Category: ${incidentType}\n` +
    (reportedUserId && String(reportedUserId).toLowerCase() !== "unspecified"
      ? `Reported Reference: ${reportedUserId}\n`
      : "") +
    `SLA: Receipt acknowledged within 24 hours; resolution within 15 days under Rule 3(2) of IT Rules 2021.\n\n` +
    `For follow-ups, please reply or email grievance@rosesparke.com (CC: legal@rosesparke.com) quoting ${ticketNumber}.\n\n` +
    `- RoseSparke Safety & Community Care`;

  return dispatchTransactionalEmail({
    to,
    subject,
    textContent,
    buildHtml: ({ logoSrc }) =>
      buildGrievanceAckEmailHtml({
        ticketNumber,
        complainantName,
        incidentType,
        reportedUserId,
        submittedAt,
        logoSrc,
      }),
    logContext: `grievance acknowledgment (${ticketNumber})`,
    devSimulationLines: [
      `Type: Grievance Acknowledgment`,
      `Ticket: ${ticketNumber}`,
      `Category: ${incidentType}`,
    ],
  });
};

/**
 * Build branded HTML markup for an Admin Grievance / Support Ticket Reply Email.
 */
export const buildGrievanceReplyEmailHtml = ({
  ticketNumber = "",
  complainantName = "",
  incidentType = "General Grievance",
  replyMessage = "",
  status = "pending",
  repliedAt = new Date(),
  logoSrc = `cid:${EMAIL_LOGO_CID}`,
} = {}) => {
  const rawLogoSrc = String(logoSrc || "").trim();
  const safeLogoSrc =
    /^https:\/\//i.test(rawLogoSrc) || /^cid:[a-zA-Z0-9._@+-]+$/i.test(rawLogoSrc)
      ? rawLogoSrc
      : "";

  const brandHeaderHtml = safeLogoSrc
    ? `<img
        src="${escapeHtml(safeLogoSrc)}"
        alt="RoseSparke"
        width="210"
        height="46"
        style="display: block; margin: 0 auto; width: 210px; max-width: 82%; height: auto; border: 0; outline: none; text-decoration: none; font-size: 24px; font-weight: 800; color: #a855f7;"
      />`
    : `<h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; color: #a855f7;">RoseSparke</h1>`;

  const greetingName = String(complainantName || "").trim() || "Valued User";
  const formattedTime = new Date(repliedAt || Date.now()).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  const safeReplyHtml = escapeHtml(replyMessage).replace(/\r?\n/g, "<br>");
  const statusLabel =
    status === "resolved"
      ? "Resolved"
      : status === "dismissed"
      ? "Closed / Dismissed"
      : "In Review / Updated";

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Grievance Update - ${escapeHtml(ticketNumber)}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #050510; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#050510" style="background-color: #050510; padding: 36px 15px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0a0b1d" style="max-width: 540px; width: 100%; background-color: #0a0b1d; border: 1px solid #242138; border-radius: 24px; overflow: hidden;">
            <tr>
              <td align="center" bgcolor="#120d23" style="padding: 28px 20px 22px 20px; background-color: #120d23; border-bottom: 1px solid #221f34;">
                ${brandHeaderHtml}
                <p style="margin: 10px 0 0 0; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 2px; color: #a78bfa;">
                  GRIEVANCE OFFICER RESPONSE
                </p>
              </td>
            </tr>
            <tr>
              <td bgcolor="#0a0b1d" style="padding: 30px 24px;">
                <p style="margin: 0 0 12px 0; font-size: 14px; color: #f3f4f6;">
                  Hello <strong>${escapeHtml(greetingName)}</strong>,
                </p>
                <p style="margin: 0 0 18px 0; font-size: 13px; line-height: 1.65; color: #9ca3af;">
                  The RoseSparke Grievance Redressal Desk has posted an official response regarding your ticket <strong style="color: #34d399; font-family: monospace;">${escapeHtml(ticketNumber)}</strong> (${escapeHtml(incidentType)}).
                </p>

                <div style="background-color: #111229; border: 1px solid #312e59; border-radius: 16px; padding: 16px 18px; margin: 0 0 20px 0; font-size: 13.5px; line-height: 1.7; color: #f9fafb;">
                  ${safeReplyHtml}
                </div>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0d0e22" style="background-color: #0d0e22; border: 1px solid #23203d; border-radius: 14px; padding: 12px 16px;">
                  <tr>
                    <td style="padding: 4px 0; font-size: 12px; color: #9ca3af;">Ticket Status</td>
                    <td align="right" style="padding: 4px 0; font-size: 12px; font-weight: 700; color: #34d399;">${escapeHtml(statusLabel)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; font-size: 12px; color: #9ca3af; border-top: 1px solid #1e1b33;">Response Time (IST)</td>
                    <td align="right" style="padding: 6px 0; font-size: 12px; color: #d1d5db; border-top: 1px solid #1e1b33;">${escapeHtml(formattedTime)}</td>
                  </tr>
                </table>

                <p style="margin: 20px 0 0 0; font-size: 12px; line-height: 1.65; color: #9ca3af;">
                  If you need further assistance, email <span style="color: #fb7185;">grievance@rosesparke.com</span> quoting <strong style="color: #ffffff;">${escapeHtml(ticketNumber)}</strong>.
                </p>
              </td>
            </tr>
            <tr>
              <td bgcolor="#070714" style="padding: 18px 24px; background-color: #070714; border-top: 1px solid #1a192b; text-align: center;">
                <p style="margin: 0; font-size: 11px; line-height: 1.6; color: #6b7280;">
                  &copy; ${new Date().getFullYear()} RoseSparke India. All rights reserved.<br>
                  IT Rules 2021 Rule 3(2) Statutory Grievance Desk
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

/**
 * Send official Grievance Officer reply email for a ticket.
 */
export const sendGrievanceReplyEmail = async ({
  to,
  ticketNumber,
  complainantName = "",
  incidentType = "General Grievance",
  replyMessage = "",
  status = "pending",
  repliedAt = new Date(),
} = {}) => {
  const safeTicket = String(ticketNumber || "GRV").trim();
  const subject = `Update on RoseSparke Grievance Ticket ${safeTicket}`;
  const greetingName = String(complainantName || "").trim() || "Valued User";
  const textContent =
    `Hello ${greetingName},\n\n` +
    `The RoseSparke Grievance Redressal Desk has responded to your ticket ${safeTicket} (${incidentType}):\n\n` +
    `${replyMessage}\n\n` +
    `Current Ticket Status: ${status}\n` +
    `For follow-ups, email grievance@rosesparke.com quoting ${safeTicket}.\n\n` +
    `- RoseSparke Grievance Officer`;

  return dispatchTransactionalEmail({
    to,
    subject,
    textContent,
    buildHtml: ({ logoSrc }) =>
      buildGrievanceReplyEmailHtml({
        ticketNumber: safeTicket,
        complainantName,
        incidentType,
        replyMessage,
        status,
        repliedAt,
        logoSrc,
      }),
    logContext: `grievance reply (${safeTicket})`,
    devSimulationLines: [
      `Type: Grievance Officer Reply`,
      `Ticket: ${safeTicket}`,
      `Status: ${status}`,
      `Reply: ${String(replyMessage || "").slice(0, 140)}`,
    ],
  });
};

export const logEmailServiceStartupStatus = () => {
  const brevoKey = getBrevoApiKey();
  const hasBrevo = Boolean(brevoKey);
  const hasResend = Boolean(getResendApiKey());
  const smtpCreds = getSmtpCredentials();
  const isRender = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID);

  if (hasBrevo) {
    console.log("📧 Email Delivery: Brevo HTTPS API (Port 443)");
    if (/^xsmtpsib-/i.test(brevoKey)) {
      console.warn(
        "[Email Service Warning] BREVO_API_KEY looks like an SMTP key (xsmtpsib-...). Replace it with an API v3 key (xkeysib-...) from Brevo -> Settings -> SMTP & API -> API Keys."
      );
    }
    const brevoSender = parseFromAddress(
      cleanEnvValue(process.env.BREVO_FROM) || cleanEnvValue(process.env.SMTP_FROM),
      cleanEnvValue(process.env.SMTP_USER) || cleanEnvValue(process.env.EMAIL_USER)
    );
    if (!brevoSender.email) {
      console.warn(
        "[Email Service Warning] BREVO_API_KEY is set, but no sender email is configured. Set BREVO_FROM (verified sender in Brevo)."
      );
    }
    return;
  }
  if (hasResend) {
    console.log("📧 Email Delivery: Resend HTTPS API (Port 443)");
    if (process.env.NODE_ENV === "production" && !isAllowSandboxInProd()) {
      const resendSender = parseFromAddress(
        cleanEnvValue(process.env.RESEND_FROM) || cleanEnvValue(process.env.SMTP_FROM),
        ""
      );
      const domain = resendSender.email.split("@")[1]?.toLowerCase() || "";
      if (
        !resendSender.email ||
        !domain ||
        CONSUMER_WEBMAIL_DOMAINS.has(domain) ||
        resendSender.email.toLowerCase() === "onboarding@resend.dev"
      ) {
        console.warn(
          "[Email Service Warning] RESEND_API_KEY is set in production without a verified custom domain RESEND_FROM. Set RESEND_FROM or use BREVO_API_KEY with a verified Gmail sender."
        );
      }
    }
    return;
  }
  if (smtpCreds) {
    const smtpPort = smtpCreds.host ? Number(cleanEnvValue(process.env.SMTP_PORT)) || 587 : 465;
    console.log(
      `📧 Email Delivery: SMTP (${smtpCreds.host ? `${smtpCreds.host}:${smtpPort}` : "smtp.gmail.com:465/587"})`
    );
    if (isRender && (!smtpCreds.host || [25, 465, 587].includes(smtpPort))) {
      console.warn(
        "[Email Service Warning] Running on Render with SMTP-only config. Render Free Tier blocks outbound SMTP ports 25/465/587 (causes 502 EMAIL_DELIVERY_FAILED). Set BREVO_API_KEY (or RESEND_API_KEY) in Render Environment Variables to deliver OTP emails over HTTPS Port 443."
      );
    }
    return;
  }
  console.warn(
    "📧 Email Delivery: Console Simulation Mode (no BREVO_API_KEY, RESEND_API_KEY, or SMTP credentials configured)"
  );
};

export default {
  sendOtpEmail,
  buildOtpEmailHtml,
  sendGrievanceAckEmail,
  buildGrievanceAckEmailHtml,
  sendGrievanceReplyEmail,
  buildGrievanceReplyEmailHtml,
  parseFromAddress,
  resolvePublicLogoUrl,
  logEmailServiceStartupStatus,
};
