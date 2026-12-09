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
  PENDING_GOOGLE_TOKEN_TTL_SECONDS,
} from "../utils/tokenGenerator.js";
import { sendOtpEmail } from "../services/emailService.js";
import {
  DEFAULT_CLIENT_AVATAR,
  escapeRegex,
  isSafeImageUrl,
  validateNickname,
} from "../utils/validationHelper.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_OTP_PURPOSES = new Set(["verification", "login", "forgot-password"]);
const MAX_OTP_FAILED_ATTEMPTS = 5;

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
  }).sort({ createdAt: -1 });

  if (!record || (record.expiresAt && new Date() > record.expiresAt)) {
    return {
      ok: false,
      status: 400,
      body: { success: false, message: "Invalid or expired OTP." },
    };
  }

  if ((record.failedAttempts || 0) >= MAX_OTP_FAILED_ATTEMPTS) {
    if (!record.isVerified) {
      record.isVerified = true;
      await record.save();
    }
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

  if (record.otp !== otp) {
    const updated = await OtpVerification.findByIdAndUpdate(
      record._id,
      { $inc: { failedAttempts: 1 } },
      { new: true }
    );
    const attempts =
      updated?.failedAttempts ?? (record.failedAttempts || 0) + 1;

    if (attempts >= MAX_OTP_FAILED_ATTEMPTS) {
      await OtpVerification.findByIdAndUpdate(record._id, {
        $set: { isVerified: true },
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

const getCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});

const getClientIp = (req) => {
  return (
    req.ip ||
    req.socket?.remoteAddress ||
    "127.0.0.1"
  );
};

const setAuthCookie = (res, token) => {
  res.cookie("rosesparke_token", token, {
    ...getCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
};

export const getAuthStatus = (req, res) => {
  return res.json({
    success: true,
    service: "RoseSparke Authentication Gateway",
    status: "active",
    endpoints: {
      login: "POST /auth/login",
      register: "POST /auth/register",
      quickConnect: "POST /auth/browser-quick-connect",
      otp: "POST /auth/send-otp",
      verifyOtp: "POST /auth/verify-otp",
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
    if (cleanPassword.length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters." });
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
    const record = otpCheck.record;
    record.isVerified = true;
    await record.save();

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(cleanPassword, salt);
    const clientIp = getClientIp(req);

    const user = await createUserWithUniqueCode({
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

    // Record compliance audit log for registration (180-day retention)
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
      user: {
        id: user._id,
        userCode: user.userCode,
        email: user.email,
        nickname: user.nickname,
        avatar: DEFAULT_CLIENT_AVATAR,
        role: user.role,
        coinBalance: user.coinBalance,
        is18PlusVerified: user.is18PlusVerified,
        termsAccepted: user.termsAccepted,
        termsAcceptedAt: user.termsAcceptedAt,
        signupIpAddress: user.signupIpAddress,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const browserQuickConnect = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === "production") {
      return res.status(403).json({
        success: false,
        code: "QUICK_CONNECT_DISABLED",
        message:
          "Quick connect is disabled in production. Please sign in with Email OTP, Password, or Google.",
      });
    }

    const { email, nickname, is18PlusVerified, termsAccepted } = req.body;

    const rawEmail = asScalarString(email).toLowerCase().trim();
    const cleanEmail = rawEmail || `guest_${Date.now()}@rosesparke.internal`;
    const cleanNickname = asScalarString(nickname).trim();
    const clientIp = getClientIp(req);

    let user = await User.findOne({ email: cleanEmail });
    if (user && (user.isBanned || user.isDeleted)) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.banReason || "Violation"}`,
      });
    }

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

      user = await createUserWithUniqueCode({
        email: cleanEmail,
        nickname: nickCheck.nickname,
        avatar: DEFAULT_CLIENT_AVATAR,
        authProvider: "browser-quick-connect",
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

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: "USER_REGISTER",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Unknown Device",
        details: { authProvider: "browser-quick-connect", userCode: user.userCode },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    } else {
      if (user.role !== "admin") {
        user.avatar = DEFAULT_CLIENT_AVATAR;
      }
      user.is18PlusVerified = true;
      user.termsAccepted = true;
      user.lastActive = new Date();
      user.ipAddress = clientIp;
      user.loginHistory.push({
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
        details: { authProvider: "browser-quick-connect", userCode: user.userCode },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    }

    const token = generateToken({ id: user._id, email: user.email, role: user.role });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user });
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
          message: `Account is suspended: ${existingUser.banReason || "Violation"}`,
        });
      }
    }

    if (mode === "register" && cleanPurpose === "verification") {
      const existingUser = await User.findOne({ email: cleanEmail });
      if (existingUser) {
        if (existingUser.isBanned || existingUser.isDeleted) {
          return res.status(403).json({
            success: false,
            message: `Account is suspended: ${existingUser.banReason || "Violation"}`,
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
      { email: cleanEmail, purpose: cleanPurpose, isVerified: false },
      { $set: { isVerified: true } }
    );

    const createdOtp = await OtpVerification.create({
      email: cleanEmail,
      otp,
      purpose: cleanPurpose,
      expiresAt,
      failedAttempts: 0,
    });

    // Dispatch branded verification email via Gmail SMTP (or fallback to console)
    const emailResult = await sendOtpEmail(cleanEmail, otp, cleanPurpose);

    if (emailResult && emailResult.success === false) {
      createdOtp.isVerified = true;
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
      console.log(`[OTP Sent] To: ${cleanEmail} | Code: ${otp} (for ${cleanPurpose})`);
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

    const cleanPurpose = purpose !== undefined ? asScalarString(purpose).trim() : "";
    if (cleanPurpose && !ALLOWED_OTP_PURPOSES.has(cleanPurpose)) {
      return res.status(400).json({ success: false, message: "Invalid OTP purpose." });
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
    const record = otpCheck.record;

    const clientIp = getClientIp(req);

    let user = await User.findOne({ email: cleanEmail });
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

    record.isVerified = true;
    await record.save();

    if (!user) {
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
      user.is18PlusVerified = true;
      user.termsAccepted = true;
      user.lastActive = new Date();
      user.ipAddress = clientIp;
      user.loginHistory.push({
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
      tokenVersion: user.tokenVersion || 0,
    });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user });
  } catch (error) {
    next(error);
  }
};

export const resendOtp = async (req, res, next) => {
  return sendOtp(req, res, next);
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
      cleanEmail = pendingCheck.payload.email.toLowerCase().trim();
    } else {
      const googleClientId = (process.env.GOOGLE_CLIENT_ID || "").trim();

      if (!googleClientId || googleClientId.includes("your_google_client_id")) {
        return res.status(503).json({
          success: false,
          message: "Google Sign-In is not configured on the server yet. Set GOOGLE_CLIENT_ID in backend/.env.",
        });
      }

      if (!credential || typeof credential !== "string") {
        return res.status(400).json({
          success: false,
          message: "Google ID credential token is required.",
        });
      }

      const oauthClient = new OAuth2Client(googleClientId);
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

      if (!payload?.email || payload.email_verified === false) {
        return res.status(401).json({
          success: false,
          message: "Your Google account email is not verified.",
        });
      }

      cleanEmail = payload.email.toLowerCase().trim();
    }

    const clientIp = getClientIp(req);
    const userAgent = req.headers["user-agent"] || "Unknown Device";

    let user = await User.findOne({ email: cleanEmail });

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

      // On first Google popup (no pendingToken yet), if user came from Sign In tab or hasn't
      // provided a valid unique nickname + accepted Terms yet, return a 15-min pendingToken
      // so they can complete profile setup in-place without a second Google popup!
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
      if (mode === "register" && !isPendingCompletion) {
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
      user.is18PlusVerified = true;
      user.termsAccepted = true;
      user.lastActive = new Date();
      user.ipAddress = clientIp;
      // Privacy enforcement: NEVER adopt Google profile picture; enforce website logo for all clients.
      if (user.role !== "admin") {
        user.avatar = DEFAULT_CLIENT_AVATAR;
      }
      user.loginHistory.push({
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
      tokenVersion: user.tokenVersion || 0,
    });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user, isNewUser });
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

    const user = await User.findOne({ email: cleanEmail }).select("+password +tokenVersion");

    if (!user || !user.password) {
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
    user.loginHistory.push({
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
      tokenVersion: user.tokenVersion || 0,
    });
    setAuthCookie(res, token);
    return res.json({ success: true, token, user });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    res.clearCookie("rosesparke_token", getCookieOptions());
    return res.json({ success: true, message: "Logged out successfully." });
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req, res, next) => {
  try {
    if (req.user && req.userRole !== "host" && req.user.role !== "admin") {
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
    return res.json({ success: true, user: req.user });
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

    const filter = req.userRole === "host" ? { hostId: actorId } : { callerId: actorId };
    const txs = await CallTransaction.find(filter)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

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

    const formatMmSs = (sec) => {
      const s = Math.max(0, Math.floor(Number(sec) || 0));
      const mins = Math.floor(s / 60);
      const rem = s % 60;
      return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
    };

    const history = txs.map((tx) => {
      const hostDoc = hostMap.get(String(tx.hostId || "").trim());
      const resolvedHostId = String(hostDoc?._id || tx.hostId || "");
      const resolvedName = hostDoc?.name || tx.hostName || "Host";
      const resolvedAvatar = hostDoc?.avatar || hostDoc?.image || "/rosesparke.logoMain.png";
      const durationSec = Number(tx.durationSeconds) || 0;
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
        callType: tx.callType === "video" ? "video" : "audio",
        lastCallType: tx.callType === "video" ? "video" : "audio",
        time: formattedTime,
        duration: formatMmSs(durationSec),
        durationSeconds: durationSec,
        billedMinutes: Number(tx.billedMinutes) || 0,
        coinsSpent: Number(tx.coinsDeducted) || 0,
        coinsDeducted: Number(tx.coinsDeducted) || 0,
        customerAmount: Number(tx.totalBilledRupees) || 0,
        totalRupees: Number(tx.totalBilledRupees) || 0,
        createdAt: tx.createdAt,
        timestamp: tx.createdAt,
      };
    });

    return res.json({ success: true, history, data: history });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const { nickname, avatar } = req.body;
    const isHost = req.userRole === "host";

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

    await req.user.save();

    return res.json({ success: true, user: req.user });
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
  req.body.purpose = "forgot-password";
  return sendOtp(req, res, next);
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
    if (cleanPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters.",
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
    const record = otpCheck.record;

    const user = await User.findOne({ email: cleanEmail }).select("+tokenVersion");
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (user.isBanned || user.isDeleted) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.banReason || "Violation"}`,
      });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(cleanPassword, salt);
    user.emailVerified = true;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    record.isVerified = true;
    await record.save();

    return res.json({ success: true, message: "Password reset successful." });
  } catch (error) {
    next(error);
  }
};

export const blockUser = async (req, res, next) => {
  try {
    const { userId, reason } = req.body;
    const cleanTargetId = String(userId || "").trim();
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

    const user = mongoose.isValidObjectId(cleanTargetId)
      ? await User.findById(cleanTargetId)
      : null;

    // Record the block report
    await Report.create({
      reporterId: actorId,
      reporterRole: isAdminActor ? "admin" : "host",
      reportedUserId: cleanTargetId,
      reason: String(reason || "Caller blocked during call").slice(0, 500),
      ipAddress: clientIp,
      status: "resolved",
      actionTaken: isAdminActor ? "Blocked by Admin" : "Blocked by Host",
    });

    let autoBanned = false;
    if (user) {
      const distinctReporters = await Report.distinct("reporterId", {
        reportedUserId: cleanTargetId,
      });
      user.strikeCount = Math.max(user.strikeCount || 0, distinctReporters.length);

      if (isAdminActor || (user.strikeCount >= 3 && !user.isBanned)) {
        user.isBanned = true;
        user.banReason = isAdminActor
          ? String(reason || "Blocked by admin moderation")
          : "Auto-suspended: 3 independent reports/blocks filed against user";
        autoBanned = true;
      }
      await user.save();

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: autoBanned ? "STRIKE_AUTO_BAN" : "HOST_BLOCK_USER",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Host System",
        details: {
          reason: String(reason || "Caller blocked during call").slice(0, 500),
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
 * Implements Rule 3(2) 3-Strike Automated Moderation
 */
export const reportIncident = async (req, res, next) => {
  try {
    const { reporterId, reportedUserId, reason, callId, notes } = req.body;
    const clientIp = getClientIp(req);
    const cleanReportedId = String(reportedUserId || "").trim();
    const cleanReason = String(reason || "").trim();

    if (!cleanReportedId || !cleanReason) {
      return res.status(400).json({ success: false, message: "reportedUserId and reason are required." });
    }

    const derivedReporterId = req.user?._id
      ? String(req.user._id)
      : String(reporterId || "anonymous");
    const derivedReporterRole =
      req.userRole === "host"
        ? "host"
        : req.userRole === "admin"
        ? "admin"
        : "client";

    const report = await Report.create({
      reporterId: derivedReporterId,
      reporterRole: derivedReporterRole,
      reportedUserId: cleanReportedId,
      reason: notes ? `${cleanReason} - ${notes}` : cleanReason,
      callId,
      ipAddress: clientIp,
      status: "pending",
    });

    const user = mongoose.isValidObjectId(cleanReportedId)
      ? await User.findById(cleanReportedId)
      : null;
    let autoBanned = false;

    if (user) {
      // Check count of unique reporters for this user
      const distinctReporters = await Report.distinct("reporterId", {
        reportedUserId: cleanReportedId,
      });
      user.strikeCount = distinctReporters.length;

      // Rule 3(2) IT Rules: 3 distinct strikes = Auto suspension
      if (user.strikeCount >= 3 && !user.isBanned) {
        user.isBanned = true;
        user.banReason = "Auto-suspended: 3 independent reports filed against user (IT Rules 2021 3-Strike Policy)";
        autoBanned = true;
      }
      await user.save();

      await AuditLog.create({
        userId: user._id.toString(),
        userRole: user.role,
        action: autoBanned ? "STRIKE_AUTO_BAN" : "USER_REPORTED",
        ipAddress: clientIp,
        userAgent: req.headers["user-agent"] || "Unknown Device",
        details: {
          reportId: report._id,
          reason: cleanReason,
          reporterId: derivedReporterId,
          strikeCount: user.strikeCount,
          autoBanned,
        },
      }).catch((err) => console.error("[AuditLog Error]:", err.message));
    }

    return res.json({
      success: true,
      reportId: report._id,
      report,
      message: autoBanned
        ? "Report filed. User reached 3 strikes and has been automatically suspended."
        : `Report filed successfully. Current strikes: ${user ? user.strikeCount : 1}/3.`,
      strikeCount: user ? user.strikeCount : 1,
      autoBanned,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Official Grievance Redressal Submission (Rule 3(2) IT Rules 2021)
 */
export const submitGrievance = async (req, res, next) => {
  try {
    const { complainantName, complainantEmail, phone, incidentType, reportedUserId, description } = req.body;
    const cleanEmail = String(complainantEmail || "").toLowerCase().trim();
    const cleanDescription = String(description || "").trim();

    if (!EMAIL_REGEX.test(cleanEmail) || !cleanDescription) {
      return res.status(400).json({
        success: false,
        message: "Valid email address and grievance description are required.",
      });
    }

    const ticketNumber = `GRV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const clientIp = getClientIp(req);

    const report = await Report.create({
      reporterId: cleanEmail,
      reporterRole: "client",
      reportedUserId: reportedUserId || "unspecified",
      reason: `[${ticketNumber}] [${incidentType || "General Grievance"}] ${cleanDescription}`,
      ipAddress: clientIp,
      status: "pending",
    });

    await AuditLog.create({
      userId: reportedUserId || "grievance_desk",
      userRole: "client",
      action: "GRIEVANCE_FILED",
      ipAddress: clientIp,
      userAgent: req.headers["user-agent"] || "Web Browser",
      details: {
        ticketNumber,
        complainantName,
        complainantEmail,
        phone: phone || null,
        incidentType,
        description,
        reportId: report._id,
      },
    }).catch((err) => console.error("[AuditLog Error]:", err.message));

    return res.status(201).json({
      success: true,
      ticketNumber,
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
