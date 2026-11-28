import jwt from "jsonwebtoken";
import { getInviteSecret } from "./cryptoHelper.js";

const DEV_JWT_SECRET =
  "rosesparke_jwt_super_secure_key_2026_x99_secret_token";

const KNOWN_PLACEHOLDER_JWT_SECRETS = new Set([
  DEV_JWT_SECRET.toLowerCase(),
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
  "rosesparke",
  "qwerty",
]);

export const isWeakAdminPassword = (value) => {
  const clean = typeof value === "string" ? value.trim() : "";
  return (
    !clean ||
    clean.length < 8 ||
    WEAK_ADMIN_PASSWORDS.has(clean.toLowerCase())
  );
};

const isPlaceholderJwtSecret = (value) =>
  !value ||
  KNOWN_PLACEHOLDER_JWT_SECRETS.has(value.toLowerCase()) ||
  /_super_secure_key_/i.test(value) ||
  /^your_/i.test(value) ||
  /placeholder/i.test(value);

export const getJwtSecret = () => {
  const configured = String(process.env.JWT_SECRET || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    if (isPlaceholderJwtSecret(configured)) {
      throw new Error(
        "Security configuration error: JWT_SECRET must be set to a strong non-default secret in production."
      );
    }
    return configured;
  }

  return configured || DEV_JWT_SECRET;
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
        "Security configuration error: ADMIN_DEFAULT_PASSWORD must be at least 8 characters and not a weak default in production."
      );
    }
  }

  return { jwtSecret, inviteSecret };
};

const getJwtExpiresIn = () =>
  String(process.env.JWT_EXPIRES_IN || "").trim() || "7d";

/**
 * Generate a signed JWT token
 */
export const generateToken = (payload) => {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: getJwtExpiresIn(),
  });
};

/**
 * Verify a JWT token
 */
export const verifyToken = (token) => {
  const secret = getJwtSecret();
  try {
    return jwt.verify(token, secret);
  } catch {
    return null;
  }
};

export default {
  getJwtSecret,
  isWeakAdminPassword,
  validateProductionSecurityConfig,
  generateToken,
  verifyToken,
};
