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
 * Minimum withdrawal amount in whole INR (default ₹300, configurable via PAYOUT_MIN_AMOUNT).
 */
export function getPayoutMinAmount() {
  const override = getRuntimePlatformConfig().payoutMinAmount;
  if (Number.isFinite(Number(override)) && Number(override) >= 1) {
    return Math.floor(Number(override));
  }
  const raw = process.env.PAYOUT_MIN_AMOUNT;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return 300;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 300;
  }
  return Math.floor(parsed);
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

  return {
    clientId: isConfigured ? clientId : "",
    clientSecret: isConfigured ? clientSecret : "",
    publicKeyPem: publicKeyInfo.publicKeyPem,
    hasPublicKey: publicKeyInfo.configured,
    publicKeySource: publicKeyInfo.source,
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
      return;
    }
    if (cfg.hasPublicKey) {
      console.log(
        `💸 Cashfree Payouts V2: Ready (${cfg.environment}) — RSA x-cf-signature active (${cfg.publicKeySource})`
      );
    } else {
      console.warn(
        `⚠️ [Cashfree Payouts Warning] Ready (${cfg.environment}) WITHOUT RSA x-cf-signature key. Set CASHFREE_PAYOUT_PUBLIC_KEY (or _BASE64) for dynamic-IP clouds like Render.`
      );
    }
  } catch (err) {
    console.warn(`⚠️ [Cashfree Payouts Warning] ${err?.message || err}`);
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
 * Validates that a Cashfree webhook timestamp (epoch ms or epoch s) is within ±maxSkewMs (default 5 min)
 * to defend against replay attacks.
 */
export function isWebhookTimestampFresh(timestamp, maxSkewMs = 5 * 60 * 1000) {
  const raw = String(timestamp || "").trim();
  if (!raw || !/^\d{10,13}$/.test(raw)) return false;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return false;
  // Cashfree sends 13-digit ms timestamps (or 10-digit seconds in some versions)
  const timestampMs = raw.length <= 10 ? num * 1000 : num;
  return Math.abs(Date.now() - timestampMs) <= maxSkewMs;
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
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
  estimateCashfreePayoutFeeINR,
  computeMaxAdminWithdrawableAfterFee,
  maskBankAccount,
  isValidIfsc,
  isValidBankAccount,
  isValidUpiVpa,
  normalizeCashfreePublicKeyPem,
  resolveCashfreePayoutPublicKey,
  generateCashfreePayoutSignature,
  getCashfreePayoutConfig,
  buildCashfreePayoutHeaders,
  logCashfreePayoutStartupStatus,
  cashfreePayoutRequest,
  createCashfreeBeneficiary,
  createCashfreeTransfer,
  getCashfreeTransferStatus,
  isWebhookTimestampFresh,
  verifyCashfreePayoutWebhookSignature,
};
