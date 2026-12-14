import crypto from "crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { OtpVerification } from "../models/OtpVerification.js";
import { Report } from "../models/Report.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  generateToken,
  generatePendingGoogleToken,
  verifyPendingGoogleToken,
  verifyToken,
  parseJwtExpiryMs,
  PENDING_GOOGLE_TOKEN_TTL_SECONDS,
} from "../utils/tokenGenerator.js";
import {
  AUDIO_COINS_PER_MINUTE,
  VIDEO_COINS_PER_MINUTE,
} from "../config/pricing.js";
import { sendOtpEmail, sendGrievanceAckEmail } from "../services/emailService.js";
import { getAuthCookieOptions } from "../utils/cookieConfig.js";
import {
  DEFAULT_CLIENT_AVATAR,
  escapeRegex,
  isSafeImageUrl,
  normalizeIndianMobileNumber,
  validateNickname,
} from "../utils/validationHelper.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_OTP_PURPOSES = new Set(["verification", "login"]);
const VERIFY_OTP_ALLOWED_PURPOSES = new Set(["verification", "login"]);
const MAX_OTP_FAILED_ATTEMPTS = 5;
const MAX_PASSWORD_LENGTH = 128;
const MAX_LOGIN_HISTORY = 20;
const DUMMY_BCRYPT_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

let cachedOAuthClient = null;
let cachedOAuthClientId = "";
const getGoogleOAuthClient = (clientId) => {
  if (!cachedOAuthClient || cachedOAuthClientId !== clientId) {
    cachedOAuthClient = new OAuth2Client(clientId);
    cachedOAuthClientId = clientId;
  }
  return cachedOAuthClient;
};

// Single-use jti tracker for Google registration pendingTokens (auto-pruned)
const consumedPendingGoogleJtis = new Map();
const isPendingGoogleJtiConsumed = (jti) => {
  if (!jti) return false;
  const now = Date.now();
  if (consumedPendingGoogleJtis.size > 5000) {
    for (const [k, exp] of consumedPendingGoogleJtis.entries()) {
      if (now > exp) consumedPendingGoogleJtis.delete(k);
    }
  }
  const exp = consumedPendingGoogleJtis.get(jti);
  if (!exp) return false;
  if (now > exp) {
    consumedPendingGoogleJtis.delete(jti);
    return false;
  }
  return true;
};
const markPendingGoogleJtiConsumed = (jti) => {
  if (!jti) return;
  consumedPendingGoogleJtis.set(
    jti,
    Date.now() + (PENDING_GOOGLE_TOKEN_TTL_SECONDS + 60) * 1000
  );
};

const serializeAuthUser = (user) => {
  if (!user) return null;
  const isClient = user.role !== "admin";
  return {
    id: user._id ? String(user._id) : user.id,
    _id: user._id,
    userCode: user.userCode || null,
    email: user.email,
    phone: user.phone || null,
    nickname: user.nickname,
    avatar: isClient ? DEFAULT_CLIENT_AVATAR : user.avatar || DEFAULT_CLIENT_AVATAR,
    role: user.role || "client",
    coinBalance: Number(user.coinBalance) || 0,
    rewardCoinBalance: Number(user.rewardCoinBalance) || 0,
    freeCoinBalance: Number(user.freeCoinBalance) || 0,
    isWalletFrozen: Boolean(user.isWalletFrozen),
    blockedHostIds: Array.isArray(user.blockedHostIds) ? user.blockedHostIds : [],
    is18PlusVerified: Boolean(user.is18PlusVerified),
    termsAccepted: Boolean(user.termsAccepted),
    termsAcceptedAt: user.termsAcceptedAt || null,
    authProvider: user.authProvider || "email",
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt || null,
  };
};

const appendLoginHistory = (user, entry) => {
  const history = Array.isArray(user.loginHistory) ? user.loginHistory : [];
  history.push(entry);
  if (history.length > MAX_LOGIN_HISTORY) {
    user.loginHistory = history.slice(-MAX_LOGIN_HISTORY);
  } else {
    user.loginHistory = history;
  }
};

const isDuplicateNicknameError = (err) =>
  err?.code === 11000 &&
  (Boolean(err?.keyPattern?.nicknameLower) ||
    String(err?.message || "").includes("nicknameLower"));

const disconnectUserSockets = (req, userId) => {
  try {
    const io = req.app?.get?.("io");
    if (io && userId) {
      io.in(`user:${String(userId)}`).disconnectSockets(true);
    }
  } catch {
    // Ignore disconnect errors in mock/test environments
  }
};

const asScalarString = (value) => {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
};

const hasExplicitLegalConsent = (is18PlusVerified, termsAccepted) =>
  is18PlusVerified === true && termsAccepted === true;

const maskEmailHint = (email) => {
  const clean = String(email || "").trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return "";
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(2, Math.min(5, local.length - visible.length)))}@${domain}`;
};

const isNicknameTaken = async (nicknameLower, excludeUserId = null) => {
  if (!nicknameLower) return false;
  const query = {
    $or: [
      { nicknameLower },
      { nickname: new RegExp(`^${escapeRegex(nicknameLower)}$`, "i") },
    ],
  };
  if (excludeUserId && mongoose.isValidObjectId(excludeUserId)) {
    query._id = { $ne: excludeUserId };
  }
  const existing = await User.exists(query);
  return Boolean(existing);
};

const createUserWithUniqueCode = async (docData, maxRetries = 5) => {
  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    try {
      return await User.create({
        ...docData,
        avatar: DEFAULT_CLIENT_AVATAR,
      });
    } catch (err) {
      const isUserCodeDup =
        err?.code === 11000 &&
        (err?.keyPattern?.userCode || String(err?.message || "").includes("userCode"));
      if (isUserCodeDup && attempt < maxRetries - 1) {
        continue;
      }
      throw err;
    }
  }
  throw new Error("Unable to create user with a unique User ID.");
};

const verifyOtpAttempt = async ({ email, otp, purposeFilter }) => {
  const record = await OtpVerification.findOne({
    email,
    ...purposeFilter,
    isVerified: false,
    invalidatedAt: null,
  }).sort({ createdAt: -1 });

  if (!record || (record.expiresAt && new Date() > record.expiresAt)) {
    return {
      ok: false,
      status: 400,
      body: { success: false, message: "Invalid or expired OTP." },
    };
  }

  if ((record.failedAttempts || 0) >= MAX_OTP_FAILED_ATTEMPTS) {
    await OtpVerification.findByIdAndUpdate(record._id, {
      $set: { invalidatedAt: new Date() },
    });
    return {
      ok: false,
      status: 429,
      body: {
        success: false,
        code: "OTP_MAX_ATTEMPTS",
        message:
          "Too many incorrect OTP attempts. Please request a new verification code.",
      },
    };
  }

  const isValidOtp = OtpVerification.verifyOtp(
    record.otp,
    email,
    record.purpose,
    otp
  );

  if (!isValidOtp) {
    const updated = await OtpVerification.findByIdAndUpdate(
      record._id,
      { $inc: { failedAttempts: 1 } },
      { new: true }
    );
    const attempts =
      updated?.failedAttempts ?? (record.failedAttempts || 0) + 1;

    if (attempts >= MAX_OTP_FAILED_ATTEMPTS) {
      await OtpVerification.findByIdAndUpdate(record._id, {
        $set: { invalidatedAt: new Date() },
      });
      return {
        ok: false,
        status: 429,
        body: {
          success: false,
          code: "OTP_MAX_ATTEMPTS",
          message:
            "Too many incorrect OTP attempts. Please request a new verification code.",
        },
      };
    }

    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        message: "Invalid or expired OTP.",
        attemptsRemaining: Math.max(0, MAX_OTP_FAILED_ATTEMPTS - attempts),
      },
    };
  }

  return { ok: true, record };
};

const claimOtpRecordAtomically = async (recordId) => {
  return OtpVerification.findOneAndUpdate(
    {
      _id: recordId,
      isVerified: false,
      invalidatedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { isVerified: true } },
    { new: true }
  );
};

const getCookieOptions = () => getAuthCookieOptions();

const getClientIp = (req) => {
  return (
    req.ip ||
    req.socket?.remoteAddress ||
    "unknown"
  );
};

const setAuthCookie = (res, token) => {
  res.cookie("rosesparke_token", token, {
    ...getCookieOptions(),
    maxAge: parseJwtExpiryMs(),
  });
};

export const getAuthStatus = (req, res) => {
  return res.json({
    success: true,
    service: "RoseSparke Authentication Gateway",
    status: "active",
    endpoints: {
      otp: "POST /auth/send-otp",
      verifyOtp: "POST /auth/verify-otp",
      google: "POST /auth/google",
      me: "GET /auth/me",
      profile: "PUT /auth/profile",
    },
    authenticated: Boolean(req.user),
    user: req.user
      ? {
          id: req.user._id,
          email: req.user.email,
          nickname: req.user.nickname,
          role: req.userRole || req.user.role,
        }
      : null,
    timestamp: new Date().toISOString(),
  });
};

/**
 * Auth Controller with 18+ Age & Legal Terms Compliance Logging
 */
export const register = async (req, res, next) => {
  try {
    const { email, password, nickname, otp, is18PlusVerified, termsAccepted } = req.body;
    const cleanEmail = asScalarString(email).toLowerCase().trim();
    const cleanPassword = asScalarString(password);
    const cleanNickname = asScalarString(nickname).trim();
    const cleanOtp = asScalarString(otp).trim();
    if (!cleanEmail || !cleanPassword) {
      return res.status(400).json({ success: false, message: "Email and password are required." });
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address." });
    }
    if (cleanPassword.length < 6 || cleanPassword.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Password must be between 6 and ${MAX_PASSWORD_LENGTH} characters.`,
      });
    }
    if (!cleanOtp) {
      return res.status(400).json({
        success: false,
        code: "OTP_REQUIRED",
        message: "Email verification OTP is required to register with a password.",
      });
    }

    if (!hasExplicitLegalConsent(is18PlusVerified, termsAccepted)) {
      return res.status(400).json({
        success: false,
        code: "TERMS_REQUIRED",
        message: "You must confirm you are 18+ and accept the Terms & Conditions to proceed.",
      });
    }

    const nickCheck = validateNickname(cleanNickname);
    if (!nickCheck.valid) {
      return res.status(400).json({
        success: false,
        code: nickCheck.code,
        message: nickCheck.message,
      });
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        code: "ACCOUNT_ALREADY_EXISTS",
        message: "Email already registered.",
      });
    }

    if (await isNicknameTaken(nickCheck.nicknameLower)) {
      return res.status(409).json({
        success: false,
        code: "NICKNAME_TAKEN",
        message: "This nickname is already taken. Please choose another.",
      });
    }

    const otpCheck = await verifyOtpAttempt({
      email: cleanEmail,
      otp: cleanOtp,
      purposeFilter: { purpose: "verification" },
    });
    if (!otpCheck.ok) {
      return res.status(otpCheck.status).json(otpCheck.body);
    }

    const claimedOtp = await claimOtpRecordAtomically(otpCheck.record._id);
    if (!claimedOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid or already used OTP.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(cleanPassword, salt);
    const clientIp = getClientIp(req);

    let user;
    try {
      user = await createUserWithUniqueCode({
        email: cleanEmail,
        password: hashedPassword,
        nickname: nickCheck.nickname,
        avatar: DEFAULT_CLIENT_AVATAR,
        role: "client",
        coinBalance: 0,
        authProvider: "email",
        emailVerified: true,
        is18PlusVerified: true,
        termsAccepted: true,
        termsAcceptedAt: new Date(),
        signupIpAddress: clientIp,
        ipAddress: clientIp,
        loginHistory: [
          {
            ip: clientIp,
            timestamp: new Date(),
            userAgent: req.headers["user-agent"] || "Unknown Device",
          },
        ],
      });
    } catch (createErr) {
      if (isDuplicateNicknameError(createErr)) {
        return res.status(409).json({
          success: false,
          code: "NICKNAME_TAKEN",
          message: "This nickname is already taken. Please choose another.",
        });
      }
      throw createErr;
    }

    // Record compliance audit log for registration (retained until account cancellation + 185 days)
    await AuditLog.create({
      userId: user._id.toString(),
      userRole: user.role,
      action: "USER_REGISTER",
      ipAddress: clientIp,
      userAgent: req.headers["user-agent"] || "Unknown Device",
      details: {
        userCode: user.userCode,
        email: user.email,
        authProvider: user.authProvider,
        is18PlusVerified: user.is18PlusVerified,
        termsAccepted: user.termsAccepted,
        termsAcceptedAt: user.termsAcceptedAt,
      },
    }).catch((err) => console.error("[AuditLog Error] register:", err.message));

    const token = generateToken({
      id: user._id,
      email: user.email,
      role: user.role,
      tokenVersion: user.tokenVersion || 0,
    });
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      token,
      user: serializeAuthUser(user),
    });
  } catch (error) {
    next(error);
  }
};

export const validateEmail = async (req, res, next) => {
  try {
    const cleanEmail = asScalarString(req.body?.email).trim();
    const isValid = EMAIL_REGEX.test(cleanEmail);
    return res.json({ success: isValid, valid: isValid });
  } catch (error) {
    next(error);
  }
};

export const sendOtp = async (req, res, next) => {
  try {
    const { email, purpose = "verification", mode } = req.body;
    const cleanEmail = asScalarString(email).toLowerCase().trim();
    if (!cleanEmail) return res.status(400).json({ success: false, message: "Email is required." });
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address." });
    }
    const cleanPurpose = asScalarString(purpose || "verification").trim();
    if (!ALLOWED_OTP_PURPOSES.has(cleanPurpose)) {
      return res.status(400).json({ success: false, message: "Invalid OTP purpose." });
    }

    if (mode === "login" && cleanPurpose === "verification") {
      const existingUser = await User.findOne({ email: cleanEmail });
      if (!existingUser) {
        return res.status(404).json({
          success: false,
          code: "ACCOUNT_NOT_FOUND",
          email: cleanEmail,
          message: "No account found with this email. Please create an account in Create Account.",
        });
      }
      if (existingUser.isBanned || existingUser.isDeleted) {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_SUSPENDED",
          message: "This account is currently suspended. Please contact support.",
        });
      }
    }

    if (mode === "register" && cleanPurpose === "verification") {
      const existingUser = await User.findOne({ email: cleanEmail });
      if (existingUser) {
        if (existingUser.isBanned || existingUser.isDeleted) {
          return res.status(403).json({
            success: false,
            code: "ACCOUNT_SUSPENDED",
            message: "This account is currently suspended. Please contact support.",
          });
        }
        return res.status(409).json({
          success: false,
          code: "ACCOUNT_ALREADY_EXISTS",
          email: cleanEmail,
          message: "An account already exists with this email. Please sign in instead.",
        });
      }
    }

    // Generate cryptographically random 6-digit OTP and invalidate prior unused codes for this purpose
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    await OtpVerification.updateMany(
      { email: cleanEmail, purpose: cleanPurpose, isVerified: false, invalidatedAt: null },
      { $set: { invalidatedAt: new Date() } }
    );

    const createdOtp = await OtpVerification.create({
      email: cleanEmail,
      otp,
      purpose: cleanPurpose,
      expiresAt,
      failedAttempts: 0,
    });

    // Dispatch branded verification email via HTTPS Email API / SMTP
    const emailResult = await sendOtpEmail(cleanEmail, otp, cleanPurpose);

    if (emailResult && emailResult.success === false) {
      createdOtp.invalidatedAt = new Date();
      await createdOtp.save().catch(() => {});
      return res.status(502).json({
        success: false,
        code: "EMAIL_DELIVERY_FAILED",
        emailDelivered: false,
        message:
          "We could not deliver the verification email right now. Please check your email address or try Google Sign-In.",
      });
    }

    if (process.env.NODE_ENV !== "production") {
      console.log(`[OTP Sent] To: ${maskEmailHint(cleanEmail)} | Code: ${otp} (for ${cleanPurpose})`);
    }

    return res.json({
      success: true,
      message: `OTP sent successfully to ${cleanEmail}.`,
      remainingSeconds: 60,
      debugOtp: process.env.NODE_ENV === "development" ? otp : undefined,
      emailDelivered: Boolean(emailResult?.success),
    });
  } catch (error) {
    next(error);
  }
};

export const verifyOtp = async (req, res, next) => {
  try {
    const { email, otp, nickname, is18PlusVerified, termsAccepted, mode, purpose } = req.body;
    const cleanEmail = asScalarString(email).toLowerCase().trim();
    const cleanOtp = asScalarString(otp).trim();
    const cleanNickname = asScalarString(nickname).trim();
    if (!cleanEmail || !cleanOtp) {
      return res.status(400).json({ success: false, message: "Email and OTP are required." });
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address." });
    }

    const cleanPurpose = purpose !== undefined ? asScalarString(purpose).trim() : "";
    // Strictly forbid "forgot-password" OTPs from being used to sign in or register
    if (cleanPurpose && !VERIFY_OTP_ALLOWED_PURPOSES.has(cleanPurpose)) {
      return res.status(400).json({ success: false, message: "Invalid OTP purpose for sign-in." });
    }

    const otpCheck = await verifyOtpAttempt({
      email: cleanEmail,
      otp: cleanOtp,
      purposeFilter: cleanPurpose
        ? { purpose: cleanPurpose }
        : { purpose: { $in: ["verification", "login"] } },
    });
    if (!otpCheck.ok) {
      return res.status(otpCheck.status).json(otpCheck.body);
    }

    const clientIp = getClientIp(req);

    // Select +tokenVersion and +loginHistory so revocations never lock out legitimate sign-ins
    let user = await User.findOne({ email: cleanEmail }).select("+tokenVersion +loginHistory");
    if (!user && mode === "login") {
      return res.status(404).json({
        success: false,
        code: "ACCOUNT_NOT_FOUND",
        email: cleanEmail,
        message: "No account found with this email. Please go to Create Account to register.",
      });
    }

    if (user && (user.isBanned || user.isDeleted)) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.banReason || "Violation"}`,
      });
    }

    if (user && mode === "register") {
      return res.status(409).json({
        success: false,
        code: "ACCOUNT_ALREADY_EXISTS",
        email: cleanEmail,
        message: "An account already exists with this email. Please sign in instead.",
      });
    }

    let validatedNick = null;
    if (!user) {
      if (!hasExplicitLegalConsent(is18PlusVerified, termsAccepted)) {
        return res.status(400).json({
          success: false,
          code: "TERMS_REQUIRED",
          message: "You must confirm you are 18+ and accept the Terms & Conditions to proceed.",
        });
      }

      const nickCheck = validateNickname(cleanNickname);
      if (!nickCheck.valid) {
        return res.status(400).json({
          success: false,
          code: nickCheck.code,
          message: nickCheck.message,
        });
      }

      if (await isNicknameTaken(nickCheck.nicknameLower)) {
        return res.status(409).json({
          success: false,
          code: "NICKNAME_TAKEN",
          message: "This nickname is already taken. Please choose another.",
        });
      }
      validatedNick = nickCheck.nickname;
    }

    // Atomically claim the OTP so concurrent verifyOtp requests cannot replay it
    const claimedOtp = await claimOtpRecordAtomically(otpCheck.record._id);
    if (!claimedOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid or already used OTP.",
      });
    }

    if (!user) {
      try {
        user = await createUserWithUniqueCode({
          email: cleanEmail,
          nickname: validatedNick,
          avatar: DEFAULT_CLIENT_AVATAR,
          authProvider: "email",
          emailVerified: true,
          is18PlusVerified: true,
          termsAccepted: true,
          termsAcceptedAt: new Date(),
          signupIpAddress: clientIp,
          ipAddress: clientIp,
          loginHistory: [
            {
              ip: clientIp,
              timestamp: new Date(),
              userAgent: req.headers["user-agent"] || "Unknown Device",
            },
          ],
        });
      } catch (createErr) {
        if (isDuplicateNicknameError(createErr)) {
          return res.status(409).json({
            success: false,
            code: "NICKNAME_TAKEN",
            message: "This nickname is already taken. Please choose another.",
          });
        }
        throw createErr;
      }

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: "USER_REGISTER",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Unknown Device",
        details: { authProvider: "email_otp", userCode: user.userCode },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    } else {
      if (user.emailVerified === false) {
        user.password = undefined;
      }
      if (user.role !== "admin") {
        user.avatar = DEFAULT_CLIENT_AVATAR;
      }
      user.emailVerified = true;
      if (hasExplicitLegalConsent(is18PlusVerified, termsAccepted)) {
        user.is18PlusVerified = true;
        user.termsAccepted = true;
        if (!user.termsAcceptedAt) {
          user.termsAcceptedAt = new Date();
        }
      }
      user.lastActive = new Date();
      user.ipAddress = clientIp;
      appendLoginHistory(user, {
        ip: clientIp,
        timestamp: new Date(),
        userAgent: req.headers["user-agent"] || "Unknown Device",
      });
      await user.save();

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: "USER_LOGIN",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Unknown Device",
        details: { authProvider: "email_otp", userCode: user.userCode },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    }

    const token = generateToken({
      id: user._id,
      email: user.email,
      role: user.role,
      tokenVersion: Number(user.tokenVersion) || 0,
    });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user: serializeAuthUser(user) });
  } catch (error) {
    next(error);
  }
};

/**
 * Real Google OAuth 2.0 / Google Identity Services Sign-In
 * Verifies the signed Google ID Token (credential) or short-lived 15-minute `pendingToken`.
 * Privacy Guarantee: NEVER stores or exposes the user's Google profile picture or Google full name.
 */
export const googleAuth = async (req, res, next) => {
  try {
    const {
      credential,
      pendingToken,
      nickname,
      is18PlusVerified,
      termsAccepted,
      mode = "register",
    } = req.body;

    const cleanPendingToken = asScalarString(pendingToken).trim();
    const cleanNickname = asScalarString(nickname).trim();
    let cleanEmail = "";
    let pendingJti = null;
    const isPendingCompletion = Boolean(cleanPendingToken);

    if (isPendingCompletion) {
      const pendingCheck = verifyPendingGoogleToken(cleanPendingToken);
      if (!pendingCheck.valid) {
        return res.status(401).json({
          success: false,
          code: pendingCheck.expired ? "PENDING_TOKEN_EXPIRED" : "INVALID_PENDING_TOKEN",
          message: pendingCheck.expired
            ? "Your Google verification session expired after 15 minutes. Please continue with Google again."
            : "Invalid Google verification session. Please continue with Google again.",
        });
      }
      pendingJti = pendingCheck.payload?.jti || null;
      if (pendingJti && isPendingGoogleJtiConsumed(pendingJti)) {
        return res.status(401).json({
          success: false,
          code: "INVALID_PENDING_TOKEN",
          message: "This Google verification session has already been used. Please sign in with Google again.",
        });
      }
      cleanEmail = pendingCheck.payload.email.toLowerCase().trim();
    } else {
      const googleClientId = (process.env.GOOGLE_CLIENT_ID || "").trim();

      if (!googleClientId || googleClientId.includes("your_google_client_id")) {
        return res.status(503).json({
          success: false,
          message: "Google Sign-In is currently unavailable. Please sign in with Email OTP.",
        });
      }

      if (!credential || typeof credential !== "string") {
        return res.status(400).json({
          success: false,
          message: "Google ID credential token is required.",
        });
      }

      const oauthClient = getGoogleOAuthClient(googleClientId);
      let payload;
      try {
        const ticket = await oauthClient.verifyIdToken({
          idToken: credential,
          audience: googleClientId,
        });
        payload = ticket.getPayload();
      } catch (verifyErr) {
        console.error("[Google OAuth Verify Error]:", verifyErr.message);
        return res.status(401).json({
          success: false,
          message: "Invalid or expired Google Sign-In token. Please try again.",
        });
      }

      if (!payload?.email || payload.email_verified !== true) {
        return res.status(401).json({
          success: false,
          message: "Your Google account email is not verified.",
        });
      }

      cleanEmail = payload.email.toLowerCase().trim();
    }

    const clientIp = getClientIp(req);
    const userAgent = req.headers["user-agent"] || "Unknown Device";

    // Select +tokenVersion and +loginHistory so session revocations never lock out Google logins
    let user = await User.findOne({ email: cleanEmail }).select("+tokenVersion +loginHistory");

    if (user && (user.isBanned || user.isDeleted)) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.banReason || "Violation"}`,
      });
    }

    let isNewUser = false;

    if (!user) {
      const consentValid = hasExplicitLegalConsent(is18PlusVerified, termsAccepted);
      const nickCheck = validateNickname(cleanNickname);
      const nickTaken = nickCheck.valid ? await isNicknameTaken(nickCheck.nicknameLower) : false;

      if (!isPendingCompletion && (mode === "login" || !consentValid || !nickCheck.valid || nickTaken)) {
        const issuedPendingToken = generatePendingGoogleToken({ email: cleanEmail });
        const promptMessage =
          mode === "login"
            ? "No account found yet. Choose your nickname and accept Terms & Conditions to complete registration."
            : !nickCheck.valid
            ? nickCheck.message
            : nickTaken
            ? "That nickname is already taken. Please choose another."
            : "Please confirm you are 18 or older and accept the Terms & Conditions to finish creating your account.";

        return res.status(200).json({
          success: false,
          code: "REGISTRATION_REQUIRED",
          requiresProfileSetup: true,
          pendingToken: issuedPendingToken,
          expiresInSeconds: PENDING_GOOGLE_TOKEN_TTL_SECONDS,
          maskedEmail: maskEmailHint(cleanEmail),
          needsNickname: !nickCheck.valid || nickTaken,
          needsTerms: !consentValid,
          message: promptMessage,
        });
      }

      if (!consentValid) {
        return res.status(400).json({
          success: false,
          code: "TERMS_REQUIRED",
          message: "You must confirm you are 18+ and accept the Terms & Conditions to proceed.",
        });
      }

      if (!nickCheck.valid) {
        return res.status(400).json({
          success: false,
          code: nickCheck.code,
          message: nickCheck.message,
        });
      }

      if (nickTaken) {
        return res.status(409).json({
          success: false,
          code: "NICKNAME_TAKEN",
          message: "This nickname is already taken. Please choose another.",
        });
      }

      try {
        user = await createUserWithUniqueCode({
          email: cleanEmail,
          nickname: nickCheck.nickname,
          avatar: DEFAULT_CLIENT_AVATAR,
          authProvider: "google",
          emailVerified: true,
          is18PlusVerified: true,
          termsAccepted: true,
          termsAcceptedAt: new Date(),
          signupIpAddress: clientIp,
          ipAddress: clientIp,
          loginHistory: [
            {
              ip: clientIp,
              timestamp: new Date(),
              userAgent,
            },
          ],
        });
      } catch (createErr) {
        if (isDuplicateNicknameError(createErr)) {
          return res.status(409).json({
            success: false,
            code: "NICKNAME_TAKEN",
            message: "This nickname is already taken. Please choose another.",
          });
        }
        throw createErr;
      }

      if (pendingJti) {
        markPendingGoogleJtiConsumed(pendingJti);
      }

      isNewUser = true;

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: "USER_REGISTER",
        ipAddress: clientIp,
        userAgent,
        details: { authProvider: "google", email: cleanEmail, userCode: user.userCode },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    } else {
      // Never allow a pendingToken (registration completion token) to mint a session for an existing account
      if (isPendingCompletion) {
        return res.status(409).json({
          success: false,
          code: "ACCOUNT_ALREADY_EXISTS",
          message: "This account is already registered. Please sign in with Google directly.",
        });
      }

      if (mode === "register") {
        return res.status(409).json({
          success: false,
          code: "ACCOUNT_ALREADY_EXISTS",
          email: cleanEmail,
          message: "An account already exists with this Google email. Please sign in instead.",
        });
      }

      if (user.emailVerified === false) {
        user.password = undefined;
      }
      user.emailVerified = true;
      if (hasExplicitLegalConsent(is18PlusVerified, termsAccepted)) {
        user.is18PlusVerified = true;
        user.termsAccepted = true;
        if (!user.termsAcceptedAt) {
          user.termsAcceptedAt = new Date();
        }
      }
      user.lastActive = new Date();
      user.ipAddress = clientIp;
      // Privacy enforcement: NEVER adopt Google profile picture; enforce website logo for all clients.
      if (user.role !== "admin") {
        user.avatar = DEFAULT_CLIENT_AVATAR;
      }
      appendLoginHistory(user, {
        ip: clientIp,
        timestamp: new Date(),
        userAgent,
      });
      await user.save();

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: "USER_LOGIN",
        ipAddress: clientIp,
        userAgent,
        details: { authProvider: "google", email: cleanEmail, userCode: user.userCode },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    }

    const token = generateToken({
      id: user._id,
      email: user.email,
      role: user.role,
      tokenVersion: Number(user.tokenVersion) || 0,
    });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user: serializeAuthUser(user), isNewUser });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const cleanEmail = asScalarString(email).toLowerCase().trim();
    const cleanPassword = asScalarString(password);
    if (!cleanEmail || !cleanPassword) {
      return res.status(400).json({ success: false, message: "Email and password are required." });
    }
    if (cleanPassword.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ success: false, message: "Invalid email or password." });
    }

    const user = await User.findOne({ email: cleanEmail }).select("+password +tokenVersion +loginHistory");

    if (!user || !user.password) {
      // Constant-time dummy comparison prevents email existence timing oracle
      await bcrypt.compare(cleanPassword, DUMMY_BCRYPT_HASH);
      return res.status(400).json({ success: false, message: "Invalid email or password." });
    }

    const isMatch = await bcrypt.compare(cleanPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: "Invalid email or password." });
    }

    if (user.isBanned || user.isDeleted) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.banReason || "Violation"}`,
      });
    }

    if (user.role !== "admin") {
      user.avatar = DEFAULT_CLIENT_AVATAR;
    }
    user.lastActive = new Date();
    const clientIp = getClientIp(req);
    user.ipAddress = clientIp;
    appendLoginHistory(user, {
      ip: clientIp,
      timestamp: new Date(),
      userAgent: req.headers["user-agent"] || "Unknown Device",
    });
    await user.save();

    await AuditLog.create({
      userId: user._id.toString(),
      userRole: user.role,
      action: "USER_LOGIN",
      ipAddress: clientIp,
      userAgent: req.headers["user-agent"] || "Unknown Device",
      details: { email: user.email },
    }).catch((err) => console.error("[AuditLog Error]:", err.message));

    const token = generateToken({
      id: user._id,
      email: user.email,
      role: user.role,
      tokenVersion: Number(user.tokenVersion) || 0,
    });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user: serializeAuthUser(user) });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    // Revoke JWT server-side (increment tokenVersion) and disconnect active sockets if a valid token was presented
    const authHeader = req.headers?.authorization;
    const bearer =
      typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader.trim())
        ? authHeader.trim().slice(7).trim()
        : null;
    const rawToken = bearer || req.cookies?.rosesparke_token || null;
    const decoded = rawToken ? verifyToken(rawToken) : null;

    if (decoded?.id && mongoose.isValidObjectId(decoded.id)) {
      if (decoded.role === "host") {
        await Host.updateOne({ _id: decoded.id }, { $inc: { tokenVersion: 1 } }).catch(() => {});
      } else if (decoded.role !== "admin") {
        await User.updateOne({ _id: decoded.id }, { $inc: { tokenVersion: 1 } }).catch(() => {});
      }
      disconnectUserSockets(req, decoded.id);
    }

    res.clearCookie("rosesparke_token", getCookieOptions());
    return res.json({ success: true, message: "Logged out successfully." });
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req, res, next) => {
  try {
    const isHost = req.userRole === "host";
    if (req.user && !isHost && req.user.role !== "admin") {
      let dirty = false;
      if (req.user.avatar !== DEFAULT_CLIENT_AVATAR) {
        req.user.avatar = DEFAULT_CLIENT_AVATAR;
        dirty = true;
      }
      if (!req.user.userCode) {
        req.user.userCode = await User.generateUniqueUserCode();
        dirty = true;
      }
      if (dirty && typeof req.user.save === "function") {
        await req.user.save().catch(() => {});
      }
    }
    const safeUser = isHost
      ? typeof req.user?.toJSON === "function"
        ? req.user.toJSON()
        : req.user
      : serializeAuthUser(req.user);
    return res.json({ success: true, user: safeUser });
  } catch (error) {
    next(error);
  }
};

/**
 * Returns authoritative call history for the signed-in client (or host).
 */
export const getCallHistory = async (req, res, next) => {
  try {
    const actorId = req.user?._id ? String(req.user._id) : null;
    if (!actorId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    const isHost = req.userRole === "host";
    const filter = isHost ? { hostId: actorId } : { callerId: actorId };

    // Optional callType filter ("audio" | "video")
    const rawCallType = String(req.query?.callType || "").trim().toLowerCase();
    if (rawCallType === "video") {
      filter.callType = "video";
    } else if (rawCallType === "audio" || rawCallType === "voice") {
      filter.callType = { $in: ["audio", "voice"] };
    }

    // Optional date filtering (IST calendar boundaries for Indian users/hosts)
    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const rawDateRange = String(req.query?.dateRange || "").trim().toLowerCase();
    const rawFrom = String(req.query?.from || "").trim();
    const rawTo = String(req.query?.to || "").trim();

    let startDate = null;
    let endDate = null;

    if (rawFrom) {
      const parsedFrom = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom)
        ? new Date(`${rawFrom}T00:00:00.000+05:30`)
        : new Date(rawFrom);
      if (!Number.isNaN(parsedFrom.getTime())) {
        startDate = parsedFrom;
      }
    }
    if (rawTo) {
      const parsedTo = /^\d{4}-\d{2}-\d{2}$/.test(rawTo)
        ? new Date(`${rawTo}T23:59:59.999+05:30`)
        : new Date(rawTo);
      if (!Number.isNaN(parsedTo.getTime())) {
        endDate = parsedTo;
      }
    }

    if (!startDate && !endDate && rawDateRange && rawDateRange !== "all") {
      const nowShifted = new Date(Date.now() + IST_OFFSET_MS);
      const startOfTodayIst = new Date(
        Date.UTC(
          nowShifted.getUTCFullYear(),
          nowShifted.getUTCMonth(),
          nowShifted.getUTCDate(),
          0,
          0,
          0,
          0
        ) - IST_OFFSET_MS
      );
      if (rawDateRange === "today") {
        startDate = startOfTodayIst;
      } else if (rawDateRange === "7d") {
        startDate = new Date(startOfTodayIst.getTime() - 6 * 24 * 60 * 60 * 1000);
      } else if (rawDateRange === "30d") {
        startDate = new Date(startOfTodayIst.getTime() - 29 * 24 * 60 * 60 * 1000);
      }
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = startDate;
      if (endDate) filter.createdAt.$lte = endDate;
    }

    // Optional search by caller/host name
    const rawSearch = String(req.query?.search || "").trim().slice(0, 80);
    if (rawSearch) {
      const escapedSearch = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escapedSearch, "i");
      if (isHost) {
        const matchedUsers = await User.find({
          $or: [{ nickname: regex }, { userCode: regex }],
        })
          .select("_id")
          .limit(100)
          .lean();
        const matchedUserIds = matchedUsers.map((u) => String(u._id));
        filter.$or = [
          { callerName: regex },
          ...(matchedUserIds.length > 0 ? [{ callerId: { $in: matchedUserIds } }] : []),
        ];
      } else {
        filter.hostName = regex;
      }
    }

    // Pagination (default to page=1, limit=100 if omitted to preserve backwards compatibility)
    const hasExplicitPagination =
      req.query?.page !== undefined || req.query?.limit !== undefined;
    const rawPage = Number(req.query?.page);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const rawLimit = Number(req.query?.limit);
    const defaultLimit = hasExplicitPagination ? 20 : 100;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(100, Math.floor(rawLimit))
        : defaultLimit;
    const skip = (page - 1) * limit;

    const [txs, total, summaryAgg] = await Promise.all([
      CallTransaction.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CallTransaction.countDocuments(filter),
      isHost
        ? CallTransaction.aggregate([
            { $match: filter },
            {
              $group: {
                _id: null,
                totalEarnings: { $sum: { $ifNull: ["$hostEarningsRupees", 0] } },
                totalDurationSeconds: { $sum: { $ifNull: ["$durationSeconds", 0] } },
              },
            },
          ])
        : Promise.resolve([]),
    ]);

    const pagination = {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasMore: skip + txs.length < total,
    };

    const formatMmSs = (sec) => {
      const s = Math.max(0, Math.floor(Number(sec) || 0));
      const mins = Math.floor(s / 60);
      const rem = s % 60;
      return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
    };

    if (isHost) {
      const callerObjectIds = Array.from(
        new Set(
          txs
            .map((t) => String(t.callerId || "").trim())
            .filter((id) => mongoose.isValidObjectId(id))
        )
      );
      const callerDocs = callerObjectIds.length
        ? await User.find({ _id: { $in: callerObjectIds } })
            .select("_id nickname userCode")
            .lean()
        : [];
      const callerMap = new Map(callerDocs.map((u) => [String(u._id), u]));

      const history = txs.map((tx) => {
        const callerDoc = callerMap.get(String(tx.callerId || "").trim());
        const durationSec = Number(tx.durationSeconds) || 0;
        const formattedTime = tx.createdAt
          ? new Date(tx.createdAt).toLocaleString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              timeZone: "Asia/Kolkata",
            })
          : "";
        return {
          id: String(tx._id),
          _id: String(tx._id),
          callId: tx.callId || String(tx._id),
          callerId: String(tx.callerId || ""),
          callerName: callerDoc?.nickname || tx.callerName || "Client",
          callerCode: callerDoc?.userCode || null,
          name: callerDoc?.nickname || tx.callerName || "Client",
          avatar: DEFAULT_CLIENT_AVATAR,
          callType: tx.callType === "video" ? "video" : "audio",
          type: tx.callType === "video" ? "video" : "audio",
          status: tx.status || "completed",
          time: formattedTime,
          duration: formatMmSs(durationSec),
          durationSeconds: durationSec,
          billedSeconds: Number(tx.billedSeconds) || durationSec,
          billedMinutes: Number(tx.billedMinutes) || 0,
          hostEarnings: Number(tx.hostEarningsRupees) || 0,
          earnings: Number(tx.hostEarningsRupees) || 0,
          createdAt: tx.createdAt,
          timestamp: tx.createdAt,
        };
      });

      const summary = {
        totalCalls: total,
        totalEarnings: Number((Number(summaryAgg?.[0]?.totalEarnings) || 0).toFixed(2)),
        totalDurationSeconds: Math.max(
          0,
          Math.floor(Number(summaryAgg?.[0]?.totalDurationSeconds) || 0)
        ),
      };

      return res.json({ success: true, history, data: history, pagination, summary });
    }

    const hostObjectIds = Array.from(
      new Set(
        txs
          .map((t) => String(t.hostId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );

    const hostDocs = hostObjectIds.length
      ? await Host.find({ _id: { $in: hostObjectIds }, isDeleted: { $ne: true } })
          .select("_id name age avatar image languages isOnline online isBusy servicePreference serviceType")
          .lean()
      : [];
    const hostMap = new Map(hostDocs.map((h) => [String(h._id), h]));

    const history = txs.map((tx) => {
      const hostDoc = hostMap.get(String(tx.hostId || "").trim());
      const resolvedHostId = String(hostDoc?._id || tx.hostId || "");
      const resolvedName = hostDoc?.name || tx.hostName || "Host";
      const resolvedAvatar = hostDoc?.avatar || hostDoc?.image || "/rosesparke.logoMain.png";
      const durationSec = Number(tx.durationSeconds) || 0;
      const billedSec = Number(tx.billedSeconds) || durationSec;
      const isVideoCall = tx.callType === "video";
      const formattedDate = tx.createdAt
        ? new Date(tx.createdAt).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            timeZone: "Asia/Kolkata",
          })
        : "";
      const formattedTime = tx.createdAt
        ? new Date(tx.createdAt).toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Kolkata",
          })
        : "";
      return {
        id: resolvedHostId || String(tx._id),
        userId: resolvedHostId,
        callId: tx.callId || String(tx._id),
        _id: String(tx._id),
        hostId: resolvedHostId,
        name: resolvedName,
        hostName: resolvedName,
        age: hostDoc?.age ?? null,
        languages: Array.isArray(hostDoc?.languages) ? hostDoc.languages : [],
        avatar: resolvedAvatar,
        image: hostDoc?.image || resolvedAvatar,
        isOnline: Boolean(hostDoc?.isOnline ?? hostDoc?.online),
        online: Boolean(hostDoc?.isOnline ?? hostDoc?.online),
        isBusy: Boolean(hostDoc?.isBusy),
        servicePreference: hostDoc?.servicePreference || "Both",
        serviceType: hostDoc?.serviceType || "both",
        callType: isVideoCall ? "video" : "audio",
        lastCallType: isVideoCall ? "video" : "audio",
        ratePerMin: isVideoCall ? VIDEO_COINS_PER_MINUTE : AUDIO_COINS_PER_MINUTE,
        coinsPerMinute: isVideoCall ? VIDEO_COINS_PER_MINUTE : AUDIO_COINS_PER_MINUTE,
        date: formattedDate,
        time: formattedTime,
        duration: formatMmSs(durationSec),
        durationSeconds: durationSec,
        billedSeconds: billedSec,
        billedMinutes: Number(tx.billedMinutes) || 0,
        coinsSpent: Number(tx.coinsDeducted) || 0,
        coinsDeducted: Number(tx.coinsDeducted) || 0,
        customerAmount: Number(tx.totalBilledRupees) || 0,
        totalRupees: Number(tx.totalBilledRupees) || 0,
        createdAt: tx.createdAt,
        timestamp: tx.createdAt,
      };
    });

    return res.json({ success: true, history, data: history, pagination });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const { nickname, avatar, phone } = req.body;
    const isHost = req.userRole === "host";

    if (phone !== undefined && !isHost) {
      const normalizedPhone = normalizeIndianMobileNumber(asScalarString(phone));
      if (!normalizedPhone) {
        return res.status(400).json({
          success: false,
          code: "INVALID_PHONE",
          message: "Please enter a valid 10-digit Indian mobile number (starting with 6–9).",
        });
      }
      req.user.phone = normalizedPhone;
    }

    if (nickname !== undefined) {
      if (isHost) {
        const cleanNick = asScalarString(nickname).trim().slice(0, 50);
        if (cleanNick) {
          req.user.name = cleanNick;
        }
      } else {
        const nickCheck = validateNickname(asScalarString(nickname));
        if (!nickCheck.valid) {
          return res.status(400).json({
            success: false,
            code: nickCheck.code,
            message: nickCheck.message,
          });
        }
        if (await isNicknameTaken(nickCheck.nicknameLower, req.user._id)) {
          return res.status(409).json({
            success: false,
            code: "NICKNAME_TAKEN",
            message: "This nickname is already taken. Please choose another.",
          });
        }
        req.user.nickname = nickCheck.nickname;
        req.user.nicknameLower = nickCheck.nicknameLower;
      }
    }

    if (avatar !== undefined && String(avatar).trim()) {
      const cleanAvatar = String(avatar).trim();
      if (!isSafeImageUrl(cleanAvatar)) {
        return res.status(400).json({
          success: false,
          message: "Invalid or unsupported avatar image URL.",
        });
      }
      if (isHost) {
        req.user.avatar = cleanAvatar;
        req.user.image = cleanAvatar;
      } else if (cleanAvatar !== DEFAULT_CLIENT_AVATAR) {
        return res.status(400).json({
          success: false,
          code: "CLIENT_AVATAR_LOCKED",
          message:
            "Client display pictures are set to the RoseSparke logo for all users to protect your privacy.",
        });
      }
    }

    if (!isHost && req.user.role !== "admin") {
      req.user.avatar = DEFAULT_CLIENT_AVATAR;
    }

    try {
      await req.user.save();
    } catch (saveErr) {
      if (isDuplicateNicknameError(saveErr)) {
        return res.status(409).json({
          success: false,
          code: "NICKNAME_TAKEN",
          message: "This nickname is already taken. Please choose another.",
        });
      }
      throw saveErr;
    }

    const safeUser = isHost
      ? typeof req.user?.toJSON === "function"
        ? req.user.toJSON()
        : req.user
      : serializeAuthUser(req.user);
    return res.json({ success: true, user: safeUser });
  } catch (error) {
    next(error);
  }
};

export const checkNickname = async (req, res, next) => {
  try {
    const rawNick = asScalarString(req.body?.nickname);
    const nickCheck = validateNickname(rawNick);
    if (!nickCheck.valid) {
      return res.status(200).json({
        success: true,
        available: false,
        code: nickCheck.code,
        message: nickCheck.message,
      });
    }
    const taken = await isNicknameTaken(nickCheck.nicknameLower);
    return res.json({
      success: true,
      available: !taken,
      ...(taken
        ? { code: "NICKNAME_TAKEN", message: "This nickname is already taken." }
        : { message: "Nickname is available." }),
    });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (req, res, next) => {
  try {
    const cleanEmail = asScalarString(req.body?.email).toLowerCase().trim();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address.",
      });
    }

    // Prevent emailing arbitrary non-existent/banned inboxes while avoiding email enumeration
    const existingUser = await User.findOne({ email: cleanEmail })
      .select("_id isBanned isDeleted")
      .lean();
    if (!existingUser || existingUser.isBanned || existingUser.isDeleted) {
      return res.json({
        success: true,
        message: "If an active account exists for this email, a password reset code has been sent.",
        remainingSeconds: 60,
      });
    }

    req.body.purpose = "forgot-password";
    return sendOtp(req, res, next);
  } catch (error) {
    next(error);
  }
};

export const resetPassword = async (req, res, next) => {
  try {
    const { email, otp, newPassword } = req.body;
    const cleanEmail = asScalarString(email).toLowerCase().trim();
    const cleanOtp = asScalarString(otp).trim();
    const cleanPassword = asScalarString(newPassword);

    if (!cleanEmail || !cleanOtp || !cleanPassword) {
      return res.status(400).json({
        success: false,
        message: "Email, OTP, and new password are required.",
      });
    }
    if (cleanPassword.length < 6 || cleanPassword.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `New password must be between 6 and ${MAX_PASSWORD_LENGTH} characters.`,
      });
    }

    const otpCheck = await verifyOtpAttempt({
      email: cleanEmail,
      otp: cleanOtp,
      purposeFilter: { purpose: "forgot-password" },
    });
    if (!otpCheck.ok) {
      return res.status(otpCheck.status).json(otpCheck.body);
    }

    const user = await User.findOne({ email: cleanEmail }).select("+tokenVersion");
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (user.isBanned || user.isDeleted) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.banReason || "Violation"}`,
      });
    }

    const claimedOtp = await claimOtpRecordAtomically(otpCheck.record._id);
    if (!claimedOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid or already used OTP.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(cleanPassword, salt);
    user.emailVerified = true;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    disconnectUserSockets(req, user._id);

    await AuditLog.create({
      userId: user._id.toString(),
      userRole: user.role,
      action: "PASSWORD_RESET",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] || "Unknown Device",
      details: { userCode: user.userCode, email: user.email },
    }).catch((err) => console.error("[AuditLog Error] resetPassword:", err.message));

    return res.json({ success: true, message: "Password reset successful." });
  } catch (error) {
    next(error);
  }
};

export const blockUser = async (req, res, next) => {
  try {
    const { userId, reason } = req.body;
    const cleanTargetId = asScalarString(userId).trim();
    if (!cleanTargetId) {
      return res.status(400).json({ success: false, message: "userId is required." });
    }

    const clientIp = getClientIp(req);
    const isAdminActor = req.userRole === "admin";
    const actorHost = req.hostUser || null;
    if (!isAdminActor && !actorHost?._id) {
      return res.status(401).json({ success: false, message: "Host or Admin authentication required." });
    }

    const actorId = isAdminActor
      ? String(req.admin?._id || "admin_moderator")
      : String(actorHost._id);

    const user = mongoose.isValidObjectId(cleanTargetId)
      ? await User.findById(cleanTargetId).select("+tokenVersion")
      : null;

    if (user && user.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Administrator accounts cannot be blocked through this endpoint.",
      });
    }

    if (!isAdminActor) {
      const hostIdentifiers = Array.from(
        new Set(
          [
            String(actorHost._id),
            actorHost.phone ? String(actorHost.phone) : null,
            actorHost.name ? String(actorHost.name) : null,
          ].filter(Boolean)
        )
      );
      const [hasCallTx, isInActiveCall] = await Promise.all([
        CallTransaction.exists({
          callerId: cleanTargetId,
          hostId: { $in: hostIdentifiers },
        }),
        Host.exists({
          _id: actorHost._id,
          currentCallWith: cleanTargetId,
        }),
      ]);
      if (!hasCallTx && !isInActiveCall) {
        return res.status(403).json({
          success: false,
          message: "Hosts can only block callers they have interacted with on a call.",
        });
      }

      await Host.findByIdAndUpdate(actorHost._id, {
        $addToSet: { blockedUserIds: cleanTargetId },
      });
    }

    const cleanReason = asScalarString(reason || "Caller blocked during call")
      .trim()
      .slice(0, 500) || "Caller blocked during call";

    // Record the block report with verified source tag
    await Report.create({
      reporterId: actorId,
      reporterRole: isAdminActor ? "admin" : "host",
      source: isAdminActor ? "admin" : "host_block",
      reportedUserId: cleanTargetId,
      reason: cleanReason,
      reasonTag: isAdminActor ? "Admin Block" : "Host Block",
      ipAddress: clientIp,
      status: "resolved",
      actionTaken: isAdminActor ? "Blocked by Admin" : "Blocked by Host",
      resolvedAt: new Date(),
    });

    let autoBanned = false;
    if (user) {
      const distinctReporters = await Report.distinct("reporterId", {
        reportedUserId: cleanTargetId,
        source: { $in: ["in_call_report", "host_block", "admin"] },
        status: { $ne: "dismissed" },
      });
      user.strikeCount = Math.max(user.strikeCount || 0, distinctReporters.length);

      if (isAdminActor || (user.strikeCount >= 3 && !user.isBanned)) {
        user.isBanned = true;
        user.banReason = isAdminActor
          ? cleanReason
          : "Auto-suspended: 3 independent reports/blocks filed against user";
        user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
        autoBanned = true;
      }
      await user.save();

      if (autoBanned) {
        disconnectUserSockets(req, user._id);
      }

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: isAdminActor
          ? "ADMIN_BLOCK_USER"
          : autoBanned
          ? "STRIKE_AUTO_BAN"
          : "HOST_BLOCK_USER",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Host System",
        details: {
          targetUserId: user._id.toString(),
          reason: cleanReason,
          strikeCount: user.strikeCount,
          autoBanned,
          reportedBy: actorId,
        },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    }

    return res.json({
      success: true,
      blockedByHost: !isAdminActor,
      strikeCount: user ? user.strikeCount : 1,
      autoBanned,
      message: autoBanned
        ? "Caller has been blocked and suspended under platform safety moderation."
        : "Caller has been blocked from calling you and logged in compliance records.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Report Incident (Caller or Host in-call report)
 * Implements Rule 3(2) 3-Strike Automated Moderation (only verified call-interaction reports count toward auto-ban).
 */
export const reportIncident = async (req, res, next) => {
  try {
    const { reportedUserId, reason, callId, notes } = req.body;
    const clientIp = getClientIp(req);
    const cleanReportedId = asScalarString(reportedUserId).trim();
    const cleanReason = asScalarString(reason).trim().slice(0, 300);
    const cleanNotes = asScalarString(notes).trim().slice(0, 1000);
    const cleanCallId = asScalarString(callId).trim().slice(0, 128) || null;

    if (!cleanReportedId || !cleanReason) {
      return res.status(400).json({ success: false, message: "reportedUserId and reason are required." });
    }

    const derivedReporterId = req.user?._id ? String(req.user._id) : null;
    if (!derivedReporterId) {
      return res.status(401).json({ success: false, message: "Authentication required to file a report." });
    }
    if (derivedReporterId === cleanReportedId) {
      return res.status(400).json({ success: false, message: "You cannot report your own account." });
    }

    const derivedReporterRole =
      req.userRole === "host"
        ? "host"
        : req.userRole === "admin"
        ? "admin"
        : "client";

    const targetUser = mongoose.isValidObjectId(cleanReportedId)
      ? await User.findById(cleanReportedId).select("+tokenVersion")
      : null;
    if (targetUser && targetUser.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "This account cannot be reported via automated moderation.",
      });
    }

    // Verify genuine call interaction between reporter and reported party before granting automated strike weight
    let hasVerifiedInteraction = derivedReporterRole === "admin";
    if (!hasVerifiedInteraction) {
      const peerQueries =
        derivedReporterRole === "host"
          ? [
              CallTransaction.exists({
                hostId: derivedReporterId,
                callerId: cleanReportedId,
                ...(cleanCallId ? { callId: cleanCallId } : {}),
              }),
              Host.exists({ _id: derivedReporterId, currentCallWith: cleanReportedId }),
            ]
          : [
              CallTransaction.exists({
                callerId: derivedReporterId,
                hostId: cleanReportedId,
                ...(cleanCallId ? { callId: cleanCallId } : {}),
              }),
              mongoose.isValidObjectId(cleanReportedId)
                ? Host.exists({ _id: cleanReportedId, currentCallWith: derivedReporterId })
                : Promise.resolve(null),
            ];
      const [hasTx, hasActive] = await Promise.all(peerQueries);
      hasVerifiedInteraction = Boolean(hasTx || hasActive);
    }

    const reportSource = hasVerifiedInteraction ? "in_call_report" : "grievance";

    const report = await Report.create({
      reporterId: derivedReporterId,
      reporterRole: derivedReporterRole,
      source: reportSource,
      reportedUserId: cleanReportedId,
      reason: cleanNotes ? `${cleanReason} - ${cleanNotes}` : cleanReason,
      reasonTag: cleanReason,
      notes: cleanNotes,
      callId: cleanCallId,
      ipAddress: clientIp,
      status: "pending",
    });

    let autoBanned = false;

    if (targetUser) {
      if (hasVerifiedInteraction) {
        const distinctReporters = await Report.distinct("reporterId", {
          reportedUserId: cleanReportedId,
          source: { $in: ["in_call_report", "host_block", "admin"] },
          status: { $ne: "dismissed" },
        });
        targetUser.strikeCount = Math.max(targetUser.strikeCount || 0, distinctReporters.length);

        // Rule 3(2) IT Rules: 3 distinct verified strikes = Auto suspension
        if (targetUser.strikeCount >= 3 && !targetUser.isBanned) {
          targetUser.isBanned = true;
          targetUser.banReason =
            "Auto-suspended: 3 independent reports filed against user (IT Rules 2021 3-Strike Policy)";
          targetUser.tokenVersion = (Number(targetUser.tokenVersion) || 0) + 1;
          autoBanned = true;
        }
        await targetUser.save();

        if (autoBanned) {
          disconnectUserSockets(req, targetUser._id);
        }
      }

      await AuditLog.create({
        userId: targetUser._id.toString(),
        userRole: targetUser.role,
        action: autoBanned ? "STRIKE_AUTO_BAN" : "USER_REPORTED",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Unknown Device",
        details: {
          targetUserId: targetUser._id.toString(),
          reportId: report._id,
          reason: cleanReason,
          reporterId: derivedReporterId,
          verifiedInteraction: hasVerifiedInteraction,
          strikeCount: targetUser.strikeCount,
          autoBanned,
        },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    } else if (mongoose.isValidObjectId(cleanReportedId)) {
      const targetHost = await Host.findById(cleanReportedId).select("_id name").lean();
      if (targetHost) {
        await AuditLog.create({
          userId: String(targetHost._id),
          userRole: "host",
          action: "HOST_REPORTED",
          ipAddress: clientIp,
          userAgent: req.headers["user-agent"] || "Unknown Device",
          details: {
            reportId: report._id,
            reason: cleanReason,
            reporterId: derivedReporterId,
            verifiedInteraction: hasVerifiedInteraction,
          },
        }).catch((err) => console.error("[AuditLog Error]:", err.message));
      }
    }

    return res.json({
      success: true,
      reportId: report._id,
      report,
      message: autoBanned
        ? "Report filed. User reached 3 strikes and has been automatically suspended."
        : "Report filed successfully and queued for safety review.",
      strikeCount: targetUser ? targetUser.strikeCount : 0,
      autoBanned,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Official Grievance Redressal Submission (Rule 3(2) IT Rules 2021)
 * Tagged source="grievance" so unauthenticated submissions NEVER trigger automated 3-strike bans.
 */
export const submitGrievance = async (req, res, next) => {
  try {
    const {
      complainantName,
      complainantEmail,
      phone,
      incidentType,
      reportedUserId,
      description,
      declaration,
    } = req.body;
    const cleanEmail = asScalarString(complainantEmail).toLowerCase().trim();
    const cleanDescription = asScalarString(description).trim().slice(0, 2000);
    const cleanComplainantName = asScalarString(complainantName).trim().slice(0, 120);
    const cleanPhone = asScalarString(phone).trim().slice(0, 30) || null;
    const cleanIncidentType =
      asScalarString(incidentType).trim().slice(0, 100) || "General Grievance";
    const cleanReportedUserId =
      asScalarString(reportedUserId).trim().slice(0, 120) || "unspecified";

    if (declaration === false) {
      return res.status(400).json({
        success: false,
        message: "You must accept the truthfulness declaration to submit a grievance.",
      });
    }

    if (!EMAIL_REGEX.test(cleanEmail) || !cleanDescription) {
      return res.status(400).json({
        success: false,
        message: "Valid email address and grievance description are required.",
      });
    }

    const ticketNumber = `GRV-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 1000)}`;
    const clientIp = getClientIp(req);

    const report = await Report.create({
      reporterId: cleanEmail,
      reporterRole: "client",
      source: "grievance",
      reportedUserId: cleanReportedUserId,
      reason: `[${ticketNumber}] [${cleanIncidentType}] ${cleanDescription}`,
      reasonTag: cleanIncidentType,
      notes: cleanDescription,
      ticketNumber,
      complainantName: cleanComplainantName || null,
      complainantEmail: cleanEmail,
      complainantPhone: cleanPhone,
      incidentType: cleanIncidentType,
      ipAddress: clientIp,
      status: "pending",
    });

    await AuditLog.create({
      userId: cleanReportedUserId !== "unspecified" ? cleanReportedUserId : "grievance_desk",
      userRole: "client",
      action: "GRIEVANCE_FILED",
      ipAddress: clientIp,
      userAgent: req.headers["user-agent"] || "Web Browser",
      details: {
        ticketNumber,
        complainantName: cleanComplainantName || null,
        complainantEmail: cleanEmail,
        phone: cleanPhone,
        incidentType: cleanIncidentType,
        reportedUserId: cleanReportedUserId,
        declaration: Boolean(declaration),
        description: cleanDescription,
        reportId: report._id,
      },
    }).catch((err) => console.error("[AuditLog Error]:", err.message));

    // Dispatch automatic acknowledgment email immediately (Rule 3(2) 24-hour SLA) without failing registration
    let acknowledgmentEmailSent = false;
    try {
      const ackRes = await sendGrievanceAckEmail({
        to: cleanEmail,
        ticketNumber,
        complainantName: cleanComplainantName,
        incidentType: cleanIncidentType,
        reportedUserId: cleanReportedUserId,
        submittedAt: report.createdAt || new Date(),
      });
      acknowledgmentEmailSent = Boolean(ackRes?.success);
      if (acknowledgmentEmailSent) {
        await Report.updateOne(
          { _id: report._id },
          { $set: { acknowledgedAt: new Date() } }
        ).catch(() => {});
      }
    } catch (ackErr) {
      console.error("[Grievance Ack Email Error]:", ackErr?.message || ackErr);
    }

    return res.status(201).json({
      success: true,
      ticketNumber,
      acknowledgmentEmailSent,
      message:
        "Your grievance has been officially registered with RoseSparke Grievance Redressal Desk. As per Rule 3(2) of Information Technology (Intermediary Guidelines) Rules, 2021, receipt is acknowledged within 24 hours, and final resolution will be completed within 15 days.",
      acknowledgmentSlaHours: 24,
      resolutionSlaDays: 15,
      grievanceOfficerEmail: "grievance@rosesparke.com",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Client-side Block Host: persists blockedHostId on User so the host is hidden from Discover.
 */
export const blockHost = async (req, res, next) => {
  try {
    const cleanHostId = asScalarString(req.body?.hostId).trim();
    if (!cleanHostId || !mongoose.isValidObjectId(cleanHostId)) {
      return res.status(400).json({
        success: false,
        message: "A valid hostId is required.",
      });
    }

    const hostExists = await Host.exists({ _id: cleanHostId, isDeleted: { $ne: true } });
    if (!hostExists) {
      return res.status(404).json({
        success: false,
        message: "Host not found.",
      });
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { blockedHostIds: cleanHostId } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: "User account not found." });
    }

    await AuditLog.create({
      userId: String(req.user._id),
      userRole: "client",
      action: "CLIENT_BLOCK_HOST",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] || "Web Browser",
      details: { hostId: cleanHostId },
    }).catch((err) => console.error("[AuditLog Error] blockHost:", err.message));

    return res.json({
      success: true,
      blockedHostIds: Array.isArray(updated.blockedHostIds) ? updated.blockedHostIds : [],
      message: "Host blocked and hidden from Discover.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Client-side Unblock Host: removes hostId from User.blockedHostIds.
 */
export const unblockHost = async (req, res, next) => {
  try {
    const cleanHostId = asScalarString(req.params?.hostId || req.body?.hostId).trim();
    if (!cleanHostId) {
      return res.status(400).json({
        success: false,
        message: "hostId is required.",
      });
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $pull: { blockedHostIds: cleanHostId } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: "User account not found." });
    }

    return res.json({
      success: true,
      blockedHostIds: Array.isArray(updated.blockedHostIds) ? updated.blockedHostIds : [],
      message: "Host unblocked.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Client Post-Call Host Rating: records 1-5 star feedback in AuditLog.
 */
export const rateHost = async (req, res, next) => {
  try {
    const cleanHostId = asScalarString(req.body?.hostId).trim();
    const cleanCallId = asScalarString(req.body?.callId).trim().slice(0, 128) || null;
    const rating = Math.round(Number(req.body?.rating));
    const feedback = asScalarString(req.body?.feedback).trim().slice(0, 500);

    if (!cleanHostId || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: "Valid hostId and rating (1–5) are required.",
      });
    }

    await AuditLog.create({
      userId: String(req.user._id),
      userRole: "client",
      action: "CALL_HOST_RATED",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] || "Web Browser",
      details: {
        hostId: cleanHostId,
        callId: cleanCallId,
        rating,
        feedback: feedback || null,
      },
    }).catch((err) => console.error("[AuditLog Error] rateHost:", err.message));

    return res.json({
      success: true,
      rating,
      message: "Thank you for rating your call experience!",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Self-Service Client Account Deletion (DPDPA 2023 & App Store Compliance).
 * Anonymizes active profile identifiers, revokes all JWT/Socket sessions, and preserves
 * statutory 180-day audit/transaction records under IT Rules 2021 Rule 3(1)(h).
 */
export const deleteAccount = async (req, res, next) => {
  try {
    if (!req.user?._id || req.user.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Only client accounts can be deleted via self-service.",
      });
    }

    const confirmText = asScalarString(req.body?.confirmText).trim().toUpperCase();
    const confirmed = req.body?.confirm === true || confirmText === "DELETE";
    if (!confirmed) {
      return res.status(400).json({
        success: false,
        code: "CONFIRMATION_REQUIRED",
        message: "Please confirm account deletion by entering DELETE.",
      });
    }

    const user = await User.findById(req.user._id).select("+tokenVersion");
    if (!user || user.isDeleted) {
      res.clearCookie("rosesparke_token", getCookieOptions());
      return res.json({
        success: true,
        message: "Your account has already been deleted.",
      });
    }

    const now = new Date();
    const idSuffix = String(user._id).slice(-8);
    const previousEmail = user.email;
    const previousUserCode = user.userCode;
    const remainingCoins = Number(user.coinBalance) || 0;

    user.isDeleted = true;
    user.deletedAt = now;
    user.deletedBy = "self";
    user.email = `deleted_${String(user._id)}@deleted.rosesparke.local`;
    user.nickname = `Deleted_${idSuffix}`;
    user.nicknameLower = `deleted_${idSuffix}`.toLowerCase();
    user.phone = null;
    user.blockedHostIds = [];
    user.password = null;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    disconnectUserSockets(req, user._id);

    await AuditLog.create({
      userId: String(user._id),
      userRole: "client",
      action: "USER_SELF_DELETED_ACCOUNT",
      ipAddress: getClientIp(req),
      userAgent: req.headers["user-agent"] || "Web Browser",
      details: {
        userCode: previousUserCode || null,
        maskedPreviousEmail: maskEmailHint(previousEmail),
        forfeitedCoinBalance: remainingCoins,
        deletedAt: now.toISOString(),
      },
    }).catch((err) => console.error("[AuditLog Error] deleteAccount:", err.message));

    res.clearCookie("rosesparke_token", getCookieOptions());

    return res.json({
      success: true,
      message:
        "Your RoseSparke account has been permanently deleted and your profile identifiers erased.",
    });
  } catch (error) {
    next(error);
  }
};
