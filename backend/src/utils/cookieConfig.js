/**
 * Central HTTP-Only Auth Cookie Configuration for RoseSparke Backend
 *
 * Cleanly supports:
 * - Local development (`http://localhost:*`): `secure: false`, `sameSite: "lax"`, no `domain`
 * - Custom API subdomain (`https://rosesparke.com` + `https://api.rosesparke.com`):
 *   Set `COOKIE_DOMAIN=.rosesparke.com` and `COOKIE_SAME_SITE=lax` (default).
 * - Cross-site preview/staging deployments (`*.vercel.app` -> `*.onrender.com`):
 *   Opt in via `COOKIE_SAME_SITE=none` (automatically enforces `secure: true`).
 */

const VALID_COOKIE_DOMAIN_REGEX =
  /^\.?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const IPV4_REGEX = /^\.?\d{1,3}(?:\.\d{1,3}){3}$/;

export function normalizeCookieDomain(rawDomain) {
  let clean = String(rawDomain || "").trim();
  if (!clean) return undefined;

  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }

  // Allow accidental URL paste (e.g. "https://rosesparke.com") by extracting hostname
  if (/^https?:\/\//i.test(clean)) {
    try {
      clean = new URL(clean).hostname;
    } catch {
      return undefined;
    }
  }

  clean = clean.toLowerCase();
  if (
    !clean ||
    clean === "localhost" ||
    clean.endsWith(".localhost") ||
    IPV4_REGEX.test(clean) ||
    clean.includes(":")
  ) {
    return undefined;
  }

  return VALID_COOKIE_DOMAIN_REGEX.test(clean) ? clean : undefined;
}

export function resolveCookieSameSite(rawSameSite) {
  const normalized = String(rawSameSite || "").trim().toLowerCase();
  if (normalized === "none" || normalized === "strict" || normalized === "lax") {
    return normalized;
  }
  return "lax";
}

/**
 * Returns consistent cookie options for both `res.cookie(...)` and `res.clearCookie(...)`.
 */
export function getAuthCookieOptions() {
  const sameSite = resolveCookieSameSite(process.env.COOKIE_SAME_SITE);
  const secure = process.env.NODE_ENV === "production" || sameSite === "none";
  const domain = normalizeCookieDomain(process.env.COOKIE_DOMAIN);

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
    ...(domain ? { domain } : {}),
  };
}

export default {
  normalizeCookieDomain,
  resolveCookieSameSite,
  getAuthCookieOptions,
};
