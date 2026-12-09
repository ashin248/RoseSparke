/**
 * Client-side nickname validation mirroring backend rules in validationHelper.js.
 * Provides instant UX feedback before calling the rate-limited /auth/check-nickname endpoint.
 */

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

export function sanitizeNicknameInput(value) {
  return String(value || "")
    .replace(/[^a-zA-Z0-9_]/g, "")
    .slice(0, 20);
}

export function validateNicknameClient(rawValue) {
  const clean = String(rawValue || "").trim();
  if (!clean) {
    return {
      valid: false,
      code: "NICKNAME_REQUIRED",
      message: "Please choose a nickname.",
    };
  }
  if (!NICKNAME_REGEX.test(clean)) {
    return {
      valid: false,
      code: "NICKNAME_INVALID",
      message: "Nickname must be 3–20 characters (letters, numbers, underscores only).",
    };
  }

  const lower = clean.toLowerCase();
  const compact = lower.replace(/_/g, "");
  const tokens = lower.split("_").filter(Boolean);

  const isReserved =
    RESERVED_NICKNAME_EXACT.has(lower) ||
    RESERVED_NICKNAME_EXACT.has(compact) ||
    /^admin\d*$|^admin_|_admin\d*$/i.test(lower) ||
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
