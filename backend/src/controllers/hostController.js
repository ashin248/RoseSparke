import crypto from "crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { Host } from "../models/Host.js";
import { HostInvite } from "../models/HostInvite.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { User } from "../models/User.js";
import { Payout } from "../models/Payout.js";
import { AuditLog } from "../models/AuditLog.js";
import { creditLedgerFromCall, getMainLedger } from "../models/PlatformLedger.js";
import {
  callPricing,
  getCallCoinsForMinute,
  getCallCoinsForSeconds,
  calculateCombinedCallSplit,
  round2,
} from "../config/pricing.js";
import {
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
  isValidIfsc,
  isValidBankAccount,
  isValidUpiVpa,
} from "../config/cashfreePayout.js";
import { initiateHostWithdrawal } from "../services/payoutService.js";
import {
  deductUserCoinsAndNetValue,
  createCappedCallReward,
} from "../services/billingService.js";
import { generateToken, verifyToken, parseJwtExpiryMs } from "../utils/tokenGenerator.js";
import { decryptBankAccount, getBankAccountLast4 } from "../utils/cryptoHelper.js";
import {
  isSafeImageUrl,
  isValidPhoneNumber,
  maskBankAccount,
  parseStrictBoolean,
  phonesMatch,
} from "../utils/validationHelper.js";

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;
const DUMMY_HOST_BCRYPT_HASH =
  "$2a$10$CwTycUXWue0Thq9StjUM0uJ8uX2P2jL3p3X9nH6z0Y8w2M4r1Q5mG";
const isBcryptHash = (value) => typeof value === "string" && BCRYPT_HASH_REGEX.test(value);
const hashPin = (plainPin) => bcrypt.hash(String(plainPin).trim(), 10);

const PUBLIC_HOST_PROJECTION =
  "_id name avatar image bio age languages servicePreference serviceType ratePerMinute isOnline online isBusy status lastOnlineAt createdAt";

const serializePublicHost = (host) => {
  if (!host) return null;
  return {
    _id: host._id,
    id: host._id,
    name: host.name,
    avatar: host.avatar || host.image || "/rosesparke.logoMain.png",
    image: host.image || host.avatar || "/rosesparke.logoMain.png",
    bio: host.bio || "",
    age: host.age,
    languages: Array.isArray(host.languages) ? host.languages : [],
    servicePreference: host.servicePreference || "Both",
    serviceType: host.serviceType || "both",
    ratePerMinute: host.ratePerMinute,
    isOnline: Boolean(host.isOnline || host.online),
    online: Boolean(host.isOnline || host.online),
    isBusy: Boolean(host.isBusy),
    status: host.status || "active",
    lastOnlineAt: host.lastOnlineAt,
    createdAt: host.createdAt,
  };
};

const getCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});

const normalizeServiceFields = (servicePreference, serviceType, { strict = false } = {}) => {
  const rawInput =
    servicePreference !== undefined && servicePreference !== null && String(servicePreference).trim() !== ""
      ? servicePreference
      : serviceType;
  const raw = String(rawInput ?? (strict ? "" : "Both")).trim().toLowerCase();
  if (!raw && strict) {
    return null;
  }
  if (raw.includes("both") || (raw.includes("audio") && raw.includes("video"))) {
    return { servicePreference: "Both", serviceType: "both" };
  }
  if (raw.includes("audio") || raw.includes("voice")) {
    return { servicePreference: "Audio Call", serviceType: "audio" };
  }
  if (raw.includes("video")) {
    return { servicePreference: "Video Call", serviceType: "video" };
  }
  return strict ? null : { servicePreference: "Both", serviceType: "both" };
};

const getIstStartOfToday = () => {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const shifted = new Date(Date.now() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0, 0) -
      IST_OFFSET_MS
  );
};

export const verifyInvite = async (req, res, next) => {
  try {
    const token = String(req.query.invite || req.query.token || req.body?.token || "").trim();
    if (!token) {
      return res.status(400).json({
        success: false,
        message: "Invite token is required. Pass ?invite=<token> or in request body.",
      });
    }

    // Strictly require a server-issued database HostInvite record (no stateless bypass)
    const invite = await HostInvite.findOne({ token });
    if (!invite) {
      return res.status(404).json({ success: false, message: "Invalid or unrecognized invite token." });
    }

    if (invite.isRevoked) {
      return res.status(400).json({ success: false, message: "This invitation link has been revoked." });
    }

    if (invite.isUsed) {
      return res.status(400).json({ success: false, message: "This invitation link has already been used." });
    }

    if (invite.expiresAt && new Date() > invite.expiresAt) {
      return res.status(400).json({ success: false, message: "This invitation link has expired." });
    }

    return res.json({
      success: true,
      valid: true,
      invite: {
        phone: invite.phone,
        name: invite.name,
        validity: invite.validity,
        expiresAt: invite.expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const joinHostWithInvite = async (req, res, next) => {
  try {
    const {
      token,
      name,
      phone,
      pin,
      languages,
      age,
      bio,
      avatar,
      image,
      upiId,
      bankDetails,
      gpayNumber,
      bankAccount,
      ifsc,
    } = req.body;
    const inviteToken = String(token || req.query.invite || req.query.token || "").trim();

    if (!inviteToken) {
      return res.status(400).json({
        success: false,
        message: "A valid invitation token is required to join as host.",
      });
    }

    // Strictly require a server-issued database HostInvite record (no stateless bypass)
    const invite = await HostInvite.findOne({ token: inviteToken }).select("+pin");
    if (!invite) {
      return res.status(400).json({
        success: false,
        message: "Invalid or unrecognized invite token.",
      });
    }
    if (invite.isRevoked) {
      return res.status(400).json({ success: false, message: "This invitation link has been revoked." });
    }
    if (invite.isUsed) {
      return res.status(400).json({ success: false, message: "This invitation link has already been used." });
    }
    if (invite.expiresAt && new Date() > invite.expiresAt) {
      return res.status(400).json({ success: false, message: "This invitation link has expired." });
    }

    const invitePhone = invite.phone;
    const inviteName = invite.name;
    const invitePin = invite.pin;

    if (phone && !phonesMatch(phone, invitePhone)) {
      return res.status(400).json({
        success: false,
        message: "Phone number must match the invited host phone number.",
      });
    }

    const cleanPhone = String(invitePhone || "").trim();
    if (!isValidPhoneNumber(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "Invited host phone number is invalid.",
      });
    }

    const cleanName = String(name || inviteName || "Host").trim();
    if (!cleanName || cleanName.length > 80) {
      return res.status(400).json({
        success: false,
        message: "Host name must be between 1 and 80 characters.",
      });
    }

    const suppliedPin = pin !== undefined && pin !== null ? String(pin).trim() : "";
    const rawInvitePin = invitePin !== undefined && invitePin !== null ? String(invitePin).trim() : "";

    let hashedPin = null;
    if (suppliedPin) {
      if (suppliedPin.length < 4 || suppliedPin.length > 32) {
        return res.status(400).json({
          success: false,
          message: "Security PIN must be between 4 and 32 characters.",
        });
      }
      hashedPin = await hashPin(suppliedPin);
    } else if (rawInvitePin) {
      if (isBcryptHash(rawInvitePin)) {
        hashedPin = rawInvitePin;
      } else if (rawInvitePin.length >= 4 && rawInvitePin.length <= 32) {
        hashedPin = await hashPin(rawInvitePin);
      } else {
        return res.status(400).json({
          success: false,
          message: "A security PIN of at least 4 characters is required.",
        });
      }
    } else {
      return res.status(400).json({
        success: false,
        message: "A security PIN of at least 4 characters is required.",
      });
    }

    // Validate optional payout details before consuming invite
    const cleanUpi = String(upiId ?? gpayNumber ?? "").trim();
    if (cleanUpi !== "" && !isValidUpiVpa(cleanUpi)) {
      return res.status(400).json({
        success: false,
        message: "Invalid UPI ID format. Please enter a valid UPI ID (e.g., name@okaxis).",
      });
    }

    const rawBankObj = bankDetails && typeof bankDetails === "object" ? bankDetails : {};
    const cleanBankAcc = String(bankAccount ?? rawBankObj.accountNumber ?? "").trim();
    const cleanIfsc = String(ifsc ?? rawBankObj.ifsc ?? "").trim().toUpperCase();
    if (cleanBankAcc !== "" && !isValidBankAccount(cleanBankAcc)) {
      return res.status(400).json({
        success: false,
        message: "Bank account number must be 9 to 18 digits.",
      });
    }
    if (cleanIfsc !== "" && !isValidIfsc(cleanIfsc)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bank IFSC code format (e.g., UBIN0567035).",
      });
    }
    if ((cleanBankAcc && !cleanIfsc) || (!cleanBankAcc && cleanIfsc)) {
      return res.status(400).json({
        success: false,
        message: "Both Bank Account Number and IFSC code are required together.",
      });
    }

    // Check if phone is already registered on an active (non-deleted) host
    const digitsOnly = cleanPhone.replace(/\D/g, "");
    const last10 = digitsOnly.slice(-10);
    const existing = await Host.findOne({
      isDeleted: { $ne: true },
      $or: [
        { phone: cleanPhone },
        ...(last10.length >= 10 ? [{ phone: { $regex: last10 + "$" } }] : []),
      ],
    });

    if (existing) {
      return res.status(400).json({ success: false, message: "Phone number already registered as host." });
    }

    const rawPhoto = image || avatar;
    if (rawPhoto !== undefined && String(rawPhoto).trim() !== "" && !isSafeImageUrl(String(rawPhoto).trim())) {
      return res.status(400).json({
        success: false,
        message: "Invalid host profile photo URL.",
      });
    }
    const resolvedPhoto = (rawPhoto && String(rawPhoto).trim()) || "/rosesparke.logoMain.png";
    const serviceFields = normalizeServiceFields(
      req.body.servicePreference,
      req.body.serviceType
    );

    if (age !== undefined && age !== null && String(age).trim() !== "") {
      const parsedAge = Number(age);
      if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99) {
        return res.status(400).json({
          success: false,
          message: "Host age must be an integer between 18 and 99.",
        });
      }
    }

    const cleanLanguages =
      Array.isArray(languages) && languages.length > 0
        ? languages.map((l) => String(l || "").trim().slice(0, 40)).filter(Boolean).slice(0, 20)
        : ["English", "Hindi"];
    const resolvedLanguages = cleanLanguages.length > 0 ? cleanLanguages : ["English", "Hindi"];
    const cleanBio =
      bio !== undefined && bio !== null && String(bio).trim() !== ""
        ? String(bio).trim().slice(0, 500)
        : `Verified creator fluent in ${resolvedLanguages.join(", ")}.`;

    // Atomically lock/consume the invite BEFORE creating the host to block concurrent replays
    const consumedInviteDoc = await HostInvite.findOneAndUpdate(
      {
        _id: invite._id,
        isUsed: { $ne: true },
        isRevoked: { $ne: true },
        $or: [
          { expiresAt: { $exists: false } },
          { expiresAt: null },
          { expiresAt: { $gt: new Date() } },
        ],
      },
      { $set: { isUsed: true, usedAt: new Date() } },
      { new: true }
    );
    if (!consumedInviteDoc) {
      return res.status(400).json({
        success: false,
        message: "This invitation link has already been used, revoked, or expired.",
      });
    }

    let host;
    try {
      host = await Host.create({
        name: cleanName,
        phone: cleanPhone,
        pin: hashedPin,
        languages: resolvedLanguages,
        servicePreference: serviceFields.servicePreference,
        serviceType: serviceFields.serviceType,
        age: Number(age) || 23,
        bio: cleanBio,
        avatar: resolvedPhoto,
        image: resolvedPhoto,
        upiId: cleanUpi,
        bankDetails: {
          accountNumber: cleanBankAcc,
          ifsc: cleanIfsc,
          accountName: String(rawBankObj.accountName || cleanName).trim().slice(0, 120),
          bankName: String(rawBankObj.bankName || "").trim().slice(0, 120),
        },
        status: "active",
        isOnline: false,
        online: false,
      });
    } catch (createErr) {
      await HostInvite.findByIdAndUpdate(consumedInviteDoc._id, {
        $set: { isUsed: false },
        $unset: { usedAt: "" },
      }).catch(() => {});
      throw createErr;
    }

    consumedInviteDoc.createdHostId = host._id;
    await consumedInviteDoc.save().catch(() => {});

    const authToken = generateToken({
      id: host._id,
      role: "host",
      phone: host.phone,
      tokenVersion: Number(host.tokenVersion) || 0,
    });

    res.cookie("rosesparke_host_token", authToken, {
      ...getCookieOptions(),
      maxAge: parseJwtExpiryMs(),
    });

    await AuditLog.create({
      userId: String(host._id),
      userRole: "host",
      action: "HOST_JOINED_VIA_INVITE",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Host Portal",
      details: { inviteId: String(consumedInviteDoc._id), phone: host.phone },
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: "Host joined and registered successfully.",
      token: authToken,
      host: {
        id: host._id,
        name: host.name,
        phone: host.phone,
        age: host.age,
        avatar: host.avatar,
        image: host.image,
        languages: host.languages,
        servicePreference: host.servicePreference,
        serviceType: host.serviceType,
        ratePerMinute: host.ratePerMinute,
        isOnline: false,
        online: false,
        earningsTotal: host.earningsTotal,
        totalEarned: host.earningsTotal,
        walletBalance: host.walletBalance,
        upiId: host.upiId || "",
        gpayNumber: host.upiId || "",
        bankAccount: maskBankAccount(host.bankDetails?.accountNumber),
        ifsc: host.bankDetails?.ifsc || "",
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getHostDashboard = async (req, res, next) => {
  try {
    const hostId = req.params.hostId || req.hostUser?._id || req.user?._id;

    if (!hostId) {
      return res.status(400).json({
        success: false,
        message: "Host ID required or host must be authenticated.",
      });
    }

    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findById(hostId);
    }
    if (!host) {
      host = await Host.findOne({ $or: [{ phone: hostId }, { name: hostId }] });
    }

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    const shouldResetPresence =
      (req.query?.resetPresence === "1" || req.query?.resetPresence === "true") &&
      req.userRole === "host" &&
      String(req.hostUser?._id || req.user?._id || "") === String(host._id);

    if (shouldResetPresence) {
      const wasOnlineOrBusy = Boolean(host.isOnline || host.online || host.isBusy);
      if (wasOnlineOrBusy) {
        host.isOnline = false;
        host.online = false;
        host.isBusy = false;
        host.currentCallWith = null;
        await host.save();

        const io = req.app?.get?.("io");
        io?.emit?.("host:status-changed", {
          userId: String(host._id),
          hostId: String(host._id),
          online: false,
          isOnline: false,
          isBusy: false,
        });
      }
    }

    const startOfToday = getIstStartOfToday();

    const [todayCalls, recentCalls, recentPayouts] = await Promise.all([
      CallTransaction.find({
        hostId: String(host._id),
        status: { $in: ["completed", "interrupted"] },
        $and: [
          {
            $or: [
              { settledAt: { $gte: startOfToday } },
              { settledAt: null, createdAt: { $gte: startOfToday } },
            ],
          },
          { $or: [{ isSettled: true }, { isSettled: { $exists: false } }] },
        ],
      }).sort({ createdAt: -1 }),
      CallTransaction.find({
        hostId: String(host._id),
        status: { $in: ["completed", "interrupted"] },
      })
        .sort({ createdAt: -1 })
        .limit(25),
      Payout.find({ recipientType: "host", hostId: host._id }).sort({ createdAt: -1 }).limit(10),
    ]);

    const todayEarnings = todayCalls.reduce((sum, c) => sum + (c.hostEarningsRupees || 0), 0);
    const todaySeconds = todayCalls.reduce(
      (sum, c) => sum + (Number(c.billedSeconds ?? c.durationSeconds) || 0),
      0
    );
    const todayMinutes = Number((todaySeconds / 60).toFixed(2));
    const todayCoins = todayCalls.reduce((sum, c) => sum + (c.coinsDeducted || 0), 0);
    const hasProcessingPayout = recentPayouts.some((p) => p.status === "processing");

    return res.json({
      success: true,
      message: "Host Workstation Dashboard",
      payoutMinAmount: getPayoutMinAmount(),
      hasProcessingPayout,
      recentPayouts,
      host: {
        id: host._id,
        name: host.name,
        phone: host.phone,
        avatar: host.avatar || host.image,
        bio: host.bio,
        age: host.age,
        languages: host.languages,
        servicePreference: host.servicePreference,
        serviceType: host.serviceType,
        ratePerMinute: host.ratePerMinute || callPricing.videoCoinsPerMinute,
        isOnline: Boolean(host.isOnline || host.online),
        online: Boolean(host.isOnline || host.online),
        isBusy: Boolean(host.isBusy),
        status: host.status,
        earningsTotal: host.earningsTotal || 0,
        totalEarned: host.earningsTotal || 0,
        earningsPending: host.earningsPending || 0,
        walletBalance: host.earningsPending || 0,
        upiId: host.upiId || "",
        gpayNumber: host.upiId || "",
        bankAccount: maskBankAccount(host.bankDetails?.accountNumber),
        bankAccountLast4:
          host.bankDetails?.accountNumberLast4 ||
          getBankAccountLast4(host.bankDetails?.accountNumber),
        bankAccountName: host.bankDetails?.accountName || host.name || "",
        ifsc: host.bankDetails?.ifsc || "",
        preferredPayoutMethod:
          host.preferredPayoutMethod ||
          (host.bankDetails?.accountNumber ? "bank" : host.upiId ? "upi" : ""),
      },
      stats: {
        todayEarnings: Number(todayEarnings.toFixed(2)),
        todayMinutes,
        todayCallCount: todayCalls.length,
        todayCoins,
        lifetimeEarnings: host.earningsTotal || 0,
      },
      recentCalls,
    });
  } catch (error) {
    next(error);
  }
};

const extractOptionalCallerId = (req) => {
  const candidates = [];
  if (typeof req.headers?.authorization === "string" && /^Bearer\s+/i.test(req.headers.authorization.trim())) {
    candidates.push(req.headers.authorization.trim().slice(7).trim());
  }
  if (req.cookies?.rosesparke_token) {
    candidates.push(req.cookies.rosesparke_token);
  }
  for (const token of candidates) {
    const decoded = verifyToken(token);
    if (decoded?.id && decoded.role === "client" && mongoose.isValidObjectId(String(decoded.id))) {
      return String(decoded.id);
    }
  }
  return null;
};

export const getHosts = async (req, res, next) => {
  try {
    const { onlineOnly } = req.query;
    const callerId = extractOptionalCallerId(req);
    const filter = { status: "active", isDeleted: { $ne: true } };
    if (onlineOnly === "true") {
      filter.isOnline = true;
    }
    if (callerId) {
      filter.blockedUserIds = { $ne: callerId };
    }

    const rawHosts = await Host.find(filter)
      .select(PUBLIC_HOST_PROJECTION)
      .sort({ isOnline: -1, isBusy: 1, createdAt: -1 });
    const hosts = rawHosts.map(serializePublicHost);
    return res.json({ success: true, hosts, data: hosts });
  } catch (error) {
    next(error);
  }
};

export const getHost = async (req, res, next) => {
  try {
    const { hostId } = req.params;
    // Public host lookup strictly accepts MongoDB ObjectId to prevent phone/name deanonymization
    if (!mongoose.isValidObjectId(hostId)) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    const callerId = extractOptionalCallerId(req);
    const projection = callerId
      ? `${PUBLIC_HOST_PROJECTION} +blockedUserIds`
      : PUBLIC_HOST_PROJECTION;

    const host = await Host.findOne({
      _id: hostId,
      status: "active",
      isDeleted: { $ne: true },
    }).select(projection);

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }
    if (
      callerId &&
      Array.isArray(host.blockedUserIds) &&
      host.blockedUserIds.map(String).includes(callerId)
    ) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }
    const safeHost = serializePublicHost(host);
    return res.json({ success: true, host: safeHost, data: safeHost });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { identifier, password } = req.body;
    const cleanId = typeof identifier === "string" ? identifier.trim() : "";
    const cleanPass = typeof password === "string" ? password.trim() : "";

    if (!cleanId || !cleanPass) {
      return res.status(400).json({ success: false, message: "Identifier and PIN are required." });
    }
    if (cleanPass.length > 64) {
      return res.status(401).json({ success: false, message: "Invalid host credentials." });
    }

    const digitsOnly = cleanId.replace(/\D/g, "");
    const last10 = digitsOnly.slice(-10);

    const phoneConditions = [{ phone: cleanId }];
    if (last10.length >= 10) {
      phoneConditions.push({ phone: { $regex: last10 + "$" } });
    }

    // Prefer exact/suffix phone match on active hosts first, falling back to deleted/suspended phone match
    let host = await Host.findOne({
      isDeleted: { $ne: true },
      $or: phoneConditions,
    }).select("+pin +tokenVersion");
    if (!host) {
      host = await Host.findOne({ $or: phoneConditions }).select("+pin +tokenVersion");
    }

    if (!host) {
      await bcrypt.compare(cleanPass, DUMMY_HOST_BCRYPT_HASH).catch(() => {});
      return res.status(401).json({ success: false, message: "Invalid host credentials." });
    }

    if (host.isDeleted || host.status !== "active") {
      return res.status(403).json({ success: false, message: "Host account is currently deactivated or suspended." });
    }

    const storedPin = typeof host.pin === "string" ? host.pin.trim() : "";
    if (!storedPin) {
      return res.status(401).json({
        success: false,
        message: "Host PIN is not configured. Please contact administrator.",
      });
    }

    let isPinMatch = false;
    if (isBcryptHash(storedPin)) {
      isPinMatch = await bcrypt.compare(cleanPass, storedPin);
    } else {
      // Legacy unhashed PIN fallback with automatic migration to bcrypt
      isPinMatch = storedPin === cleanPass;
      if (isPinMatch) {
        host.pin = await hashPin(cleanPass);
      }
    }

    if (!isPinMatch) {
      await AuditLog.create({
        userId: String(host._id),
        userRole: "host",
        action: "HOST_LOGIN_FAILED",
        ipAddress: req.ip || "Unknown",
        userAgent: req.headers?.["user-agent"] || "Host Portal",
        details: { hostId: String(host._id) },
      }).catch(() => {});
      return res.status(401).json({
        success: false,
        message: "Incorrect Host Security PIN.",
      });
    }

    // Always start in Offline status upon login; host must explicitly turn Online when ready
    const wasOnlineOrBusy = Boolean(host.isOnline || host.online || host.isBusy);
    host.isOnline = false;
    host.online = false;
    host.isBusy = false;
    host.currentCallWith = null;
    await host.save();

    if (wasOnlineOrBusy) {
      const io = req.app?.get?.("io");
      io?.emit?.("host:status-changed", {
        userId: String(host._id),
        hostId: String(host._id),
        online: false,
        isOnline: false,
        isBusy: false,
      });
    }

    const token = generateToken({
      id: host._id,
      role: "host",
      phone: host.phone,
      tokenVersion: Number(host.tokenVersion) || 0,
    });

    res.cookie("rosesparke_host_token", token, {
      ...getCookieOptions(),
      maxAge: parseJwtExpiryMs(),
    });

    await AuditLog.create({
      userId: String(host._id),
      userRole: "host",
      action: "HOST_LOGIN_SUCCESS",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Host Portal",
      details: { hostId: String(host._id) },
    }).catch(() => {});

    return res.json({
      success: true,
      token,
      host: {
        id: host._id,
        name: host.name,
        phone: host.phone,
        avatar: host.avatar || host.image,
        image: host.image || host.avatar,
        servicePreference: host.servicePreference,
        serviceType: host.serviceType,
        isOnline: false,
        online: false,
        earningsTotal: host.earningsTotal,
        walletBalance: host.walletBalance,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    let token =
      req.cookies?.rosesparke_host_token ||
      req.cookies?.rosesparke_token;
    if (!token && req.headers?.authorization?.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }

    if (token) {
      try {
        const decoded = verifyToken(token);
        if (decoded?.role === "host" && mongoose.isValidObjectId(decoded.id)) {
          await Host.findByIdAndUpdate(decoded.id, {
            $set: {
              isOnline: false,
              online: false,
              isBusy: false,
              currentCallWith: null,
              lastOnlineAt: new Date(),
            },
            $inc: { tokenVersion: 1 },
          });
          const io = req.app?.get?.("io");
          io?.emit?.("host:status-changed", {
            userId: String(decoded.id),
            hostId: String(decoded.id),
            online: false,
            isOnline: false,
            isBusy: false,
          });
          io?.in?.(`user:${decoded.id}`)?.disconnectSockets?.(true);
          await AuditLog.create({
            userId: String(decoded.id),
            userRole: "host",
            action: "HOST_LOGOUT",
            ipAddress: req.ip || "Unknown",
            userAgent: req.headers?.["user-agent"] || "Host Portal",
            details: { hostId: String(decoded.id) },
          }).catch(() => {});
        }
      } catch {
        // Best-effort offline sync & token revocation on logout
      }
    }

    const opts = getCookieOptions();
    res.clearCookie("rosesparke_host_token", opts);
    res.clearCookie("rosesparke_token", opts);
    return res.json({ success: true, message: "Host logged out successfully." });
  } catch (error) {
    next(error);
  }
};

export const registerHost = async (req, res, next) => {
  try {
    const {
      name,
      phone,
      pin,
      languages,
      servicePreference,
      serviceType,
      age,
      bio,
      avatar,
      image,
      upiId,
      gpayNumber,
      bankDetails,
      bankAccount,
      ifsc,
    } = req.body;

    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    if (!cleanName || !cleanPhone) {
      return res.status(400).json({ success: false, message: "Name and phone are required." });
    }
    if (cleanName.length > 80) {
      return res.status(400).json({ success: false, message: "Name cannot exceed 80 characters." });
    }
    if (!isValidPhoneNumber(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "A valid phone number (10-15 digits) is required.",
      });
    }

    if (age !== undefined && age !== null && String(age).trim() !== "") {
      const parsedAge = Number(age);
      if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99) {
        return res.status(400).json({
          success: false,
          message: "Host age must be an integer between 18 and 99.",
        });
      }
    }

    const cleanPin = pin !== undefined && pin !== null ? String(pin).trim() : "";
    if (!cleanPin || cleanPin.length < 4 || cleanPin.length > 32) {
      return res.status(400).json({
        success: false,
        message: "A valid security PIN (4 to 32 characters) is required.",
      });
    }
    const hashedPin = await hashPin(cleanPin);

    const cleanUpi = String(upiId ?? gpayNumber ?? "").trim();
    if (cleanUpi !== "" && !isValidUpiVpa(cleanUpi)) {
      return res.status(400).json({
        success: false,
        message: "Invalid UPI ID format. Please enter a valid UPI ID (e.g., name@okaxis).",
      });
    }

    const rawBankObj = bankDetails && typeof bankDetails === "object" ? bankDetails : {};
    const cleanBankAcc = String(bankAccount ?? rawBankObj.accountNumber ?? "").trim();
    const cleanIfsc = String(ifsc ?? rawBankObj.ifsc ?? "").trim().toUpperCase();
    if (cleanBankAcc !== "" && !isValidBankAccount(cleanBankAcc)) {
      return res.status(400).json({
        success: false,
        message: "Bank account number must be 9 to 18 digits.",
      });
    }
    if (cleanIfsc !== "" && !isValidIfsc(cleanIfsc)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bank IFSC code format (e.g., UBIN0567035).",
      });
    }
    if ((cleanBankAcc && !cleanIfsc) || (!cleanBankAcc && cleanIfsc)) {
      return res.status(400).json({
        success: false,
        message: "Both Bank Account Number and IFSC code are required together.",
      });
    }

    const digitsOnly = cleanPhone.replace(/\D/g, "");
    const last10 = digitsOnly.slice(-10);

    const existing = await Host.findOne({
      isDeleted: { $ne: true },
      $or: [
        { phone: cleanPhone },
        ...(last10.length >= 10 ? [{ phone: { $regex: last10 + "$" } }] : []),
      ],
    });

    if (existing) {
      return res.status(400).json({ success: false, message: "Phone number already registered." });
    }

    const rawPhoto = image || avatar;
    if (rawPhoto !== undefined && String(rawPhoto).trim() !== "" && !isSafeImageUrl(String(rawPhoto).trim())) {
      return res.status(400).json({
        success: false,
        message: "Invalid host profile photo URL.",
      });
    }
    const resolvedPhoto = (rawPhoto && String(rawPhoto).trim()) || "/rosesparke.logoMain.png";
    const serviceFields = normalizeServiceFields(servicePreference, serviceType);
    const cleanLanguages =
      Array.isArray(languages) && languages.length > 0
        ? languages.map((l) => String(l || "").trim().slice(0, 40)).filter(Boolean).slice(0, 20)
        : ["English", "Hindi"];

    const host = await Host.create({
      name: cleanName,
      phone: cleanPhone,
      pin: hashedPin,
      languages: cleanLanguages.length > 0 ? cleanLanguages : ["English", "Hindi"],
      servicePreference: serviceFields.servicePreference,
      serviceType: serviceFields.serviceType,
      age: Number(age) || 23,
      bio: bio !== undefined ? String(bio).trim().slice(0, 500) : "Hey! Let's vibe together ✨",
      avatar: resolvedPhoto,
      image: resolvedPhoto,
      upiId: cleanUpi,
      bankDetails: {
        accountNumber: cleanBankAcc,
        ifsc: cleanIfsc,
        accountName: String(rawBankObj.accountName || cleanName).trim().slice(0, 120),
        bankName: String(rawBankObj.bankName || "").trim().slice(0, 120),
      },
      status: "active",
      isOnline: false,
      online: false,
    });

    const token = generateToken({
      id: host._id,
      role: "host",
      phone: host.phone,
      tokenVersion: Number(host.tokenVersion) || 0,
    });

    const adminIdentity = String(
      req.admin?._id || req.admin?.id || req.admin?.username || req.user?.id || "admin"
    );
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_HOST_CREATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: { hostId: String(host._id), hostName: host.name, phone: host.phone },
    }).catch(() => {});

    return res.status(201).json({ success: true, token, host });
  } catch (error) {
    next(error);
  }
};

export const updateHostProfile = async (req, res, next) => {
  try {
    const { hostId } = req.params;
    const {
      name,
      age,
      bio,
      avatar,
      image,
      languages,
      servicePreference,
      serviceType,
      pin,
      currentPin,
      upiId,
      gpayNumber,
      bankDetails,
      bankAccount,
      ifsc,
      preferredPayoutMethod,
    } = req.body;

    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findById(hostId).select("+pin +tokenVersion");
    }
    if (!host && typeof hostId === "string" && isValidPhoneNumber(hostId)) {
      host = await Host.findOne({ phone: hostId.trim(), isDeleted: { $ne: true } }).select(
        "+pin +tokenVersion"
      );
    }

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    if (name !== undefined) {
      const cleanName = String(name || "").trim();
      if (cleanName) {
        if (cleanName.length > 80) {
          return res.status(400).json({
            success: false,
            message: "Host name cannot exceed 80 characters.",
          });
        }
        host.name = cleanName;
      }
    }
    if (age !== undefined && age !== null && String(age).trim() !== "") {
      const parsedAge = Number(age);
      if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99) {
        return res.status(400).json({
          success: false,
          message: "Age must be an integer between 18 and 99.",
        });
      }
      host.age = parsedAge;
    }
    if (bio !== undefined) host.bio = String(bio).trim().slice(0, 500);
    if (languages !== undefined && Array.isArray(languages)) {
      host.languages = languages
        .map((l) => String(l || "").trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 20);
    }
    if (servicePreference !== undefined || serviceType !== undefined) {
      const serviceFields = normalizeServiceFields(servicePreference, serviceType, { strict: true });
      if (!serviceFields) {
        return res.status(400).json({
          success: false,
          message: "Invalid service preference. Allowed values: Audio Call, Video Call, Both.",
        });
      }
      host.servicePreference = serviceFields.servicePreference;
      host.serviceType = serviceFields.serviceType;
    }
    let pinUpdated = false;
    if (pin !== undefined && pin !== null && String(pin).trim() !== "") {
      const cleanPin = String(pin).trim();
      if (cleanPin.length < 4 || cleanPin.length > 32) {
        return res.status(400).json({
          success: false,
          message: "Security PIN must be between 4 and 32 characters.",
        });
      }
      // Require currentPin verification when a host changes their own PIN
      if (req.userRole === "host") {
        const cleanCurrentPin =
          currentPin !== undefined && currentPin !== null ? String(currentPin).trim() : "";
        if (!cleanCurrentPin) {
          return res.status(400).json({
            success: false,
            message: "Current security PIN is required to set a new PIN.",
          });
        }
        const storedPin = typeof host.pin === "string" ? host.pin.trim() : "";
        const currentMatches = storedPin
          ? isBcryptHash(storedPin)
            ? await bcrypt.compare(cleanCurrentPin, storedPin)
            : storedPin === cleanCurrentPin
          : false;
        if (!currentMatches) {
          return res.status(400).json({
            success: false,
            message: "Current security PIN is incorrect.",
          });
        }
      }
      host.pin = await hashPin(cleanPin);
      host.tokenVersion = (Number(host.tokenVersion) || 0) + 1;
      pinUpdated = true;
    }
    if (image !== undefined || avatar !== undefined) {
      const rawNextPhoto = String(image ?? avatar ?? "").trim();
      if (rawNextPhoto && !isSafeImageUrl(rawNextPhoto)) {
        return res.status(400).json({
          success: false,
          message: "Invalid host profile photo URL.",
        });
      }
      const nextPhoto = rawNextPhoto || "/rosesparke.logoMain.png";
      host.image = nextPhoto;
      host.avatar = nextPhoto;
    }

    // Payment & payout destination fields (with validation + beneficiary cache invalidation)
    let payoutDetailsChanged = false;

    if (upiId !== undefined || gpayNumber !== undefined) {
      const nextUpi = String(upiId ?? gpayNumber ?? "").trim();
      if (nextUpi !== "" && !isValidUpiVpa(nextUpi)) {
        return res.status(400).json({
          success: false,
          message: "Invalid UPI ID format. Please enter a valid UPI ID (e.g., name@okaxis).",
        });
      }
      if (nextUpi !== String(host.upiId || "").trim()) {
        payoutDetailsChanged = true;
      }
      host.upiId = nextUpi;
    }

    if (
      bankDetails ||
      bankAccount !== undefined ||
      ifsc !== undefined ||
      req.body.bankAccountName !== undefined ||
      req.body.accountName !== undefined
    ) {
      if (!host.bankDetails) host.bankDetails = {};
      const existingPlainAccount = decryptBankAccount(host.bankDetails.accountNumber || "").trim();
      const rawAccountInput =
        bankAccount !== undefined
          ? String(bankAccount).trim()
          : bankDetails?.accountNumber !== undefined
          ? String(bankDetails.accountNumber).trim()
          : existingPlainAccount;
      const maskedCurrent = maskBankAccount(existingPlainAccount);
      const nextAccount =
        existingPlainAccount &&
        (rawAccountInput === maskedCurrent || rawAccountInput.includes("•"))
          ? existingPlainAccount
          : rawAccountInput;

      const nextIfsc =
        ifsc !== undefined
          ? String(ifsc).trim().toUpperCase()
          : bankDetails?.ifsc !== undefined
          ? String(bankDetails.ifsc).trim().toUpperCase()
          : String(host.bankDetails.ifsc || "").trim().toUpperCase();

      if (nextAccount !== "" && !isValidBankAccount(nextAccount)) {
        return res.status(400).json({
          success: false,
          message: "Bank account number must be 9 to 18 digits.",
        });
      }
      if (nextIfsc !== "" && !isValidIfsc(nextIfsc)) {
        return res.status(400).json({
          success: false,
          message: "Invalid bank IFSC code format (e.g., UBIN0567035).",
        });
      }
      if ((nextAccount && !nextIfsc) || (!nextAccount && nextIfsc)) {
        return res.status(400).json({
          success: false,
          message: "Both Bank Account Number and IFSC code are required together.",
        });
      }

      if (
        nextAccount !== existingPlainAccount ||
        nextIfsc !== String(host.bankDetails.ifsc || "").trim().toUpperCase()
      ) {
        payoutDetailsChanged = true;
      }

      host.bankDetails.accountNumber = nextAccount;
      host.bankDetails.ifsc = nextIfsc;

      const incomingAccName =
        req.body.bankAccountName ?? req.body.accountName ?? bankDetails?.accountName;
      if (incomingAccName !== undefined) {
        host.bankDetails.accountName = String(incomingAccName).trim().slice(0, 120);
        payoutDetailsChanged = true;
      }
      if (bankDetails?.bankName !== undefined) {
        host.bankDetails.bankName = String(bankDetails.bankName).trim().slice(0, 120);
      }
    }

    if (preferredPayoutMethod !== undefined) {
      const cleanPref = String(preferredPayoutMethod || "").trim().toLowerCase();
      if (["", "bank", "upi"].includes(cleanPref)) {
        if (cleanPref !== String(host.preferredPayoutMethod || "")) {
          payoutDetailsChanged = true;
        }
        host.preferredPayoutMethod = cleanPref;
      }
    }

    if (payoutDetailsChanged) {
      host.cashfreeBeneficiaryId = "";
      host.cashfreeBeneficiaryHash = "";
    }

    await host.save();

    await AuditLog.create({
      userId: String(
        req.userRole === "admin"
          ? req.admin?._id || req.admin?.username || "admin"
          : host._id
      ),
      userRole: req.userRole === "admin" ? "admin" : "host",
      action: pinUpdated ? "HOST_PIN_CHANGED" : "HOST_PROFILE_UPDATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Host Portal",
      details: {
        hostId: String(host._id),
        pinUpdated,
        payoutDetailsChanged,
      },
    }).catch(() => {});

    if (pinUpdated && req.userRole === "host") {
      const refreshedToken = generateToken({
        id: host._id,
        role: "host",
        phone: host.phone,
        tokenVersion: Number(host.tokenVersion) || 0,
      });
      res.cookie("rosesparke_host_token", refreshedToken, {
        ...getCookieOptions(),
        maxAge: parseJwtExpiryMs(),
      });
      return res.json({ success: true, host, token: refreshedToken });
    }

    return res.json({ success: true, host });
  } catch (error) {
    next(error);
  }
};

export const updateStatus = async (req, res, next) => {
  try {
    const { hostId } = req.params;
    const { status, isOnline, online, isBusy, servicePreference, serviceType } = req.body;

    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findById(hostId).select("+tokenVersion");
    }
    if (!host && typeof hostId === "string" && isValidPhoneNumber(hostId)) {
      host = await Host.findOne({ phone: hostId.trim(), isDeleted: { $ne: true } }).select(
        "+tokenVersion"
      );
    }

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    const prevStatus = host.status;
    if (online !== undefined || isOnline !== undefined) {
      const val = parseStrictBoolean(isOnline !== undefined ? isOnline : online);
      if (val === null) {
        return res.status(400).json({ success: false, message: "isOnline must be a boolean." });
      }
      if (val && (host.isDeleted || host.status !== "active")) {
        return res.status(403).json({
          success: false,
          message: "Suspended or deactivated host accounts cannot go online.",
        });
      }
      host.isOnline = val;
      host.online = val;
      if (val) host.lastOnlineAt = new Date();
    }
    if (isBusy !== undefined) {
      const parsedBusy = parseStrictBoolean(isBusy);
      if (parsedBusy === null) {
        return res.status(400).json({ success: false, message: "isBusy must be a boolean." });
      }
      host.isBusy = parsedBusy;
    }
    let becameInactive = false;
    if (status !== undefined) {
      if (!req.isAdmin && req.userRole !== "admin") {
        return res.status(403).json({
          success: false,
          message: "Only administrators can change host account status.",
        });
      }
      const cleanStatus = String(status).trim().toLowerCase();
      if (!["active", "suspended", "pending", "deleted"].includes(cleanStatus)) {
        return res.status(400).json({
          success: false,
          message: "Invalid host status.",
        });
      }
      host.status = cleanStatus;
      if ((cleanStatus === "suspended" || cleanStatus === "deleted") && prevStatus !== cleanStatus) {
        host.isOnline = false;
        host.online = false;
        host.isBusy = false;
        host.currentCallWith = null;
        if (cleanStatus === "deleted") {
          host.isDeleted = true;
          host.deletedAt = host.deletedAt || new Date();
        }
        host.tokenVersion = (Number(host.tokenVersion) || 0) + 1;
        becameInactive = true;
      }
    }
    if (servicePreference !== undefined || serviceType !== undefined) {
      const serviceFields = normalizeServiceFields(servicePreference, serviceType, { strict: true });
      if (!serviceFields) {
        return res.status(400).json({
          success: false,
          message: "Invalid service preference. Allowed values: Audio Call, Video Call, Both.",
        });
      }
      host.servicePreference = serviceFields.servicePreference;
      host.serviceType = serviceFields.serviceType;
    }

    await host.save();

    if (
      online !== undefined ||
      isOnline !== undefined ||
      isBusy !== undefined ||
      status !== undefined ||
      servicePreference !== undefined ||
      serviceType !== undefined
    ) {
      const io = req.app?.get?.("io");
      io?.emit?.("host:status-changed", {
        userId: String(host._id),
        hostId: String(host._id),
        online: Boolean(host.isOnline || host.online),
        isOnline: Boolean(host.isOnline || host.online),
        isBusy: Boolean(host.isBusy),
        status: host.status,
        servicePreference: host.servicePreference,
        serviceType: host.serviceType,
      });
      if (becameInactive) {
        io?.in?.(`user:${host._id}`)?.disconnectSockets?.(true);
      }
    }

    return res.json({ success: true, host });
  } catch (error) {
    next(error);
  }
};

export const recordCallEnd = async (req, res, next) => {
  try {
    const { hostId } = req.params;
    const {
      callId,
      callerId,
      callerName,
      callType = "audio",
      durationSeconds = 0,
      customRate = null,
    } = req.body || {};

    const requesterRole = req.userRole || req.user?.role || "client";
    const requesterId = req.user?._id
      ? String(req.user._id)
      : req.user?.id
      ? String(req.user.id)
      : null;
    const isAdminRequester = requesterRole === "admin";

    if (!isAdminRequester && !requesterId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!["client", "host", "admin"].includes(requesterRole)) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_ROLE",
        message: "Forbidden: You are not authorized to settle calls.",
      });
    }

    // Never allow a client to pass a spoofed/mismatched callerId
    if (requesterRole === "client") {
      const providedCallerId =
        callerId !== undefined && callerId !== null ? String(callerId).trim() : "";
      if (providedCallerId !== "" && providedCallerId !== requesterId) {
        return res.status(403).json({
          success: false,
          code: "FORBIDDEN_CALLER_MISMATCH",
          message: "Forbidden: You cannot settle another user's call.",
        });
      }
    }

    const parsedDuration = Number(durationSeconds);
    if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
      return res.status(400).json({
        success: false,
        message: "durationSeconds must be a non-negative number.",
      });
    }

    const effectiveCustomRate = isAdminRequester ? customRate : null;

    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findById(hostId);
    }
    if (!host) {
      host = await Host.findOne({ $or: [{ phone: hostId }, { name: hostId }] });
    }

    if (!host) return res.status(404).json({ success: false, message: "Host not found." });

    // Authenticated hosts can only settle calls for their own host profile
    if (requesterRole === "host" && String(host._id) !== requesterId) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_HOST_MISMATCH",
        message: "Forbidden: You cannot settle calls for another host.",
      });
    }

    const cleanCallId =
      callId !== undefined && callId !== null ? String(callId).trim() : "";
    if (!isAdminRequester && !cleanCallId) {
      return res.status(400).json({
        success: false,
        code: "MISSING_CALL_ID",
        message: "callId is required to settle a call session.",
      });
    }

    const effectiveCallId =
      cleanCallId || `call_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

    // Non-admin requesters MUST reference an existing server-started CallTransaction
    let existingTx = null;
    if (cleanCallId) {
      existingTx = await CallTransaction.findOne({ callId: effectiveCallId });
    }

    if (!isAdminRequester) {
      if (!existingTx) {
        return res.status(404).json({
          success: false,
          code: "CALL_SESSION_NOT_FOUND",
          message: "No active server call session found for this callId.",
        });
      }

      if (String(existingTx.hostId) !== String(host._id)) {
        return res.status(403).json({
          success: false,
          code: "FORBIDDEN_HOST_MISMATCH",
          message: "Forbidden: Call session does not belong to this host.",
        });
      }

      if (requesterRole === "client" && String(existingTx.callerId) !== requesterId) {
        return res.status(403).json({
          success: false,
          code: "FORBIDDEN_CALLER_MISMATCH",
          message: "Forbidden: You cannot settle another user's call.",
        });
      }
    }

    const rawCallType =
      !isAdminRequester && existingTx?.callType
        ? existingTx.callType
        : req.body?.callType !== undefined
        ? callType
        : existingTx?.callType || callType;
    const normalizedCallType = ["video", "videocall"].includes(
      String(rawCallType || "").trim().toLowerCase()
    )
      ? "video"
      : "audio";

    let authoritativeDurationSeconds = parsedDuration;

    const buildBillingView = (tx) => ({
      ratePerMin:
        effectiveCustomRate ?? getCallCoinsForMinute(normalizedCallType, 1),
      billedMinutes: tx?.billedMinutes ?? 0,
      durationSeconds: tx?.durationSeconds ?? authoritativeDurationSeconds,
      coinsDeducted: tx?.coinsDeducted ?? 0,
      netBilledRupees: tx?.netBilledRupees ?? tx?.totalBilledRupees ?? 0,
      customerAmount: tx?.totalBilledRupees ?? 0,
      providerAmount: tx?.hostEarningsRupees ?? 0,
      platformAmount: tx?.adminCommissionRupees ?? 0,
      rewardsAmount: tx?.rewardsRupees ?? 0,
      rewardFundAmount: tx?.rewardsRupees ?? 0,
      gatewayAmount: tx?.gatewayRupees ?? 0,
      totalBilledRupees: tx?.totalBilledRupees ?? 0,
      hostEarningsRupees: tx?.hostEarningsRupees ?? 0,
      adminCommissionRupees: tx?.adminCommissionRupees ?? 0,
      rewardsRupees: tx?.rewardsRupees ?? 0,
      isConnected: (tx?.durationSeconds ?? authoritativeDurationSeconds) > 0,
    });

    // Fast-path idempotency check (only after ownership verification above!)
    if (existingTx?.isSettled) {
      return res.json({
        success: true,
        alreadySettled: true,
        message: "Call session already settled and recorded.",
        billing: buildBillingView(existingTx),
        transaction: existingTx,
        hostEarnings: existingTx.hostEarningsRupees,
      });
    }

    // Bind caller lookup strictly to verified identity / server session (never client req.body.callerId)
    let callerUser = null;
    const lookupCallerId =
      requesterRole === "client"
        ? requesterId
        : requesterRole === "host"
        ? existingTx.callerId
        : callerId || existingTx?.callerId || null;

    if (lookupCallerId) {
      if (mongoose.isValidObjectId(lookupCallerId)) {
        callerUser = await User.findById(lookupCallerId);
      }
      if (!callerUser) {
        callerUser = await User.findOne({
          $or: [
            { email: String(lookupCallerId).toLowerCase().trim() },
            { nickname: String(lookupCallerId).trim() },
          ],
        });
      }
    }

    const resolvedCallerId = callerUser
      ? String(callerUser._id)
      : String(lookupCallerId || "client");
    const resolvedCallerName =
      callerUser?.nickname ||
      callerUser?.name ||
      existingTx?.callerName ||
      callerName ||
      "Client";

    // Stop and drain any active socket heartbeat timer / in-flight tick BEFORE reading & locking CallTransaction
    await req.app?.get?.("signaling")?.stopActiveCallSession?.(effectiveCallId);

    // Acquire atomic `isSettled: { $ne: true } -> true` lock FIRST
    const now = new Date();
    const preLockDoc = await CallTransaction.findOneAndUpdate(
      { callId: effectiveCallId, isSettled: { $ne: true } },
      {
        $set: {
          isSettled: true,
          settledBy: "rest",
          settledAt: now,
          status: "completed",
          endTime: now,
        },
      },
      { new: false }
    );

    if (!preLockDoc) {
      const existing = await CallTransaction.findOne({ callId: effectiveCallId });
      if (existing) {
        return res.json({
          success: true,
          alreadySettled: true,
          message: "Call session already settled and recorded.",
          billing: buildBillingView(existing),
          transaction: existing,
          hostEarnings: existing.hostEarningsRupees,
        });
      }

      if (!isAdminRequester) {
        return res.status(404).json({
          success: false,
          code: "CALL_SESSION_NOT_FOUND",
          message: "No active server call session found for this callId.",
        });
      }

      try {
        await CallTransaction.create({
          callId: effectiveCallId,
          callerId: resolvedCallerId,
          callerName: resolvedCallerName,
          hostId: String(host._id),
          hostName: host.name,
          callType: normalizedCallType,
          durationSeconds: parsedDuration,
          isSettled: true,
          settledBy: "rest",
          settledAt: now,
          status: "completed",
          startTime: now,
          endTime: now,
        });
      } catch (createErr) {
        if (createErr?.code === 11000) {
          const raceTx = await CallTransaction.findOne({ callId: effectiveCallId });
          return res.json({
            success: true,
            alreadySettled: true,
            message: "Call session already settled and recorded.",
            billing: buildBillingView(raceTx),
            transaction: raceTx,
            hostEarnings: raceTx?.hostEarningsRupees ?? 0,
          });
        }
        throw createErr;
      }
    }

    const alreadyDeducted = preLockDoc ? Number(preLockDoc.coinsDeducted) || 0 : 0;
    const alreadyRewardCoins = preLockDoc ? Number(preLockDoc.rewardCoinsDeducted) || 0 : 0;

    const alreadyNetINR = preLockDoc
      ? round2(Math.max(0, Number(preLockDoc.netBilledRupees) || 0))
      : 0;
    const alreadyRewardNetINR = preLockDoc
      ? round2(Math.min(alreadyNetINR, Math.max(0, Number(preLockDoc.rewardNetBilledRupees) || 0)))
      : 0;
    const alreadyPaidNetINR =
      preLockDoc &&
      preLockDoc.paidNetBilledRupees !== undefined &&
      preLockDoc.paidNetBilledRupees !== null &&
      (preLockDoc.paidNetBilledRupees > 0 || alreadyRewardNetINR > 0)
        ? round2(Math.max(0, Number(preLockDoc.paidNetBilledRupees) || 0))
        : round2(Math.max(0, alreadyNetINR - alreadyRewardNetINR));

    const alreadyPaidCoins =
      preLockDoc &&
      preLockDoc.paidCoinsDeducted !== undefined &&
      preLockDoc.paidCoinsDeducted !== null &&
      (preLockDoc.paidCoinsDeducted > 0 || alreadyRewardCoins > 0 || alreadyPaidNetINR <= 0)
        ? Number(preLockDoc.paidCoinsDeducted) || 0
        : Math.max(0, alreadyDeducted - alreadyRewardCoins);

    let serverElapsedSeconds = parsedDuration;
    if (preLockDoc && !isAdminRequester) {
      const rawStart = preLockDoc.startTime || preLockDoc.createdAt;
      const startMs = rawStart ? new Date(rawStart).getTime() : now.getTime();
      serverElapsedSeconds = Number.isFinite(startMs)
        ? Math.max(1, Math.floor((now.getTime() - startMs) / 1000))
        : 1;
      authoritativeDurationSeconds = Math.min(
        Math.max(1, parsedDuration || serverElapsedSeconds),
        serverElapsedSeconds + 5
      );
    }

    const ratePerMin =
      effectiveCustomRate ?? getCallCoinsForMinute(normalizedCallType, 1);
    const billableSeconds =
      preLockDoc && !isAdminRequester
        ? Math.max(1, serverElapsedSeconds)
        : Math.max(0, Math.floor(parsedDuration));
    const expectedCoins = getCallCoinsForSeconds(normalizedCallType, billableSeconds, ratePerMin);
    const remainingCoinsToDeduct = Math.max(0, expectedCoins - alreadyDeducted);

    let extraCoins = 0;
    let extraPaidCoins = 0;
    let extraRewardCoins = 0;
    let extraPaidNetINR = 0;
    let extraRewardNetINR = 0;
    let callerRemainingBalance = callerUser?.coinBalance ?? null;

    if (callerUser && remainingCoinsToDeduct > 0) {
      const deduction = await deductUserCoinsAndNetValue(
        callerUser._id,
        remainingCoinsToDeduct,
        { allowPartial: true }
      );
      extraCoins = deduction.coinsDeducted || 0;
      extraPaidCoins = deduction.paidCoinsDeducted || 0;
      extraRewardCoins = deduction.rewardCoinsDeducted || 0;
      extraPaidNetINR = deduction.paidNetSpentINR || 0;
      extraRewardNetINR = deduction.rewardNetSpentINR || 0;
      callerRemainingBalance = deduction.currentBalance;
    } else if (callerUser) {
      const freshUser = await User.findById(callerUser._id).select("coinBalance").lean();
      callerRemainingBalance = freshUser?.coinBalance ?? callerUser.coinBalance;
    }

    const finalCoins = alreadyDeducted + extraCoins;
    const finalPaidCoins = alreadyPaidCoins + extraPaidCoins;
    const finalRewardCoins = alreadyRewardCoins + extraRewardCoins;
    const finalPaidNetINR = round2(alreadyPaidNetINR + extraPaidNetINR);
    const finalRewardNetINR = round2(alreadyRewardNetINR + extraRewardNetINR);

    const finalBilledSeconds =
      finalCoins > 0
        ? Math.max(1, Number(preLockDoc?.billedSeconds) || 0, billableSeconds)
        : 0;
    const finalBilledMinutes = Number((finalBilledSeconds / 60).toFixed(2));

    const split = calculateCombinedCallSplit({
      paidNetSpentINR: finalPaidNetINR,
      rewardNetSpentINR: finalRewardNetINR,
    });
    const effectiveCoinRateINR =
      finalCoins > 0 ? Number((split.netSpentINR / finalCoins).toFixed(6)) : 0;

    const transaction = await CallTransaction.findOneAndUpdate(
      { callId: effectiveCallId },
      {
        $set: {
          callerId: resolvedCallerId,
          callerName: resolvedCallerName,
          hostId: String(host._id),
          hostName: host.name,
          callType: normalizedCallType,
          durationSeconds: authoritativeDurationSeconds,
          billedSeconds: finalBilledSeconds,
          billedMinutes: finalBilledMinutes,
          billingMode: "per-second",
          coinsDeducted: finalCoins,
          paidCoinsDeducted: finalPaidCoins,
          rewardCoinsDeducted: finalRewardCoins,
          paidNetBilledRupees: split.paidNetSpentINR,
          rewardNetBilledRupees: split.rewardNetSpentINR,
          netBilledRupees: split.netSpentINR,
          totalBilledRupees: split.netSpentINR,
          effectiveCoinRateINR,
          hostEarningsRupees: split.hostEarningsRupees,
          adminCommissionRupees: split.adminCommissionRupees,
          rewardsRupees: split.rewardsRupees,
          gatewayRupees: 0,
          status: "completed",
          isSettled: true,
          settledBy: "rest",
          settledAt: now,
          endTime: now,
          lastHeartbeat: now,
        },
      },
      { new: true }
    );

    // Idempotent host credit guarded by hostCredited flag
    let updatedHost = null;
    const hostCreditClaim = await CallTransaction.findOneAndUpdate(
      { _id: transaction._id, hostCredited: { $ne: true } },
      { $set: { hostCredited: true } },
      { new: true }
    );
    if (hostCreditClaim) {
      updatedHost = await Host.findByIdAndUpdate(
        host._id,
        [
          {
            $set: {
              isBusy: false,
              currentCallWith: null,
              earningsTotal: {
                $round: [
                  { $add: [{ $ifNull: ["$earningsTotal", 0] }, split.hostEarningsRupees] },
                  2,
                ],
              },
              earningsPending: {
                $round: [
                  { $add: [{ $ifNull: ["$earningsPending", 0] }, split.hostEarningsRupees] },
                  2,
                ],
              },
            },
          },
        ],
        { new: true, updatePipeline: true }
      );
    } else {
      updatedHost = await Host.findByIdAndUpdate(
        host._id,
        { $set: { isBusy: false, currentCallWith: null } },
        { new: true }
      );
    }

    const ledgerCreditClaim = await CallTransaction.findOneAndUpdate(
      { _id: transaction._id, ledgerCredited: { $ne: true } },
      { $set: { ledgerCredited: true } },
      { new: true }
    );
    if (ledgerCreditClaim) {
      await creditLedgerFromCall({
        hostEarningsRupees: split.hostEarningsRupees,
        adminCommissionRupees: split.adminCommissionRupees,
        rewardsRupees: split.rewardsRupees,
      });
    }

    let reward = null;
    if (
      finalBilledSeconds >= 60 &&
      finalPaidCoins > 0 &&
      split.paidNetSpentINR > 0 &&
      callerUser?._id &&
      !preLockDoc?.rewardIssued
    ) {
      reward = await createCappedCallReward({
        userId: callerUser._id,
        callId: effectiveCallId,
        hostName: host.name,
        billedMinutes: finalBilledMinutes,
        billedSeconds: finalBilledSeconds,
        coinsDeducted: finalCoins,
        paidCoinsDeducted: finalPaidCoins,
        paidNetSpentINR: split.paidNetSpentINR,
      }).catch((err) => {
        console.error("[recordCallEnd] Reward creation error:", err.message);
        return null;
      });
      if (reward) {
        await CallTransaction.updateOne(
          { _id: transaction._id },
          { $set: { rewardIssued: true } }
        ).catch(() => {});
        transaction.rewardIssued = true;
      }
    }

    const io = req.app?.get?.("io");
    if (io) {
      if (updatedHost) {
        io.emit("host:status-changed", {
          userId: String(updatedHost._id),
          hostId: String(updatedHost._id),
          isBusy: false,
          online: updatedHost.online,
          isOnline: updatedHost.isOnline,
        });
      }
      const settledPayload = {
        callId: effectiveCallId,
        durationSeconds: authoritativeDurationSeconds,
        billedSeconds: finalBilledSeconds,
        billedMinutes: finalBilledMinutes,
        billingMode: "per-second",
        coinsDeducted: finalCoins,
        paidCoinsDeducted: finalPaidCoins,
        rewardCoinsDeducted: finalRewardCoins,
        paidNetBilledRupees: split.paidNetSpentINR,
        rewardNetBilledRupees: split.rewardNetSpentINR,
        netBilledRupees: split.netSpentINR,
        hostEarningsRupees: split.hostEarningsRupees,
        adminCommissionRupees: split.adminCommissionRupees,
        rewardsRupees: split.rewardsRupees,
        callerRemainingBalance,
        hostWalletBalance: updatedHost?.earningsPending ?? null,
        rewardCreated: Boolean(reward),
        reward,
      };
      if (callerUser?._id) {
        io.to(`user:${callerUser._id}`).emit("call:settled", settledPayload);
      }
      io.to(`user:${host._id}`).emit("call:settled", settledPayload);
    }

    return res.json({
      success: true,
      billing: buildBillingView(transaction),
      transaction,
      hostEarnings: split.hostEarningsRupees,
      reward,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Host Cashout / Instant Withdrawal Request (100% Backend-Authoritative Cashfree Payouts V2)
 */
export const requestWithdrawal = async (req, res, next) => {
  try {
    const hostId = req.params.hostId || req.hostUser?._id || req.hostUser?.id || req.user?._id || req.user?.id;
    const { amount, paymentMethod = "", accountDetails = null, upiId = "" } = req.body;

    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findById(hostId);
    }
    if (!host) {
      host = await Host.findOne({ $or: [{ phone: hostId }, { name: hostId }] });
    }

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    const result = await initiateHostWithdrawal({
      host,
      amount,
      paymentMethod,
      accountDetails,
      upiId,
      io: req.app?.get?.("io"),
      req,
    });

    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
};

/**
 * Get Host Payout History
 */
export const getPayouts = async (req, res, next) => {
  try {
    const hostId = req.params.hostId || req.hostUser?._id || req.user?._id;
    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findById(hostId);
    }
    if (!host) {
      host = await Host.findOne({ $or: [{ phone: hostId }, { name: hostId }] });
    }

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    const startOfToday = getIstStartOfToday();
    const [payouts, ledger, todayAgg] = await Promise.all([
      Payout.find({ recipientType: "host", hostId: host._id }).sort({ createdAt: -1 }),
      getMainLedger(),
      Payout.aggregate([
        {
          $match: {
            recipientType: "host",
            hostId: host._id,
            status: { $in: ["processing", "completed"] },
            createdAt: { $gte: startOfToday },
          },
        },
        {
          $group: {
            _id: null,
            totalToday: { $sum: "$amount" },
          },
        },
      ]),
    ]);

    return res.json({
      success: true,
      payouts,
      payoutMinAmount: getPayoutMinAmount(),
      dailyAutoLimitINR: getPayoutDailyAutoLimit(),
      todayWithdrawnINR: round2(Number(todayAgg?.[0]?.totalToday) || 0),
      autoPayoutsPaused: Boolean(ledger?.autoPayoutsPaused),
      autoPayoutsPausedReason: ledger?.autoPayoutsPausedReason || "",
      preferredPayoutMethod:
        host.preferredPayoutMethod ||
        (host.bankDetails?.accountNumber ? "bank" : host.upiId ? "upi" : ""),
    });
  } catch (error) {
    next(error);
  }
};

export default {
  verifyInvite,
  joinHostWithInvite,
  getHostDashboard,
  getHosts,
  getHost,
  login,
  logout,
  registerHost,
  updateHostProfile,
  updateStatus,
  recordCallEnd,
  requestWithdrawal,
  getPayouts,
};
