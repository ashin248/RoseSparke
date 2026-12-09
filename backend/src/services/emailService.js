import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import nodemailer from "nodemailer";

/**
 * RoseSparke Email Delivery Service
 * Sends branded verification OTP emails via Gmail SMTP or custom mail server.
 * Gracefully falls back to console output if credentials are not configured yet.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMAIL_LOGO_PATH = path.resolve(__dirname, "../assets/rosesparke-email-logo.png");
const EMAIL_LOGO_CID = "rosesparke-logo@rosesparke.in";

let transporter = null;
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

const getTransporter = () => {
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;

  if (!user || !pass) {
    return null;
  }

  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: user.trim(),
      pass: pass.trim(),
    },
  });
  console.log(`[Email Service] Gmail SMTP Transporter initialized for: ${user}`);

  return transporter;
};

/**
 * Build branded HTML markup for the 6-digit OTP verification email.
 * Uses email-safe table layouts, responsive digit boxes, and an inline CID brand logo.
 */
export const buildOtpEmailHtml = ({
  otp,
  purpose = "verification",
  subject = "",
  logoSrc = `cid:${EMAIL_LOGO_CID}`,
} = {}) => {
  const digits = String(otp ?? "").trim().split("");
  const heading =
    purpose === "forgot-password" ? "Password Reset Request" : "Verify Your Account";
  const description =
    purpose === "forgot-password"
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

  const brandHeaderHtml = logoSrc
    ? `<img
        src="${escapeHtml(logoSrc)}"
        alt="rosesparke"
        width="210"
        height="46"
        style="display: block; margin: 0 auto; width: 210px; max-width: 82%; height: auto; border: 0; outline: none; text-decoration: none; font-size: 24px; font-weight: 800; color: #a855f7;"
      />`
    : `<h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; color: #a855f7;">rosesparke</h1>`;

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

/**
 * Send 6-Digit OTP Email
 * @param {string} to - Recipient email address
 * @param {string} otp - 6-digit numeric OTP code
 * @param {string} purpose - "verification" | "login" | "forgot-password"
 */
export const sendOtpEmail = async (to, otp, purpose = "verification") => {
  const mailTransporter = getTransporter();

  // If no SMTP configured, log to console for development testing
  if (!mailTransporter) {
    console.log(
      `\n=======================================================\n` +
      `[DEV EMAIL SIMULATION] To: ${to}\n` +
      `[DEV EMAIL SIMULATION] Purpose: ${purpose}\n` +
      `[DEV EMAIL SIMULATION] >>> YOUR OTP CODE IS: ${otp} <<<\n` +
      `=======================================================\n`
    );
    return {
      success: true,
      simulated: true,
      message: "SMTP not configured. OTP logged to server console.",
    };
  }

  const subject =
    purpose === "forgot-password"
      ? "Reset Your RoseSparke Password - Security Code"
      : `Your RoseSparke Verification Code: ${otp}`;

  const logoBuffer = getEmailLogoBuffer();
  const htmlContent = buildOtpEmailHtml({
    otp,
    purpose,
    subject,
    logoSrc: logoBuffer ? `cid:${EMAIL_LOGO_CID}` : "",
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

  try {
    const fromAddress = process.env.SMTP_FROM || `"RoseSparke" <${process.env.SMTP_USER || process.env.EMAIL_USER}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text: `Your RoseSparke verification code is: ${otp}\n\nThis 6-digit code will expire in 10 minutes.\nNever share this code with anyone.\n\n- RoseSparke Team`,
      html: htmlContent,
      attachments,
    });
    console.log(`[Email Sent] Delivered to ${to} (MessageId: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error(`[Email Delivery Error] Failed to send to ${to}:`, error.message);
    // Don't throw fatal error so authentication flow can still continue
    return { success: false, error: error.message };
  }
};

export default { sendOtpEmail, buildOtpEmailHtml };
