import crypto from "crypto";
import fs from "fs";
import { maskBankAccount } from "../utils/validationHelper.js";
import { getRuntimePlatformConfig } from "./runtimePlatformConfig.js";

/**
 * Cashfree Payouts V2 API (2024-01-01) Configuration & Native Fetch Client
 *
 * Supports Sandbox, Production, and Local Dev Sandbox mode (strictly outside production).
 */

export const CASHFREE_PAYOUT_API_VERSION = "2024-01-01";

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const BANK_ACCOUNT_REGEX = /^\d{9,18}$/;
// Matches frontend payoutValidation.js: allows digits in PSP handle (e.g. user@axl2, user@okicici)
const UPI_VPA_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z0-9]{2,64}$/;

let warnedMissingPayoutPublicKeyInProd = false;

export { maskBankAccount };

/**
 * Formats a bank account number (or last-4 digits) as an X-masked string exposing
 * strictly the last 4 digits (e.g. "XXXXXX4821"). Never reveals full digits.
 */
export function formatMaskedBankAccountX(rawAccountOrLast4) {
  const digits = String(rawAccountOrLast4 || "").replace(/\D/g, "");
  if (!digits) return "";
  const last4 = digits.slice(-4);
  return `XXXXXX${last4}`;
}

const isPlaceholderValue = (value) =>
  !value || /^your_cashfree_/i.test(String(value).trim());

/**
 * Normalizes and validates an RSA public key PEM supplied via raw env var,
 * escaped single-line env var (`\n`), or Base64-encoded PEM.
 */
export function normalizeCashfreePublicKeyPem(rawInput) {
  let candidate = String(rawInput || "").trim();
  if (!candidate || isPlaceholderValue(candidate)) {
    return "";
  }

  // Strip matching surrounding quotes that some CI/env dashboards inject
  if (
    (candidate.startsWith('"') && candidate.endsWith('"')) ||
    (candidate.startsWith("'") && candidate.endsWith("'"))
  ) {
    candidate = candidate.slice(1, -1).trim();
  }

  // Unescape literal "\n" sequences from single-line env vars
  candidate = candidate.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").trim();

  // Support Base64-encoded PEM strings (e.g. Render / Docker single-line secrets)
  if (!candidate.includes("-----BEGIN")) {
    try {
      const decoded = Buffer.from(candidate, "base64").toString("utf8").trim();
      if (decoded.includes("-----BEGIN")) {
        candidate = decoded.replace(/\r\n/g, "\n").trim();
      }
    } catch {
      // Fall through to crypto.createPublicKey validation error
    }
  }

  // Re-wrap single-line PEM headers/footers (e.g. pasted without newlines in .env or Render)
  const pemMatch = candidate.match(
    /^-----(BEGIN [A-Z0-9 ]+)-----([\s\S]+?)-----(END [A-Z0-9 ]+)-----$/
  );
  if (pemMatch) {
    const [, beginLabel, bodyRaw, endLabel] = pemMatch;
    const compactBody = bodyRaw.replace(/\s+/g, "");
    const wrappedBody = compactBody.match(/.{1,64}/g)?.join("\n") || compactBody;
    candidate = `-----${beginLabel}-----\n${wrappedBody}\n-----${endLabel}-----`;
  }

  try {
    const keyObj = crypto.createPublicKey(candidate);
    if (keyObj.asymmetricKeyType !== "rsa") {
      throw new Error(
        `Unsupported key type "${keyObj.asymmetricKeyType || "unknown"}"; expected an RSA public key.`
      );
    }
    return keyObj.export({ type: "spki", format: "pem" }).toString();
  } catch (err) {
    throw new Error(
      `Invalid Cashfree Payouts RSA public key (CASHFREE_PAYOUT_PUBLIC_KEY): ${err?.message || "unable to parse PEM"}`,
      { cause: err }
    );
  }
}

/**
 * Resolves Cashfree's RSA Public Key from environment variables:
 * 1. CASHFREE_PAYOUT_PUBLIC_KEY (raw PEM, single-line `\n`-escaped PEM, or Base64 PEM)
 * 2. CASHFREE_PAYOUT_PUBLIC_KEY_BASE64 (Base64-encoded PEM)
 * 3. CASHFREE_PAYOUT_PUBLIC_KEY_PATH (filesystem path to downloaded .pem file)
 */
export function resolveCashfreePayoutPublicKey() {
  const rawInline = String(process.env.CASHFREE_PAYOUT_PUBLIC_KEY || "").trim();
  if (rawInline && !isPlaceholderValue(rawInline)) {
    const publicKeyPem = normalizeCashfreePublicKeyPem(rawInline);
    if (publicKeyPem) {
      return { configured: true, publicKeyPem, source: "env" };
    }
  }

  const rawBase64 = String(process.env.CASHFREE_PAYOUT_PUBLIC_KEY_BASE64 || "").trim();
  if (rawBase64 && !isPlaceholderValue(rawBase64)) {
    const publicKeyPem = normalizeCashfreePublicKeyPem(rawBase64);
    if (publicKeyPem) {
      return { configured: true, publicKeyPem, source: "env_base64" };
    }
  }

  const keyPath = String(process.env.CASHFREE_PAYOUT_PUBLIC_KEY_PATH || "").trim();
  if (keyPath && !isPlaceholderValue(keyPath)) {
    if (!fs.existsSync(keyPath)) {
      throw new Error(
        `Cashfree Payouts public key file not found at CASHFREE_PAYOUT_PUBLIC_KEY_PATH (${keyPath}).`
      );
    }
    const fileContents = fs.readFileSync(keyPath, "utf8");
    const publicKeyPem = normalizeCashfreePublicKeyPem(fileContents);
    if (publicKeyPem) {
      return { configured: true, publicKeyPem, source: "file" };
    }
  }

  return { configured: false, publicKeyPem: "", source: "none" };
}

/**
 * Generates a fresh Cashfree Payouts V2 `x-cf-signature` header using Cashfree's
 * RSA Public Key with RSAES-OAEP (SHA-1) encryption over `${clientId}.${unixSeconds}`.
 * Allows dynamic-IP cloud deployments (e.g., Render) to authenticate without static IP whitelisting.
 */
export function generateCashfreePayoutSignature(
  clientId,
  publicKeyPem,
  timestampSeconds = Math.floor(Date.now() / 1000)
) {
  const cleanClientId = String(clientId || "").trim();
  if (!cleanClientId) {
    throw new Error("Cannot generate Cashfree x-cf-signature without clientId.");
  }
  const normalizedPem = normalizeCashfreePublicKeyPem(publicKeyPem);
  if (!normalizedPem) {
    throw new Error("Cannot generate Cashfree x-cf-signature without a valid RSA public key.");
  }

  const unixTimestamp = Math.floor(Number(timestampSeconds) || Date.now() / 1000);
  const payload = `${cleanClientId}.${unixTimestamp}`;

  const encrypted = crypto.publicEncrypt(
    {
      key: normalizedPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha1",
    },
    Buffer.from(payload, "utf8")
  );

  return encrypted.toString("base64");
}

/**
 * Resolves Admin-controlled Host minimum withdrawal threshold.
 * When Admin has NOT enabled a minimum limit (default), hosts can withdraw any earned
 * whole-rupee amount (effective technical floor ₹1 for Cashfree Payouts V2).
 */
export function getHostPayoutMinConfig() {
  const runtime = getRuntimePlatformConfig();
  const configuredAmount =
    runtime.payoutMinAmount !== null &&
    runtime.payoutMinAmount !== undefined &&
    Number.isFinite(Number(runtime.payoutMinAmount)) &&
    Number(runtime.payoutMinAmount) >= 1
      ? Math.floor(Number(runtime.payoutMinAmount))
      : null;

  if (runtime.payoutMinEnabled === true && configuredAmount !== null) {
    return {
      enabled: true,
      minAmount: configuredAmount,
      configuredAmount,
    };
  }

  return {
    enabled: false,
    minAmount: 1,
    configuredAmount,
  };
}

export function isPayoutMinLimitEnabled() {
  return getHostPayoutMinConfig().enabled;
}

/**
 * Effective minimum host withdrawal amount in whole INR.
 * Returns the Admin-configured minimum when enabled, or ₹1 when no minimum limit is set.
 */
export function getPayoutMinAmount() {
  return getHostPayoutMinConfig().minAmount;
}

/**
 * Daily automatic instant payout limit per Host in INR (default ₹10,000).
 */
export function getPayoutDailyAutoLimit() {
  const override = getRuntimePlatformConfig().dailyAutoLimitINR;
  if (override !== null && override !== undefined && Number.isFinite(Number(override)) && Number(override) >= 0) {
    return Number(Number(override).toFixed(2));
  }
  const raw = process.env.PAYOUT_DAILY_AUTO_LIMIT_INR;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return 10000;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 10000;
  }
  return Number(parsed.toFixed(2));
}

/**
 * Estimates Cashfree Payouts transfer fee (inclusive of 18% GST) absorbed by Admin.
 * Mode-aware: UPI (~₹1.18) vs IMPS/Bank Transfer slab (₹7.08 / ₹9.44 / ₹17.70).
 */
export function estimateCashfreePayoutFeeINR(amountINR, transferMode = "imps") {
  const amt = Number(amountINR) || 0;
  if (amt <= 0) return 0;

  const mode = String(transferMode || "imps").trim().toLowerCase();
  if (mode === "upi") {
    const rawUpiFee = process.env.CASHFREE_UPI_PAYOUT_FEE_INR;
    if (rawUpiFee !== undefined && rawUpiFee !== null && String(rawUpiFee).trim() !== "") {
      const parsed = Number(rawUpiFee);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Number(parsed.toFixed(2));
      }
    }
    return 1.18;
  }

  if (amt <= 1000) return 7.08;
  if (amt <= 25000) return 9.44;
  return 17.7;
}

/**
 * Computes the exact maximum whole-rupee Admin withdrawal that fits inside availableINR
 * AFTER reserving Cashfree's mode-aware transfer fee (so the UI "Max" button never fails with 400).
 */
export function computeMaxAdminWithdrawableAfterFee(availableINR, transferMode = "imps") {
  const avail = Number(availableINR);
  if (!Number.isFinite(avail) || avail <= 0) return 0;

  // Test candidate thresholds cleanly because IMPS fee steps up at ₹1,000 and ₹25,000
  const mode = String(transferMode || "imps").trim().toLowerCase();
  if (mode === "upi") {
    const fee = estimateCashfreePayoutFeeINR(avail, "upi");
    return Math.max(0, Math.floor(avail - fee));
  }

  // Try highest slab first, down to lowest slab, picking the largest valid whole-rupee amount
  const candidates = [
    Math.floor(avail - 17.7),
    Math.min(25000, Math.floor(avail - 9.44)),
    Math.min(1000, Math.floor(avail - 7.08)),
  ];

  let best = 0;
  for (const candidate of candidates) {
    if (candidate > best && candidate > 0) {
      const fee = estimateCashfreePayoutFeeINR(candidate, "imps");
      if (candidate + fee <= avail + 0.001) {
        best = candidate;
      }
    }
  }
  return best;
}

export function isValidIfsc(ifsc) {
  return IFSC_REGEX.test(String(ifsc || "").trim().toUpperCase());
}

export function isValidBankAccount(accountNumber) {
  return BANK_ACCOUNT_REGEX.test(String(accountNumber || "").trim());
}

export function isValidUpiVpa(vpa) {
  const clean = String(vpa || "").trim();
  return clean.length <= 255 && UPI_VPA_REGEX.test(clean);
}

export function getCashfreePayoutFundSourceId() {
  const raw = String(process.env.CASHFREE_PAYOUT_FUNDSOURCE_ID || "").trim();
  if (!raw || isPlaceholderValue(raw)) return "";
  return raw;
}

export function getCashfreePayoutDefaultMode() {
  const raw = String(process.env.CASHFREE_PAYOUT_DEFAULT_MODE || "")
    .trim()
    .toLowerCase();
  if (raw === "imps" || raw === "bank" || raw === "banktransfer") {
    return "imps";
  }
  return "upi";
}

/**
 * Resolves Cashfree Payouts V2 configuration lazily from process.env.
 * Throws a configuration error in production if credentials are missing or placeholders.
 */
export function getCashfreePayoutConfig() {
  const clientId = String(process.env.CASHFREE_PAYOUT_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.CASHFREE_PAYOUT_SECRET_KEY || "").trim();

  const explicitEnv = String(process.env.CASHFREE_PAYOUT_ENV || "")
    .trim()
    .toLowerCase();
  const isProductionNode = process.env.NODE_ENV === "production";

  let environment;
  if (
    explicitEnv === "production" ||
    explicitEnv === "prod" ||
    explicitEnv === "live"
  ) {
    environment = "production";
  } else if (
    explicitEnv === "sandbox" ||
    explicitEnv === "test" ||
    explicitEnv === "development"
  ) {
    environment = "sandbox";
  } else if (isProductionNode) {
    environment = "production";
  } else {
    environment = "sandbox";
  }

  const baseUrl =
    environment === "production"
      ? "https://api.cashfree.com/payout"
      : "https://sandbox.cashfree.com/payout";

  const isProductionMode = isProductionNode || environment === "production";
  const isConfigured = !isPlaceholderValue(clientId) && !isPlaceholderValue(clientSecret);

  if (!isConfigured && isProductionMode) {
    throw new Error(
      "Cashfree Payouts configuration error: Missing CASHFREE_PAYOUT_CLIENT_ID or CASHFREE_PAYOUT_SECRET_KEY in production."
    );
  }

  const publicKeyInfo = resolveCashfreePayoutPublicKey();
  const requireSignature =
    String(process.env.CASHFREE_PAYOUT_REQUIRE_SIGNATURE || "")
      .trim()
      .toLowerCase() === "true";

  if (isConfigured && !publicKeyInfo.configured && isProductionMode) {
    if (requireSignature) {
      throw new Error(
        "Cashfree Payouts configuration error: Missing CASHFREE_PAYOUT_PUBLIC_KEY (required when CASHFREE_PAYOUT_REQUIRE_SIGNATURE=true)."
      );
    }
    if (!warnedMissingPayoutPublicKeyInProd) {
      warnedMissingPayoutPublicKeyInProd = true;
      console.warn(
        "⚠️ [Cashfree Payouts Warning] CASHFREE_PAYOUT_PUBLIC_KEY is not configured in production. " +
          "x-cf-signature RSA 2FA is inactive — Cashfree Payouts V2 requests from dynamic-IP hosts (like Render) will be rejected unless a static outbound IP is whitelisted."
      );
    }
  }

  const fundsourceId = getCashfreePayoutFundSourceId();
  const defaultTransferMode = getCashfreePayoutDefaultMode();

  return {
    clientId: isConfigured ? clientId : "",
    clientSecret: isConfigured ? clientSecret : "",
    publicKeyPem: publicKeyInfo.publicKeyPem,
    hasPublicKey: publicKeyInfo.configured,
    publicKeySource: publicKeyInfo.source,
    fundsourceId,
    defaultTransferMode,
    environment,
    baseUrl,
    apiVersion:
      String(process.env.CASHFREE_PAYOUT_API_VERSION || "").trim() ||
      CASHFREE_PAYOUT_API_VERSION,
    isConfigured,
    isProductionMode,
    isDevSandbox: !isConfigured && !isProductionMode,
  };
}

export function buildCashfreePayoutHeaders(config) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "x-api-version": config.apiVersion || CASHFREE_PAYOUT_API_VERSION,
    "x-client-id": config.clientId,
    "x-client-secret": config.clientSecret,
  };

  const publicKeyPem =
    config?.publicKeyPem || resolveCashfreePayoutPublicKey().publicKeyPem;
  if (publicKeyPem && config?.clientId) {
    headers["x-cf-signature"] = generateCashfreePayoutSignature(
      config.clientId,
      publicKeyPem
    );
  }

  return headers;
}

export function logCashfreePayoutStartupStatus() {
  try {
    const cfg = getCashfreePayoutConfig();
    if (!cfg.isConfigured) {
      console.log(`💸 Cashfree Payouts: Dev Sandbox mode (${cfg.environment})`);
    } else if (cfg.hasPublicKey) {
      const extras = [
        cfg.fundsourceId ? `fundsource=${cfg.fundsourceId}` : null,
        `defaultMode=${cfg.defaultTransferMode}`,
      ]
        .filter(Boolean)
        .join(", ");
      console.log(
        `💸 Cashfree Payouts V2: Ready (${cfg.environment}) — RSA x-cf-signature active (${cfg.publicKeySource}${extras ? `; ${extras}` : ""})`
      );
    } else {
      console.warn(
        `⚠️ [Cashfree Payouts Warning] Ready (${cfg.environment}) WITHOUT RSA x-cf-signature key. Set CASHFREE_PAYOUT_PUBLIC_KEY (or _BASE64) for dynamic-IP clouds like Render.`
      );
    }
  } catch (err) {
    console.warn(`⚠️ [Cashfree Payouts Warning] ${err?.message || err}`);
  }

  try {
    const vCfg = getCashfreeVerificationConfig();
    if (!vCfg.isConfigured) {
      console.log(`🔐 Cashfree Verification (Reverse Penny Drop): Dev Sandbox mode (${vCfg.environment})`);
    } else {
      console.log(
        `🔐 Cashfree Verification (Reverse Penny Drop): Ready (${vCfg.environment})${vCfg.hasPublicKey ? ` — RSA x-cf-signature active (${vCfg.publicKeySource})` : ""}`
      );
    }
  } catch (err) {
    console.warn(`⚠️ [Cashfree Verification Warning] ${err?.message || err}`);
  }
}

/**
 * Executes an authenticated JSON request against the Cashfree Payouts V2 API.
 */
export async function cashfreePayoutRequest(
  endpoint,
  { method = "GET", body = null, config = getCashfreePayoutConfig() } = {}
) {
  if (!config.isConfigured) {
    throw new Error("Cashfree Payouts API credentials are not configured.");
  }

  const fetchOptions = {
    method,
    headers: buildCashfreePayoutHeaders(config),
    signal: AbortSignal.timeout(15000),
  };
  if (body && String(method).toUpperCase() !== "GET") {
    fetchOptions.body = JSON.stringify(body);
  }

  const response = await fetch(`${config.baseUrl}${endpoint}`, fetchOptions);

  const rawText = await response.text();
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { message: rawText };
    }
  }

  if (!response.ok) {
    const err = new Error(
      data?.message ||
        data?.code ||
        `Cashfree Payouts API request failed (${response.status})`
    );
    err.status = response.status;
    err.code = data?.code || null;
    err.gatewayResponse = data;
    throw err;
  }

  return data;
}

export function createCashfreeBeneficiary(payload, config = getCashfreePayoutConfig()) {
  return cashfreePayoutRequest("/beneficiary", {
    method: "POST",
    body: payload,
    config,
  });
}

export function createCashfreeTransfer(payload, config = getCashfreePayoutConfig()) {
  return cashfreePayoutRequest("/transfers", {
    method: "POST",
    body: payload,
    config,
  });
}

export function getCashfreeTransferStatus(transferId, config = getCashfreePayoutConfig()) {
  return cashfreePayoutRequest(
    `/transfers?transfer_id=${encodeURIComponent(transferId)}`,
    {
      method: "GET",
      config,
    }
  );
}

/**
 * Resolves optional RSA Public Key for Cashfree Verification Suite (Secure ID)
 * to support x-cf-signature 2FA on dynamic-IP cloud hosts (e.g., Render).
 */
export function resolveCashfreeVerificationPublicKey() {
  const rawInline = String(process.env.CASHFREE_VERIFICATION_PUBLIC_KEY || "").trim();
  if (rawInline && !isPlaceholderValue(rawInline)) {
    const publicKeyPem = normalizeCashfreePublicKeyPem(rawInline);
    if (publicKeyPem) {
      return { configured: true, publicKeyPem, source: "env" };
    }
  }

  const rawBase64 = String(process.env.CASHFREE_VERIFICATION_PUBLIC_KEY_BASE64 || "").trim();
  if (rawBase64 && !isPlaceholderValue(rawBase64)) {
    const publicKeyPem = normalizeCashfreePublicKeyPem(rawBase64);
    if (publicKeyPem) {
      return { configured: true, publicKeyPem, source: "env_base64" };
    }
  }

  const keyPath = String(process.env.CASHFREE_VERIFICATION_PUBLIC_KEY_PATH || "").trim();
  if (keyPath && !isPlaceholderValue(keyPath)) {
    if (!fs.existsSync(keyPath)) {
      throw new Error(
        `Cashfree Verification public key file not found at CASHFREE_VERIFICATION_PUBLIC_KEY_PATH (${keyPath}).`
      );
    }
    const fileContents = fs.readFileSync(keyPath, "utf8");
    const publicKeyPem = normalizeCashfreePublicKeyPem(fileContents);
    if (publicKeyPem) {
      return { configured: true, publicKeyPem, source: "file" };
    }
  }

  return { configured: false, publicKeyPem: "", source: "none" };
}

/**
 * Resolves Cashfree Verification Suite (Reverse Penny Drop) configuration lazily from process.env.
 * Throws a configuration error in production if credentials are missing or placeholders.
 */
export function getCashfreeVerificationConfig() {
  const clientId = String(process.env.CASHFREE_VERIFICATION_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.CASHFREE_VERIFICATION_CLIENT_SECRET || "").trim();
  const webhookSecret = String(process.env.CASHFREE_VERIFICATION_WEBHOOK_SECRET || "").trim();

  const explicitEnv = String(process.env.CASHFREE_VERIFICATION_ENV || "")
    .trim()
    .toLowerCase();
  const isProductionNode = process.env.NODE_ENV === "production";

  let environment;
  if (
    explicitEnv === "production" ||
    explicitEnv === "prod" ||
    explicitEnv === "live"
  ) {
    environment = "production";
  } else if (
    explicitEnv === "sandbox" ||
    explicitEnv === "test" ||
    explicitEnv === "development"
  ) {
    environment = "sandbox";
  } else if (isProductionNode) {
    environment = "production";
  } else {
    environment = "sandbox";
  }

  const baseUrl =
    environment === "production"
      ? "https://api.cashfree.com/verification"
      : "https://sandbox.cashfree.com/verification";

  const isProductionMode = isProductionNode || environment === "production";
  const isConfigured = !isPlaceholderValue(clientId) && !isPlaceholderValue(clientSecret);

  if (!isConfigured && isProductionMode) {
    throw new Error(
      "Cashfree Verification configuration error: Missing CASHFREE_VERIFICATION_CLIENT_ID or CASHFREE_VERIFICATION_CLIENT_SECRET in production."
    );
  }

  const publicKeyInfo = resolveCashfreeVerificationPublicKey();

  return {
    clientId: isConfigured ? clientId : "",
    clientSecret: isConfigured ? clientSecret : "",
    webhookSecret:
      !isPlaceholderValue(webhookSecret)
        ? webhookSecret
        : isConfigured
        ? clientSecret
        : "",
    publicKeyPem: publicKeyInfo.publicKeyPem,
    hasPublicKey: publicKeyInfo.configured,
    publicKeySource: publicKeyInfo.source,
    environment,
    baseUrl,
    isConfigured,
    isProductionMode,
    isDevSandbox: !isConfigured && !isProductionMode,
  };
}

export function buildCashfreeVerificationHeaders(config) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "x-client-id": config.clientId,
    "x-client-secret": config.clientSecret,
  };

  const publicKeyPem =
    config?.publicKeyPem || resolveCashfreeVerificationPublicKey().publicKeyPem;
  if (publicKeyPem && config?.clientId) {
    headers["x-cf-signature"] = generateCashfreePayoutSignature(
      config.clientId,
      publicKeyPem
    );
  }

  return headers;
}

/**
 * Executes an authenticated JSON request against Cashfree Verification Suite API.
 */
export async function cashfreeVerificationRequest(
  endpoint,
  { method = "GET", body = null, config = getCashfreeVerificationConfig() } = {}
) {
  if (!config.isConfigured) {
    throw new Error("Cashfree Verification API credentials are not configured.");
  }

  const fetchOptions = {
    method,
    headers: buildCashfreeVerificationHeaders(config),
    signal: AbortSignal.timeout(15000),
  };
  if (body && String(method).toUpperCase() !== "GET") {
    fetchOptions.body = JSON.stringify(body);
  }

  const response = await fetch(`${config.baseUrl}${endpoint}`, fetchOptions);
  const rawText = await response.text();
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { message: rawText };
    }
  }

  if (!response.ok) {
    const err = new Error(
      data?.message ||
        data?.code ||
        `Cashfree Verification API request failed (${response.status})`
    );
    err.status = response.status;
    err.code = data?.code || null;
    err.gatewayResponse = data;
    throw err;
  }

  return data;
}

/**
 * Creates a Reverse Penny Drop (UPI Intent ₹1 verification) request in Cashfree Verification Suite.
 */
export function createCashfreeReversePennyDrop(
  payload,
  config = getCashfreeVerificationConfig()
) {
  return cashfreeVerificationRequest("/reverse-penny-drop", {
    method: "POST",
    body: payload,
    config,
  });
}

/**
 * Fetches Reverse Penny Drop status and verified bank/UPI details from Cashfree Verification Suite.
 * Uses Cashfree's official GET /verification/remitter/status endpoint (ref_id / verification_id)
 * with graceful fallback to GET /verification/reverse-penny-drop for API version compatibility.
 */
export async function getCashfreeReversePennyDropStatus(
  { refId = "", verificationId = "" } = {},
  config = getCashfreeVerificationConfig()
) {
  const cleanRef = String(refId || "").trim();
  const cleanVerif = String(verificationId || "").trim();

  const attempts = [];
  if (cleanRef) {
    attempts.push(`/remitter/status?ref_id=${encodeURIComponent(cleanRef)}`);
  }
  if (cleanVerif) {
    attempts.push(`/remitter/status?verification_id=${encodeURIComponent(cleanVerif)}`);
  }
  if (cleanVerif) {
    attempts.push(`/reverse-penny-drop?verification_id=${encodeURIComponent(cleanVerif)}`);
  }
  if (cleanRef) {
    attempts.push(`/reverse-penny-drop?ref_id=${encodeURIComponent(cleanRef)}`);
  }

  let lastErr = null;
  for (const endpoint of attempts) {
    try {
      return await cashfreeVerificationRequest(endpoint, {
        method: "GET",
        config,
      });
    } catch (err) {
      lastErr = err;
      const status = Number(err?.status) || 0;
      if (![400, 404, 405, 422].includes(status)) {
        throw err;
      }
    }
  }

  throw lastErr || new Error("Unable to fetch Reverse Penny Drop status from Cashfree.");
}

/**
 * Normalizes and derives mobile UPI app intent deep links (`upi://`, `gpay://`, `phonepe://`, `paytmmp://`, `bhim://`)
 * from a Cashfree Reverse Penny Drop creation response.
 */
export function buildUpiIntentDeepLinks(cfResp = {}) {
  const nested = cfResp?.upi_links || cfResp?.payment_links || cfResp?.links || {};
  const rawUpi = String(
    cfResp?.upi_link ||
      nested?.upi_link ||
      nested?.default ||
      nested?.upi ||
      cfResp?.url ||
      ""
  ).trim();

  const extractQuery = (uri) => {
    const qIdx = uri.indexOf("?");
    return qIdx >= 0 ? uri.slice(qIdx + 1) : "";
  };

  const query = rawUpi.toLowerCase().startsWith("upi://") ? extractQuery(rawUpi) : "";

  const upiLink = rawUpi;
  const gpayLink =
    String(cfResp?.gpay || nested?.gpay || "").trim() ||
    (query ? `gpay://upi/pay?${query}` : upiLink);
  const phonepeLink =
    String(cfResp?.phonepe || nested?.phonepe || "").trim() ||
    (query ? `phonepe://pay?${query}` : upiLink);
  const paytmLink =
    String(cfResp?.paytm || nested?.paytm || "").trim() ||
    (query ? `paytmmp://pay?${query}` : upiLink);
  const bhimLink =
    String(cfResp?.bhim || nested?.bhim || "").trim() ||
    (query ? `bhim://upi/pay?${query}` : upiLink);

  const qrCode = String(cfResp?.qr_code || cfResp?.qrcode || "").trim();
  const parsedExpiry = cfResp?.valid_upto ? new Date(cfResp.valid_upto) : null;
  const validUpto =
    parsedExpiry && Number.isFinite(parsedExpiry.getTime())
      ? parsedExpiry
      : new Date(Date.now() + 10 * 60 * 1000);

  return {
    upiLink,
    gpayLink,
    phonepeLink,
    paytmLink,
    bhimLink,
    qrCode,
    validUpto,
  };
}

/**
 * Validates that a Cashfree webhook timestamp (epoch ms or epoch s) is within ±maxSkewMs (default 5 min)
 * to defend against replay attacks.
 */
export function isWebhookTimestampFresh(timestamp, maxSkewMs = 5 * 60 * 1000) {
  const raw = String(timestamp || "").trim();
  if (!raw) return false;
  if (/^\d{10,13}$/.test(raw)) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return false;
    // Cashfree sends 13-digit ms timestamps (or 10-digit seconds in some versions)
    const timestampMs = raw.length <= 10 ? num * 1000 : num;
    return Math.abs(Date.now() - timestampMs) <= maxSkewMs;
  }
  // Support ISO-8601 timestamps if sent by Cashfree Verification Suite webhooks
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(raw)) {
    const parsedMs = Date.parse(raw);
    if (!Number.isFinite(parsedMs)) return false;
    return Math.abs(Date.now() - parsedMs) <= maxSkewMs;
  }
  return false;
}

/**
 * Verifies Cashfree Payouts webhook HMAC-SHA256 signature using timingSafeEqual.
 */
export function verifyCashfreePayoutWebhookSignature(
  rawBody,
  timestamp,
  signature,
  secret
) {
  if (
    typeof rawBody !== "string" ||
    !rawBody ||
    typeof timestamp !== "string" ||
    !timestamp ||
    typeof signature !== "string" ||
    !signature ||
    typeof secret !== "string" ||
    !secret
  ) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}${rawBody}`)
    .digest("base64");

  const expectedBuf = Buffer.from(expected, "utf8");
  const signatureBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== signatureBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, signatureBuf);
}

export default {
  CASHFREE_PAYOUT_API_VERSION,
  getHostPayoutMinConfig,
  isPayoutMinLimitEnabled,
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
  getCashfreePayoutFundSourceId,
  getCashfreePayoutDefaultMode,
  estimateCashfreePayoutFeeINR,
  computeMaxAdminWithdrawableAfterFee,
  maskBankAccount,
  formatMaskedBankAccountX,
  isValidIfsc,
  isValidBankAccount,
  isValidUpiVpa,
  normalizeCashfreePublicKeyPem,
  resolveCashfreePayoutPublicKey,
  resolveCashfreeVerificationPublicKey,
  generateCashfreePayoutSignature,
  getCashfreePayoutConfig,
  getCashfreeVerificationConfig,
  buildCashfreePayoutHeaders,
  buildCashfreeVerificationHeaders,
  logCashfreePayoutStartupStatus,
  cashfreePayoutRequest,
  cashfreeVerificationRequest,
  createCashfreeBeneficiary,
  createCashfreeTransfer,
  getCashfreeTransferStatus,
  createCashfreeReversePennyDrop,
  getCashfreeReversePennyDropStatus,
  buildUpiIntentDeepLinks,
  isWebhookTimestampFresh,
  verifyCashfreePayoutWebhookSignature,
};
