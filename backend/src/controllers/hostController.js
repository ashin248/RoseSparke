import crypto from "crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { Host } from "../models/Host.js";
import { HostInvite } from "../models/HostInvite.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { User } from "../models/User.js";
import { Payout } from "../models/Payout.js";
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
import { generateToken, verifyToken } from "../utils/tokenGenerator.js";
import { decryptInviteToken } from "../utils/cryptoHelper.js";
import {
  isSafeImageUrl,
  isValidPhoneNumber,
  maskBankAccount,
  phonesMatch,
} from "../utils/validationHelper.js";

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;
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

const normalizeServiceFields = (servicePreference, serviceType) => {
  const raw = String(servicePreference ?? serviceType ?? "Both").trim().toLowerCase();
  if (raw.includes("both") || (raw.includes("audio") && raw.includes("video"))) {
    return { servicePreference: "Both", serviceType: "both" };
  }
  if (raw.includes("audio") || raw.includes("voice")) {
    return { servicePreference: "Audio Call", serviceType: "audio" };
  }
  if (raw.includes("video")) {
    return { servicePreference: "Video Call", serviceType: "video" };
  }
  return { servicePreference: "Both", serviceType: "both" };
};

const getIstStartOfToday = () => {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const shifted = new Date(Date.now() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0, 0) -
      IST_OFFSET_MS
  );
};

export const getHostLoginStatus = (req, res) => {
  return res.json({
    success: true,
    message: "Host Login Portal Ready. Submit POST with identifier (phone or name) and password (PIN).",
    authMethod: "POST",
  });
};

export const verifyInvite = async (req, res, next) => {
  try {
    const token = req.query.invite || req.query.token || req.body?.token;
    if (!token) {
      return res.status(400).json({
        success: false,
        message: "Invite token is required. Pass ?invite=<token> or in request body.",
      });
    }

    // 1. Check in database HostInvite collection
    const invite = await HostInvite.findOne({ token });
    if (!invite) {
      // 2. Cryptographic AES-256 fallback decryption
      const dec = decryptInviteToken(token);
      if (dec.success && dec.payload) {
        if (dec.payload.expires_at && Date.now() > Number(dec.payload.expires_at)) {
          return res.status(400).json({ success: false, message: "This invitation link has expired." });
        }
        return res.json({
          success: true,
          valid: true,
          invite: {
            phone: dec.payload.phone,
            name: dec.payload.name,
            validity: dec.payload.validity || "24h",
            expiresAt: new Date(dec.payload.expires_at),
          },
        });
      }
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
    const { token, name, phone, pin, languages, age, bio, avatar, image, upiId, bankDetails, gpayNumber, bankAccount, ifsc } = req.body;
    const inviteToken = token || req.query.invite || req.query.token;

    if (!inviteToken) {
      return res.status(400).json({
        success: false,
        message: "A valid invitation token is required to join as host.",
      });
    }

    let invite = null;
    let invitePhone = "";
    let inviteName = "";
    let invitePin = "";
    let inviteValidity = "24h";
    let inviteExpiresAt = null;

    invite = await HostInvite.findOne({ token: inviteToken }).select("+pin");
    if (invite) {
      if (invite.isRevoked) {
        return res.status(400).json({ success: false, message: "This invitation link has been revoked." });
      }
      if (invite.isUsed) {
        return res.status(400).json({ success: false, message: "This invitation link has already been used." });
      }
      if (invite.expiresAt && new Date() > invite.expiresAt) {
        return res.status(400).json({ success: false, message: "This invitation link has expired." });
      }
      invitePhone = invite.phone;
      inviteName = invite.name;
      invitePin = invite.pin;
      inviteValidity = invite.validity || "24h";
      inviteExpiresAt = invite.expiresAt || null;
    } else {
      const dec = decryptInviteToken(inviteToken);
      if (!dec.success || !dec.payload) {
        return res.status(400).json({
          success: false,
          message: "Invalid or unrecognized invite token.",
        });
      }
      if (dec.payload.expires_at && Date.now() > Number(dec.payload.expires_at)) {
        return res.status(400).json({
          success: false,
          message: "This invitation link has expired.",
        });
      }
      invitePhone = dec.payload.phone;
      inviteName = dec.payload.name;
      invitePin = dec.payload.pin;
      inviteValidity = dec.payload.validity || "24h";
      inviteExpiresAt = dec.payload.expires_at ? new Date(Number(dec.payload.expires_at)) : new Date(Date.now() + 24 * 60 * 60 * 1000);
    }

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
    if (!cleanPhone) {
      return res.status(400).json({ success: false, message: "Phone number is required to join as host." });
    }

    const cleanName = String(name || inviteName || "Host").trim();
    const suppliedPin = pin !== undefined && pin !== null ? String(pin).trim() : "";
    const rawInvitePin = invitePin !== undefined && invitePin !== null ? String(invitePin).trim() : "";

    let hashedPin = null;
    if (suppliedPin) {
      if (suppliedPin.length < 4) {
        return res.status(400).json({
          success: false,
          message: "Security PIN must be at least 4 characters.",
        });
      }
      hashedPin = await hashPin(suppliedPin);
    } else if (rawInvitePin) {
      if (isBcryptHash(rawInvitePin)) {
        hashedPin = rawInvitePin;
      } else if (rawInvitePin.length >= 4) {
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

    // Check if phone already registered
    const digitsOnly = cleanPhone.replace(/\D/g, "");
    const last10 = digitsOnly.slice(-10);
    const existing = await Host.findOne({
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

    // Atomically lock/consume the invite BEFORE creating the host to block concurrent replays
    let consumedInviteDoc = null;
    if (invite) {
      consumedInviteDoc = await HostInvite.findOneAndUpdate(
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
    } else {
      try {
        consumedInviteDoc = await HostInvite.create({
          phone: cleanPhone,
          name: cleanName,
          token: String(inviteToken),
          validity: inviteValidity,
          expiresAt: inviteExpiresAt,
          isUsed: true,
          usedAt: new Date(),
        });
      } catch (claimErr) {
        if (claimErr?.code === 11000) {
          return res.status(400).json({
            success: false,
            message: "This invitation link has already been used.",
          });
        }
        throw claimErr;
      }
    }

    let host;
    try {
      host = await Host.create({
        name: cleanName,
        phone: cleanPhone,
        pin: hashedPin,
        languages: Array.isArray(languages) && languages.length > 0 ? languages : ["English", "Hindi"],
        servicePreference: serviceFields.servicePreference,
        serviceType: serviceFields.serviceType,
        age: Number(age) || 23,
        bio: bio || `Verified creator fluent in ${(languages || ["English", "Hindi"]).join(", ")}.`,
        avatar: resolvedPhoto,
        image: resolvedPhoto,
        upiId: upiId || gpayNumber || "",
        bankDetails: bankDetails || {
          accountNumber: bankAccount || "",
          ifsc: ifsc ? ifsc.toUpperCase() : "",
          accountName: cleanName,
        },
        status: "active",
        isOnline: false,
        online: false,
      });
    } catch (createErr) {
      if (invite && consumedInviteDoc) {
        await HostInvite.findByIdAndUpdate(consumedInviteDoc._id, {
          $set: { isUsed: false },
          $unset: { usedAt: "" },
        }).catch(() => {});
      } else if (!invite && consumedInviteDoc) {
        await HostInvite.findByIdAndDelete(consumedInviteDoc._id).catch(() => {});
      }
      throw createErr;
    }

    if (consumedInviteDoc) {
      consumedInviteDoc.createdHostId = host._id;
      await consumedInviteDoc.save().catch(() => {});
    }

    const authToken = generateToken({
      id: host._id,
      role: "host",
      phone: host.phone,
      tokenVersion: host.tokenVersion || 0,
    });

    res.cookie("rosesparke_token", authToken, {
      ...getCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.cookie("rosesparke_host_token", authToken, {
      ...getCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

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
        gpayNumber: host.gpayNumber,
        bankAccount: host.bankAccount,
        ifsc: host.ifsc,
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
        createdAt: { $gte: startOfToday },
        status: { $in: ["completed", "interrupted"] },
        $or: [{ isSettled: true }, { isSettled: { $exists: false } }],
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
        bankAccountLast4: host.bankDetails?.accountNumber
          ? String(host.bankDetails.accountNumber).slice(-4)
          : "",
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
    const callerId = extractOptionalCallerId(req);
    const projection = callerId
      ? `${PUBLIC_HOST_PROJECTION} +blockedUserIds`
      : PUBLIC_HOST_PROJECTION;

    let host = null;
    if (mongoose.isValidObjectId(hostId)) {
      host = await Host.findOne({ _id: hostId, isDeleted: { $ne: true } }).select(projection);
    }
    if (!host) {
      host = await Host.findOne({
        isDeleted: { $ne: true },
        $or: [{ phone: hostId }, { name: hostId }],
      }).select(projection);
    }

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

    const digitsOnly = cleanId.replace(/\D/g, "");
    const last10 = digitsOnly.slice(-10);

    const orConditions = [{ phone: cleanId }, { name: cleanId }];
    if (last10.length >= 10) {
      orConditions.push({ phone: { $regex: last10 + "$" } });
    }

    const host = await Host.findOne({ $or: orConditions }).select("+pin");

    if (!host) {
      return res.status(404).json({ success: false, message: "Host account not found." });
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
      tokenVersion: host.tokenVersion || 0,
    });

    res.cookie("rosesparke_token", token, {
      ...getCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.cookie("rosesparke_host_token", token, {
      ...getCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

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
            isOnline: false,
            online: false,
            isBusy: false,
            currentCallWith: null,
            lastOnlineAt: new Date(),
          });
          const io = req.app?.get?.("io");
          io?.emit?.("host:status-changed", {
            userId: String(decoded.id),
            hostId: String(decoded.id),
            online: false,
            isOnline: false,
            isBusy: false,
          });
        }
      } catch {
        // Best-effort offline sync on logout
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
    const { name, phone, pin, languages, servicePreference, serviceType, age, bio, avatar, image, upiId, gpayNumber, bankDetails, bankAccount, ifsc } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: "Name and phone are required." });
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
    if (!cleanPin || cleanPin.length < 4) {
      return res.status(400).json({
        success: false,
        message: "A valid security PIN (at least 4 characters) is required.",
      });
    }
    const hashedPin = await hashPin(cleanPin);

    const cleanPhone = String(phone).trim();
    const digitsOnly = cleanPhone.replace(/\D/g, "");
    const last10 = digitsOnly.slice(-10);

    const existing = await Host.findOne({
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

    const host = await Host.create({
      name: String(name).trim(),
      phone: cleanPhone,
      pin: hashedPin,
      languages: Array.isArray(languages) && languages.length > 0 ? languages : ["English", "Hindi"],
      servicePreference: serviceFields.servicePreference,
      serviceType: serviceFields.serviceType,
      age: Number(age) || 23,
      bio: bio || "Hey! Let's vibe together ✨",
      avatar: resolvedPhoto,
      image: resolvedPhoto,
      upiId: upiId || gpayNumber || "",
      bankDetails: bankDetails || {
        accountNumber: bankAccount || "",
        ifsc: ifsc ? ifsc.toUpperCase() : "",
        accountName: String(name).trim(),
      },
      status: "active",
      isOnline: false,
      online: false,
    });

    const token = generateToken({
      id: host._id,
      role: "host",
      phone: host.phone,
      tokenVersion: host.tokenVersion || 0,
    });

    if (!req.admin && req.userRole !== "admin") {
      res.cookie("rosesparke_token", token, {
        ...getCookieOptions(),
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.cookie("rosesparke_host_token", token, {
        ...getCookieOptions(),
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
    }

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
      upiId,
      gpayNumber,
      bankDetails,
      bankAccount,
      ifsc,
      preferredPayoutMethod,
    } = req.body;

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

    if (name !== undefined) host.name = String(name).trim() || host.name;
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
    if (bio !== undefined) host.bio = String(bio);
    if (languages !== undefined && Array.isArray(languages)) host.languages = languages;
    if (servicePreference !== undefined || serviceType !== undefined) {
      const serviceFields = normalizeServiceFields(servicePreference, serviceType);
      host.servicePreference = serviceFields.servicePreference;
      host.serviceType = serviceFields.serviceType;
    }
    let pinUpdated = false;
    if (pin !== undefined && pin !== null && String(pin).trim() !== "") {
      const cleanPin = String(pin).trim();
      if (cleanPin.length < 4) {
        return res.status(400).json({
          success: false,
          message: "Security PIN must be at least 4 characters.",
        });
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
      const rawAccountInput =
        bankAccount !== undefined
          ? String(bankAccount).trim()
          : bankDetails?.accountNumber !== undefined
          ? String(bankDetails.accountNumber).trim()
          : String(host.bankDetails.accountNumber || "").trim();
      const maskedCurrent = maskBankAccount(host.bankDetails.accountNumber);
      const nextAccount =
        host.bankDetails.accountNumber &&
        (rawAccountInput === maskedCurrent || rawAccountInput.includes("•"))
          ? String(host.bankDetails.accountNumber || "").trim()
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
        nextAccount !== String(host.bankDetails.accountNumber || "").trim() ||
        nextIfsc !== String(host.bankDetails.ifsc || "").trim().toUpperCase()
      ) {
        payoutDetailsChanged = true;
      }

      host.bankDetails.accountNumber = nextAccount;
      host.bankDetails.ifsc = nextIfsc;

      const incomingAccName =
        req.body.bankAccountName ?? req.body.accountName ?? bankDetails?.accountName;
      if (incomingAccName !== undefined) {
        host.bankDetails.accountName = String(incomingAccName).trim();
        payoutDetailsChanged = true;
      }
      if (bankDetails?.bankName !== undefined) {
        host.bankDetails.bankName = String(bankDetails.bankName).trim();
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

    if (pinUpdated && req.userRole === "host") {
      const refreshedToken = generateToken({
        id: host._id,
        role: "host",
        phone: host.phone,
        tokenVersion: host.tokenVersion || 0,
      });
      res.cookie("rosesparke_token", refreshedToken, {
        ...getCookieOptions(),
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.cookie("rosesparke_host_token", refreshedToken, {
        ...getCookieOptions(),
        maxAge: 7 * 24 * 60 * 60 * 1000,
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
      host = await Host.findById(hostId);
    }
    if (!host) {
      host = await Host.findOne({ $or: [{ phone: hostId }, { name: hostId }] });
    }

    if (!host) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }

    if (online !== undefined || isOnline !== undefined) {
      const val = isOnline !== undefined ? Boolean(isOnline) : Boolean(online);
      host.isOnline = val;
      host.online = val;
      if (val) host.lastOnlineAt = new Date();
    }
    if (isBusy !== undefined) host.isBusy = Boolean(isBusy);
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
    }
    if (servicePreference !== undefined || serviceType !== undefined) {
      const serviceFields = normalizeServiceFields(servicePreference, serviceType);
      host.servicePreference = serviceFields.servicePreference;
      host.serviceType = serviceFields.serviceType;
    }

    await host.save();

    if (
      online !== undefined ||
      isOnline !== undefined ||
      isBusy !== undefined ||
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
        servicePreference: host.servicePreference,
        serviceType: host.serviceType,
      });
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

    // Exclusive lock holder from this point onward — immediately stop any active socket heartbeat timer
    req.app?.get?.("signaling")?.stopActiveCallSession?.(effectiveCallId);

    const alreadyDeducted = preLockDoc ? Number(preLockDoc.coinsDeducted) || 0 : 0;
    const alreadyRewardCoins = preLockDoc ? Number(preLockDoc.rewardCoinsDeducted) || 0 : 0;
    const alreadyPaidCoins =
      preLockDoc && preLockDoc.paidCoinsDeducted !== undefined && preLockDoc.paidCoinsDeducted !== null
        ? Number(preLockDoc.paidCoinsDeducted) || 0
        : Math.max(0, alreadyDeducted - alreadyRewardCoins);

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

    const updatedHost = await Host.findByIdAndUpdate(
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

    await creditLedgerFromCall({
      hostEarningsRupees: split.hostEarningsRupees,
      adminCommissionRupees: split.adminCommissionRupees,
      rewardsRupees: split.rewardsRupees,
    });

    let reward = null;
    if (finalBilledSeconds >= 60 && callerUser?._id && !preLockDoc?.rewardIssued) {
      reward = await createCappedCallReward({
        userId: callerUser._id,
        callId: effectiveCallId,
        hostName: host.name,
        billedMinutes: finalBilledMinutes,
        billedSeconds: finalBilledSeconds,
        coinsDeducted: finalCoins,
      }).catch((err) => {
        console.error("[recordCallEnd] Reward creation error:", err.message);
        return null;
      });
      await CallTransaction.updateOne(
        { _id: transaction._id },
        { $set: { rewardIssued: true } }
      ).catch(() => {});
      transaction.rewardIssued = true;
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
  getHostLoginStatus,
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
