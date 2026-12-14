import crypto from "crypto";
import jwt from "jsonwebtoken";
import { getInviteSecret } from "./cryptoHelper.js";

// Ephemeral per-process dev fallback (never a committed static secret literal)
const EPHEMERAL_DEV_JWT_SECRET = crypto.randomBytes(32).toString("hex");
const MIN_PROD_SECRET_LENGTH = 32;
export const MIN_ADMIN_PASSWORD_LENGTH = 12;

const KNOWN_PLACEHOLDER_JWT_SECRETS = new Set([
  "rosesparke_jwt_super_secure_key_2026_x99_secret_token",
  "your_jwt_secret",
  "changeme",
  "default_jwt_secret",
  "jwt_secret_placeholder",
]);

const WEAK_ADMIN_PASSWORDS = new Set([
  "123",
  "admin",
  "admin123",
  "password",
  "123456",
  "12345678",
  "123456789012",
  "rosesparke",
  "rosesparke123",
  "qwerty",
  "qwerty123",
  "password1234",
  "admin1234567",
  "rosesparke1234",
]);

export const isWeakAdminPassword = (value) => {
  const clean = typeof value === "string" ? value.trim() : "";
  return (
    !clean ||
    clean.length < MIN_ADMIN_PASSWORD_LENGTH ||
    WEAK_ADMIN_PASSWORDS.has(clean.toLowerCase())
  );
};

const isPlaceholderJwtSecret = (value) =>
  !value ||
  KNOWN_PLACEHOLDER_JWT_SECRETS.has(value.toLowerCase()) ||
  /_super_secure_key_/i.test(value) ||
  /^your_/i.test(value) ||
  /^<.+>$/.test(value) ||
  /placeholder/i.test(value);

export const getJwtSecret = () => {
  const configured = String(process.env.JWT_SECRET || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    if (
      isPlaceholderJwtSecret(configured) ||
      configured.length < MIN_PROD_SECRET_LENGTH
    ) {
      throw new Error(
        `Security configuration error: JWT_SECRET must be at least ${MIN_PROD_SECRET_LENGTH} characters and non-default in production.`
      );
    }
    return configured;
  }

  return configured || EPHEMERAL_DEV_JWT_SECRET;
};

/**
 * Validates all required cryptographic and admin secrets at startup.
 */
export const validateProductionSecurityConfig = () => {
  const jwtSecret = getJwtSecret();
  const inviteSecret = getInviteSecret();

  if (process.env.NODE_ENV === "production") {
    const adminDefaultPass = String(
      process.env.ADMIN_DEFAULT_PASSWORD || ""
    ).trim();
    if (adminDefaultPass && isWeakAdminPassword(adminDefaultPass)) {
      throw new Error(
        `Security configuration error: ADMIN_DEFAULT_PASSWORD must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters and not a weak default in production.`
      );
    }

    const adminApiKey = String(process.env.ADMIN_API_KEY || "").trim();
    if (
      adminApiKey &&
      (adminApiKey.length < MIN_PROD_SECRET_LENGTH ||
        /^your_/i.test(adminApiKey) ||
        /placeholder/i.test(adminApiKey))
    ) {
      throw new Error(
        `Security configuration error: ADMIN_API_KEY must be at least ${MIN_PROD_SECRET_LENGTH} characters and non-default in production.`
      );
    }

    const bankKey = String(process.env.BANK_ENCRYPTION_KEY || "").trim();
    if (
      bankKey &&
      (bankKey.length < MIN_PROD_SECRET_LENGTH ||
        /^your_/i.test(bankKey) ||
        /^<.+>$/.test(bankKey) ||
        /placeholder/i.test(bankKey))
    ) {
      throw new Error(
        `Security configuration error: BANK_ENCRYPTION_KEY must be at least ${MIN_PROD_SECRET_LENGTH} characters and non-default in production.`
      );
    }
  }

  return { jwtSecret, inviteSecret };
};

export const getJwtExpiresIn = () =>
  String(process.env.JWT_EXPIRES_IN || "").trim() || "7d";

/**
 * Converts JWT_EXPIRES_IN (e.g., "7d", "12h", "30m", "3600s", or numeric seconds) to milliseconds
 * so auth cookie maxAge matches token expiry dynamically.
 */
export const parseJwtExpiryMs = (expiresIn = getJwtExpiresIn()) => {
  const DEFAULT_MS = 7 * 24 * 60 * 60 * 1000;
  if (typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0) {
    return Math.round(expiresIn * 1000);
  }
  const raw = String(expiresIn || "").trim();
  if (!raw) return DEFAULT_MS;

  const numericOnly = Number(raw);
  if (Number.isFinite(numericOnly) && numericOnly > 0) {
    return Math.round(numericOnly * 1000);
  }

  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/i);
  if (!match) return DEFAULT_MS;

  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
  };
  return Math.max(60 * 1000, Math.round(value * (multipliers[unit] || 1000)));
};

export const PENDING_GOOGLE_TOKEN_PURPOSE = "google_registration_pending";
export const PENDING_GOOGLE_TOKEN_TTL_SECONDS = 15 * 60;

/**
 * Generate a signed HS256 JWT token
 */
export const generateToken = (payload) => {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: getJwtExpiresIn(),
  });
};

/**
 * Generate a short-lived (15-minute) single-use signed pending token for Google OAuth profile completion.
 * Explicitly scoped with `purpose: "google_registration_pending"` and unique `jti`
 * so it is never accepted as a session JWT and cannot be replayed.
 */
export const generatePendingGoogleToken = ({ email }) => {
  const cleanEmail = String(email || "").toLowerCase().trim();
  return jwt.sign(
    {
      purpose: PENDING_GOOGLE_TOKEN_PURPOSE,
      email: cleanEmail,
      emailVerified: true,
      jti: crypto.randomUUID(),
    },
    getJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: `${PENDING_GOOGLE_TOKEN_TTL_SECONDS}s`,
    }
  );
};

/**
 * Verify a Google registration pending token, distinguishing expiration from invalid signatures.
 */
export const verifyPendingGoogleToken = (token) => {
  const secret = getJwtSecret();
  if (!token || typeof token !== "string") {
    return { valid: false, expired: false, payload: null };
  }
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (
      decoded?.purpose !== PENDING_GOOGLE_TOKEN_PURPOSE ||
      typeof decoded?.email !== "string" ||
      !decoded.email.trim() ||
      decoded.emailVerified !== true
    ) {
      return { valid: false, expired: false, payload: null };
    }
    return { valid: true, expired: false, payload: decoded };
  } catch (err) {
    if (err?.name === "TokenExpiredError") {
      return { valid: false, expired: true, payload: null };
    }
    return { valid: false, expired: false, payload: null };
  }
};

/**
 * Verify a HS256 JWT token (explicitly rejects pending registration tokens)
 */
export const verifyToken = (token) => {
  const secret = getJwtSecret();
  if (!token || typeof token !== "string") {
    return null;
  }
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (decoded?.purpose === PENDING_GOOGLE_TOKEN_PURPOSE) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};

export default {
  getJwtSecret,
  getJwtExpiresIn,
  parseJwtExpiryMs,
  MIN_ADMIN_PASSWORD_LENGTH,
  isWeakAdminPassword,
  validateProductionSecurityConfig,
  generateToken,
  generatePendingGoogleToken,
  verifyPendingGoogleToken,
  verifyToken,
  PENDING_GOOGLE_TOKEN_PURPOSE,
  PENDING_GOOGLE_TOKEN_TTL_SECONDS,
};
