import { rateLimit, MemoryStore, ipKeyGenerator } from "express-rate-limit";

const limiterRegistry = [];

const getCleanBodyString = (value) =>
  typeof value === "string" ? value.trim() : "";

const resolveEnvMax = (envKey, fallbackMax) => {
  if (!envKey) return fallbackMax;
  const raw = process.env[envKey];
  if (raw === undefined || raw === "") return fallbackMax;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallbackMax;
};

/**
 * Extracts client IP safely, relying exclusively on Express `req.ip` (which honors configured `trust proxy`).
 */
export const getRequestIp = (req) => {
  const rawIp = req.ip || req.socket?.remoteAddress || "unknown";
  return String(rawIp || "unknown").trim() || "unknown";
};

const getNormalizedIp = (req) => ipKeyGenerator(getRequestIp(req));

/**
 * Resets all registered express-rate-limit MemoryStores (used by automated test suites).
 */
export const resetAllRateLimiters = async () => {
  await Promise.all(
    limiterRegistry.map((entry) =>
      typeof entry.store?.resetAll === "function"
        ? entry.store.resetAll()
        : Promise.resolve()
    )
  );
};

/**
 * Shared factory creating an isolated MemoryStore-backed rate limiter with standard 429 JSON output.
 */
export const createRateLimiter = ({
  name = "rate-limiter",
  windowMs = 60 * 1000,
  max = 60,
  envLimitKey = "",
  skipSuccessfulRequests = false,
  keyGenerator,
  message = "Too many requests.",
}) => {
  const store = new MemoryStore();
  const resolvedKeyGenerator =
    typeof keyGenerator === "function"
      ? keyGenerator
      : (req) => getNormalizedIp(req);

  const limiter = rateLimit({
    windowMs,
    limit: envLimitKey ? () => resolveEnvMax(envLimitKey, max) : max,
    standardHeaders: true,
    legacyHeaders: true,
    skipSuccessfulRequests,
    store,
    keyGenerator: resolvedKeyGenerator,
    validate: {
      xForwardedForHeader: false,
      forwardedHeader: false,
      keyGeneratorIpFallback: false,
    },
    handler: (req, res) => {
      const resetTime = req.rateLimit?.resetTime
        ? new Date(req.rateLimit.resetTime).getTime()
        : Date.now() + windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetTime - Date.now()) / 1000)
      );
      res.set("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        retryAfterSeconds,
        message: `${message} Please try again in ${retryAfterSeconds} seconds.`,
      });
    },
  });

  limiter.limiterName = name;
  limiter.store = store;
  limiterRegistry.push({ name, store, limiter });
  return limiter;
};

// 1. OTP Send / Resend / Forgot Password (protects Gmail SMTP reputation)
export const otpSendLimiter = createRateLimiter({
  name: "otp-send",
  windowMs: 15 * 60 * 1000,
  max: 5,
  envLimitKey: "RATE_LIMIT_OTP_SEND_MAX",
  keyGenerator: (req) => {
    const ip = getNormalizedIp(req);
    const cleanEmail = getCleanBodyString(req.body?.email).toLowerCase();
    return `${ip}:${cleanEmail}`;
  },
  message: "Too many OTP requests for this email.",
});

// 1b. Per-Email-Only OTP Rate Limit (prevents cross-IP distributed email bombing of one inbox)
export const otpEmailBurstLimiter = createRateLimiter({
  name: "otp-email-burst",
  windowMs: 15 * 60 * 1000,
  max: 5,
  envLimitKey: "RATE_LIMIT_OTP_EMAIL_MAX",
  keyGenerator: (req) => {
    const cleanEmail = getCleanBodyString(req.body?.email).toLowerCase();
    return cleanEmail || getNormalizedIp(req);
  },
  message: "Too many OTP requests for this email address.",
});

// 2. OTP Verification & Password Reset
export const otpVerifyLimiter = createRateLimiter({
  name: "otp-verify",
  windowMs: 15 * 60 * 1000,
  max: 10,
  envLimitKey: "RATE_LIMIT_OTP_VERIFY_MAX",
  keyGenerator: (req) => {
    const ip = getNormalizedIp(req);
    const cleanEmail = getCleanBodyString(req.body?.email).toLowerCase();
    return `${ip}:${cleanEmail}`;
  },
  message: "Too many OTP verification attempts.",
});

// 3. Client Auth Login / Register / Google / Quick-Connect / Host Invite Join
export const authLoginLimiter = createRateLimiter({
  name: "auth-login",
  windowMs: 15 * 60 * 1000,
  max: 10,
  envLimitKey: "RATE_LIMIT_AUTH_LOGIN_MAX",
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const ip = getNormalizedIp(req);
    const cleanEmail = getCleanBodyString(req.body?.email).toLowerCase();
    const cleanPhone = getCleanBodyString(req.body?.phone)
      .replace(/\D/g, "")
      .slice(-10);
    return `${ip}:${cleanEmail || cleanPhone}`;
  },
  message: "Too many authentication attempts.",
});

// 4. Host PIN Login (protects 4-digit Host PINs against brute force)
// Keys strictly on `identifier` (matching hostController.login) so ignored body fields cannot rotate keys.
export const hostPinLoginLimiter = createRateLimiter({
  name: "host-pin-login",
  windowMs: 15 * 60 * 1000,
  max: 8,
  envLimitKey: "RATE_LIMIT_HOST_PIN_LOGIN_MAX",
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const ip = getNormalizedIp(req);
    const rawIdentifier = getCleanBodyString(req.body?.identifier);
    const digitsOnly = rawIdentifier.replace(/\D/g, "").slice(-10);
    const cleanKey = digitsOnly || rawIdentifier.toLowerCase();
    return `${ip}:${cleanKey}`;
  },
  message: "Too many incorrect Host PIN attempts.",
});

// 4b. IP-only burst guard for Host PIN login (blocks credential stuffing / identifier rotation from one IP)
export const hostPinIpBurstLimiter = createRateLimiter({
  name: "host-pin-ip-burst",
  windowMs: 15 * 60 * 1000,
  max: 20,
  envLimitKey: "RATE_LIMIT_HOST_PIN_IP_MAX",
  skipSuccessfulRequests: true,
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many failed Host PIN attempts from this IP address.",
});

// 4b2. Host Forgot PIN Recovery Request Limiter
export const hostForgotPinLimiter = createRateLimiter({
  name: "host-forgot-pin",
  windowMs: 15 * 60 * 1000,
  max: 5,
  envLimitKey: "RATE_LIMIT_HOST_FORGOT_PIN_MAX",
  keyGenerator: (req) => {
    const ip = getNormalizedIp(req);
    const rawPhone = getCleanBodyString(req.body?.phone || req.body?.identifier);
    const digitsOnly = rawPhone.replace(/\D/g, "").slice(-10);
    return `${ip}:${digitsOnly || "unknown"}`;
  },
  message: "Too many Host PIN recovery requests.",
});

// 4b3. Host PIN Reset Verification Limiter
export const hostPinResetVerifyLimiter = createRateLimiter({
  name: "host-pin-reset-verify",
  windowMs: 15 * 60 * 1000,
  max: 10,
  envLimitKey: "RATE_LIMIT_HOST_PIN_RESET_VERIFY_MAX",
  keyGenerator: (req) => {
    const ip = getNormalizedIp(req);
    const rawPhone = getCleanBodyString(req.body?.phone || req.body?.identifier);
    const digitsOnly = rawPhone.replace(/\D/g, "").slice(-10);
    return `${ip}:${digitsOnly || "unknown"}`;
  },
  message: "Too many Host PIN reset attempts.",
});

// 4c. IP-only burst guard for Client Auth / Google / Invite endpoints
export const authIpBurstLimiter = createRateLimiter({
  name: "auth-ip-burst",
  windowMs: 15 * 60 * 1000,
  max: 30,
  envLimitKey: "RATE_LIMIT_AUTH_IP_MAX",
  skipSuccessfulRequests: true,
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many authentication attempts from this IP address.",
});

// 4d. IP-only burst guard for OTP Verification & Password Reset
export const otpVerifyIpBurstLimiter = createRateLimiter({
  name: "otp-verify-ip-burst",
  windowMs: 15 * 60 * 1000,
  max: 25,
  envLimitKey: "RATE_LIMIT_OTP_VERIFY_IP_MAX",
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many verification attempts from this IP address.",
});

// 5. Admin Login
export const adminLoginLimiter = createRateLimiter({
  name: "admin-login",
  windowMs: 15 * 60 * 1000,
  max: 6,
  envLimitKey: "RATE_LIMIT_ADMIN_LOGIN_MAX",
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${getNormalizedIp(req)}`,
  message: "Too many failed Administrator sign-in attempts.",
});

// 6. Authenticated Financial & Reward Actions (MUST mount AFTER auth middleware)
export const financialActionLimiter = createRateLimiter({
  name: "financial-action",
  windowMs: 5 * 60 * 1000,
  max: 25,
  envLimitKey: "RATE_LIMIT_FINANCIAL_MAX",
  keyGenerator: (req) =>
    String(
      req.user?._id ||
        req.admin?._id ||
        req.hostUser?._id ||
        req.admin?.username ||
        getNormalizedIp(req)
    ),
  message: "Too many financial or reward requests.",
});

// 7. Authenticated WebRTC ICE / TURN Endpoint (MUST mount AFTER requireAnyAuthenticatedSession)
export const webrtcIceLimiter = createRateLimiter({
  name: "webrtc-ice",
  windowMs: 5 * 60 * 1000,
  max: 45,
  envLimitKey: "RATE_LIMIT_WEBRTC_ICE_MAX",
  keyGenerator: (req) =>
    String(req.authSession?.userId || req.user?._id || getNormalizedIp(req)),
  message: "Too many WebRTC ICE configuration requests.",
});

// 8. Light Public Read Protection
export const publicReadLimiter = createRateLimiter({
  name: "public-read",
  windowMs: 60 * 1000,
  max: 120,
  envLimitKey: "RATE_LIMIT_PUBLIC_READ_MAX",
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many requests.",
});

// 9. Per-IP Burst Guard for OTP endpoints (prevents cross-email SMTP flooding from a single IP)
export const otpIpBurstLimiter = createRateLimiter({
  name: "otp-ip-burst",
  windowMs: 15 * 60 * 1000,
  max: 25,
  envLimitKey: "RATE_LIMIT_OTP_IP_MAX",
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many verification code requests from this IP address.",
});

// 10. Grievance Submission Rate Limit
export const grievanceLimiter = createRateLimiter({
  name: "grievance-submit",
  windowMs: 15 * 60 * 1000,
  max: 5,
  envLimitKey: "RATE_LIMIT_GRIEVANCE_MAX",
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many grievance submissions.",
});

// 11. Nickname Availability Check Rate Limit (prevents enumeration & scraping)
export const nicknameCheckLimiter = createRateLimiter({
  name: "nickname-check",
  windowMs: 60 * 1000,
  max: 30,
  envLimitKey: "RATE_LIMIT_NICKNAME_CHECK_MAX",
  keyGenerator: (req) => getNormalizedIp(req),
  message: "Too many nickname availability checks.",
});

// 12. Authenticated Profile / Safety / Logout Action Limiter
export const accountActionLimiter = createRateLimiter({
  name: "account-action",
  windowMs: 5 * 60 * 1000,
  max: 30,
  envLimitKey: "RATE_LIMIT_ACCOUNT_ACTION_MAX",
  keyGenerator: (req) =>
    String(
      req.user?._id ||
        req.hostUser?._id ||
        req.admin?._id ||
        getNormalizedIp(req)
    ),
  message: "Too many account requests.",
});

// 13. Payment Order Status Polling Limiter
export const orderStatusLimiter = createRateLimiter({
  name: "order-status",
  windowMs: 60 * 1000,
  max: 40,
  envLimitKey: "RATE_LIMIT_ORDER_STATUS_MAX",
  keyGenerator: (req) =>
    String(req.user?._id || getNormalizedIp(req)),
  message: "Too many payment status checks.",
});

export default {
  getRequestIp,
  createRateLimiter,
  resetAllRateLimiters,
  otpSendLimiter,
  otpEmailBurstLimiter,
  otpIpBurstLimiter,
  otpVerifyLimiter,
  otpVerifyIpBurstLimiter,
  authLoginLimiter,
  authIpBurstLimiter,
  hostPinLoginLimiter,
  hostPinIpBurstLimiter,
  hostForgotPinLimiter,
  hostPinResetVerifyLimiter,
  adminLoginLimiter,
  financialActionLimiter,
  webrtcIceLimiter,
  publicReadLimiter,
  grievanceLimiter,
  nicknameCheckLimiter,
  accountActionLimiter,
  orderStatusLimiter,
};
