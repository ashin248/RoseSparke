import { decryptBankAccount } from "./cryptoHelper.js";

/**
 * validationHelper.js
 * -------------------
 * Shared security validation and sanitization helpers for RoseSparke backend
 * controllers and Socket.IO handlers.
 */

export const DEFAULT_CLIENT_AVATAR = "/rosesparke.logoMain.png";
export const USER_CODE_REGEX = /^RSU-\d{6}$/;
export const NICKNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

const RESERVED_NICKNAME_EXACT = new Set([
  "admin",
  "administrator",
  "superadmin",
  "support",
  "helpdesk",
  "rosesparke",
  "rose_sparke",
  "host",
  "moderator",
  "mod",
  "staff",
  "official",
  "system",
  "owner",
  "root",
  "team",
  "security",
  "grievance",
  "billing",
  "payment",
  "payments",
  "caller",
  "rosesparke_caller",
  "quick_caller",
  "user",
  "client",
  "service",
  "manager",
  "operator",
  "help",
  "verified",
]);

const RESERVED_NICKNAME_SUBSTRINGS = [
  "support",
  "rosesparke",
  "moderator",
  "official",
  "superadmin",
  "grievance",
  "helpdesk",
];

// Word-boundary admin check (blocks admin, admin123, admin_rs, rs_admin without blocking Padmini/badminton)
const RESERVED_ADMIN_BOUNDARY_REGEX = /^admin\d*$|^admin_|_admin\d*$/i;

const RESERVED_NICKNAME_TOKENS = new Set([
  "admin",
  "administrator",
  "superadmin",
  "support",
  "helpdesk",
  "rosesparke",
  "host",
  "moderator",
  "mod",
  "staff",
  "official",
  "system",
  "owner",
  "root",
  "team",
  "security",
  "grievance",
  "billing",
  "payment",
  "payments",
  "verified",
]);

/**
 * Escapes special RegExp characters in untrusted user input.
 */
export function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Validates a client nickname for format and reserved impersonation keywords.
 */
export function validateNickname(rawValue) {
  const clean = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!clean) {
    return {
      valid: false,
      code: "NICKNAME_REQUIRED",
      message: "Nickname is required to register.",
    };
  }
  if (!NICKNAME_REGEX.test(clean)) {
    return {
      valid: false,
      code: "NICKNAME_INVALID",
      message: "Nickname must be 3–20 characters using only letters, numbers, and underscores.",
    };
  }

  const lower = clean.toLowerCase();
  const compact = lower.replace(/_/g, "");
  const tokens = lower.split("_").filter(Boolean);

  const isReserved =
    RESERVED_NICKNAME_EXACT.has(lower) ||
    RESERVED_NICKNAME_EXACT.has(compact) ||
    RESERVED_ADMIN_BOUNDARY_REGEX.test(lower) ||
    RESERVED_NICKNAME_SUBSTRINGS.some((word) => compact.includes(word)) ||
    tokens.some((token) => {
      const strippedDigits = token.replace(/\d+$/, "");
      return (
        RESERVED_NICKNAME_TOKENS.has(token) ||
        (strippedDigits.length > 0 && RESERVED_NICKNAME_TOKENS.has(strippedDigits))
      );
    });

  if (isReserved) {
    return {
      valid: false,
      code: "NICKNAME_RESERVED",
      message: "This nickname is reserved and cannot be used. Please choose another.",
    };
  }

  return {
    valid: true,
    nickname: clean,
    nicknameLower: lower,
  };
}

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_RELATIVE_ASSET_ALLOWLIST = new Set([
  "/rosesparke.logoMain.png",
  "/rosesparke-email-logo.png",
]);
const SAFE_UPLOAD_RELATIVE_REGEX =
  /^\/uploads\/[a-zA-Z0-9_\-./]+\.(png|jpe?g|webp|gif)$/i;

const PRIVATE_OR_LOOPBACK_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?)$/i;

const MAX_AVATAR_URL_LENGTH = 512 * 1024; // 512KB encoded max for inline raster data URLs
const MAX_SOCKET_AVATAR_LENGTH = 256 * 1024; // 256KB max for socket signaling metadata

function hasControlChars(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validates that an image / avatar URL uses a safe scheme and format.
 * Explicitly blocks javascript:, vbscript:, data:text/*, data:image/svg+xml,
 * /api/* internal relative paths, and private/loopback hosts in production.
 */
export function isSafeImageUrl(value, { maxLength = MAX_AVATAR_URL_LENGTH } = {}) {
  if (typeof value !== "string") return false;
  const raw = value.trim();
  if (!raw || raw.length > maxLength) return false;
  if (hasControlChars(raw)) return false;

  if (raw.startsWith("/")) {
    if (raw.startsWith("//") || raw.includes("..") || raw.includes("\\")) return false;
    if (SAFE_RELATIVE_ASSET_ALLOWLIST.has(raw)) return true;
    return SAFE_UPLOAD_RELATIVE_REGEX.test(raw);
  }

  const lower = raw.toLowerCase();
  if (lower.startsWith("data:")) {
    return SAFE_DATA_IMAGE_REGEX.test(raw);
  }

  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    try {
      const parsed = new URL(raw);
      const isProd = process.env.NODE_ENV === "production";
      if (isProd) {
        if (parsed.protocol !== "https:") return false;
        if (PRIVATE_OR_LOOPBACK_HOST_REGEX.test(parsed.hostname)) return false;
      } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return false;
      }
      return Boolean(parsed.hostname);
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Sanitizes an avatar URL for Socket.IO signaling metadata.
 * Returns "" if invalid or unsafe.
 */
export function sanitizeSocketAvatarUrl(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  return isSafeImageUrl(trimmed, { maxLength: MAX_SOCKET_AVATAR_LENGTH })
    ? trimmed
    : "";
}

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const REPEATED_TEN_DIGITS_REGEX = /^(\d)\1{9}$/;

/**
 * Extracts numeric digits from a phone string.
 */
export function normalizePhoneDigits(phone) {
  return String(phone || "").replace(/\D/g, "");
}

/**
 * Normalizes and strictly validates a 10-digit Indian mobile number (starting with 6–9),
 * stripping optional +91 or leading 0 and rejecting dummy repeated digits (e.g. 9999999999).
 * Returns the canonical 10-digit string or null if invalid.
 */
export function normalizeIndianMobileNumber(phone) {
  let digits = normalizePhoneDigits(phone);
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (!INDIAN_MOBILE_REGEX.test(digits)) return null;
  if (REPEATED_TEN_DIGITS_REGEX.test(digits)) return null;
  return digits;
}

/**
 * Checks whether a phone string contains a plausible E.164/local digit length (10-15 digits).
 */
export function isValidPhoneNumber(phone) {
  const digits = normalizePhoneDigits(phone);
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Compares two phone strings strictly while tolerating optional leading 0 or India +91 prefix.
 */
export function phonesMatch(phoneA, phoneB) {
  const a = normalizePhoneDigits(phoneA);
  const b = normalizePhoneDigits(phoneB);
  if (!a || !b) return false;
  if (a === b) return true;

  const stripIndiaPrefix = (d) => {
    if (d.length === 12 && d.startsWith("91")) return d.slice(2);
    if (d.length === 11 && d.startsWith("0")) return d.slice(1);
    return d;
  };

  const normA = stripIndiaPrefix(a);
  const normB = stripIndiaPrefix(b);
  return normA.length === 10 && normB.length === 10 && normA === normB;
}

/**
 * Safely parses boolean inputs without suffering JS's Boolean("false") === true trap.
 */
export function parseStrictBoolean(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
    return fallback;
  }
  if (typeof value === "string") {
    const clean = value.trim().toLowerCase();
    if (clean === "true" || clean === "1" || clean === "yes") return true;
    if (clean === "false" || clean === "0" || clean === "no") return false;
  }
  return fallback;
}

/**
 * Masks sensitive bank account numbers (plaintext or encrypted at rest), showing only the last 4 digits.
 */
export function maskBankAccount(accountNumber) {
  const decrypted = decryptBankAccount(accountNumber);
  const raw = String(decrypted || "").trim();
  if (!raw) return "";
  if (raw.includes("•")) return raw;
  if (raw.length <= 4) return "•".repeat(raw.length);
  return `${"•".repeat(Math.max(4, raw.length - 4))}${raw.slice(-4)}`;
}
