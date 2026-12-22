import crypto from "crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { PaymentOrder } from "../models/PaymentOrder.js";
import { Report } from "../models/Report.js";
import { HostInvite } from "../models/HostInvite.js";
import { AuditLog } from "../models/AuditLog.js";
import { Admin } from "../models/Admin.js";
import { Payout } from "../models/Payout.js";
import {
  PlatformLedger,
  getMainLedger,
  computeAdminWithdrawableINR,
  reserveRewardFundINR,
  refundRewardFundINR,
  recordManualOfflineDepositInLedger,
} from "../models/PlatformLedger.js";
import {
  callPricing,
  getSplitConfig,
  COIN_TO_INR_RATIO,
  round2,
} from "../config/pricing.js";
import {
  getHostPayoutMinConfig,
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
  estimateCashfreePayoutFeeINR,
  computeMaxAdminWithdrawableAfterFee,
  isValidIfsc,
  isValidBankAccount,
  isValidUpiVpa,
} from "../config/cashfreePayout.js";
import {
  getResolvedAdminPayoutAccount,
  updateAdminPayoutSettings,
  initiateAdminWithdrawal,
  triggerPendingHostPayout,
  retryFailedPayout,
  completePayoutAtomically,
  refundPayoutAtomically,
  syncSinglePayoutStatusWithCashfree,
  reconcileStuckProcessingPayouts,
} from "../services/payoutService.js";
import {
  generateEncryptedInviteToken,
  decryptBankAccount,
} from "../utils/cryptoHelper.js";
import {
  generateToken,
  verifyToken,
  parseJwtExpiryMs,
  MIN_ADMIN_PASSWORD_LENGTH,
  isWeakAdminPassword,
} from "../utils/tokenGenerator.js";
import {
  DEFAULT_CLIENT_AVATAR,
  USER_CODE_REGEX,
  isSafeImageUrl,
  isValidPhoneNumber,
  maskBankAccount,
  parseStrictBoolean,
} from "../utils/validationHelper.js";
import { getAuthCookieOptions } from "../utils/cookieConfig.js";

const DUMMY_ADMIN_BCRYPT_HASH =
  "$2a$10$CwTycUXWue0Thq9StjUM0uJ8uX2P2jL3p3X9nH6z0Y8w2M4r1Q5mG";

const getAdminActorIdentity = (req) =>
  String(
    req?.admin?._id ||
      req?.admin?.id ||
      req?.admin?.username ||
      req?.user?.id ||
      req?.user?._id ||
      "admin"
  );

const sanitizeAdminClientPayload = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === "function" ? doc.toJSON() : { ...doc };
  delete obj.email;
  delete obj.password;
  delete obj.tokenVersion;
  delete obj.nicknameLower;
  if (obj.role !== "admin") {
    obj.avatar = DEFAULT_CLIENT_AVATAR;
  }
  return obj;
};

const getCookieOptions = () => getAuthCookieOptions();

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;
const isBcryptHash = (value) => typeof value === "string" && BCRYPT_HASH_REGEX.test(value);

const INVITE_VALIDITY_MS = {
  "24h": 24 * 60 * 60 * 1000,
  "48h": 48 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  onetime: 24 * 60 * 60 * 1000,
};

const normalizeInviteValidity = (validity) => {
  const key = String(validity || "24h").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(INVITE_VALIDITY_MS, key) ? key : "24h";
};

const computeInviteExpiresAt = (validity) => {
  const key = normalizeInviteValidity(validity);
  return new Date(Date.now() + INVITE_VALIDITY_MS[key]);
};

const getBootstrapAdminCredentials = async () => {
  const envUser = String(process.env.ADMIN_DEFAULT_USERNAME || "admin")
    .toLowerCase()
    .trim();
  const explicitEnvPass = String(process.env.ADMIN_DEFAULT_PASSWORD || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (explicitEnvPass) {
    if (isProd && isWeakAdminPassword(explicitEnvPass)) {
      return { username: envUser, password: null };
    }
    return { username: envUser, password: explicitEnvPass };
  }
  if (!isProd) {
    const existingCount = await Admin.countDocuments();
    if (existingCount === 0) {
      return { username: envUser, password: "123" };
    }
  }
  return { username: envUser, password: null };
};

export const getAdminLoginStatus = (req, res) => {
  return res.json({
    success: true,
    message: "Admin Login Portal Ready. Submit POST with credentials.",
    authMethod: "POST",
  });
};

export const adminLogin = async (req, res, next) => {
  try {
    const { username, password } = req.body;
    const cleanUser =
      (typeof username === "string" ? username : "admin").trim().toLowerCase() || "admin";
    const cleanPass = typeof password === "string" ? password.trim() : "";

    if (!cleanPass || cleanPass.length > 128) {
      return res.status(401).json({
        success: false,
        message: "Invalid administrator credentials.",
      });
    }

    let adminDoc = await Admin.findOne({ username: cleanUser }).select("+password +tokenVersion");
    let isMatch = false;

    if (adminDoc) {
      if (isBcryptHash(adminDoc.password)) {
        isMatch = await bcrypt.compare(cleanPass, adminDoc.password);
      } else {
        isMatch = adminDoc.password === cleanPass;
        if (isMatch) {
          adminDoc.password = await bcrypt.hash(cleanPass, 10);
        }
      }
    } else {
      const bootstrap = await getBootstrapAdminCredentials();
      if (
        bootstrap.password &&
        cleanUser === bootstrap.username &&
        cleanPass === bootstrap.password
      ) {
        isMatch = true;
      } else {
        await bcrypt.compare(cleanPass, DUMMY_ADMIN_BCRYPT_HASH).catch(() => {});
      }
    }

    if (!isMatch) {
      await AuditLog.create({
        userId: cleanUser,
        userRole: "admin",
        action: "ADMIN_LOGIN_FAILED",
        ipAddress: req.ip || "Unknown",
        userAgent: req.headers?.["user-agent"] || "Admin Portal",
        details: { username: cleanUser },
      }).catch(() => {});

      return res.status(401).json({
        success: false,
        message: "Invalid administrator credentials.",
      });
    }

    if (!adminDoc) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(cleanPass, salt);
      adminDoc = await Admin.create({
        username: cleanUser,
        password: hashedPassword,
        role: "admin",
      });
    } else {
      adminDoc.lastLogin = new Date();
      await adminDoc.save();
    }

    const token = generateToken({
      id: adminDoc._id,
      role: "admin",
      username: adminDoc.username,
      tokenVersion: Number(adminDoc.tokenVersion) || 0,
    });

    const cookieMaxAge = parseJwtExpiryMs();
    res.cookie("rosesparke_admin_token", token, {
      ...getCookieOptions(),
      maxAge: cookieMaxAge,
    });

    await AuditLog.create({
      userId: String(adminDoc._id),
      userRole: "admin",
      action: "ADMIN_LOGIN_SUCCESS",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: { username: adminDoc.username },
    }).catch(() => {});

    return res.json({
      success: true,
      message: "Admin authentication successful.",
      token,
      admin: {
        id: adminDoc._id,
        username: adminDoc.username,
        name: adminDoc.username === "admin" ? "Administrator" : adminDoc.username,
        role: adminDoc.role,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const adminLogout = async (req, res) => {
  try {
    let token = req.cookies?.rosesparke_admin_token;
    if (!token && req.headers?.authorization?.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }
    if (token) {
      const decoded = verifyToken(token);
      if (decoded?.role === "admin" && mongoose.isValidObjectId(decoded.id)) {
        await Admin.findByIdAndUpdate(decoded.id, { $inc: { tokenVersion: 1 } }).catch(() => {});
        disconnectUserSocketsSafe(req, decoded.id, "logout", "Admin session signed out.");
        await AuditLog.create({
          userId: String(decoded.id),
          userRole: "admin",
          action: "ADMIN_LOGOUT",
          ipAddress: req.ip || "Unknown",
          userAgent: req.headers?.["user-agent"] || "Admin Portal",
          details: { username: decoded.username || null },
        }).catch(() => {});
      }
    }
  } catch {
    // Best-effort token revocation on logout
  }

  const opts = getCookieOptions();
  res.clearCookie("rosesparke_admin_token", opts);
  res.clearCookie("rosesparke_token", opts);
  return res.json({
    success: true,
    message: "Admin logged out successfully.",
  });
};

export const adminChangePassword = async (req, res, next) => {
  try {
    if (!req.admin && req.userRole !== "admin") {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required.",
      });
    }

    const { currentPassword, newPassword, username } = req.body;
    const authenticatedUser = String(req.admin?.username || "").trim().toLowerCase();
    const requestedUser = username ? String(username).trim().toLowerCase() : "";

    if (authenticatedUser && requestedUser && requestedUser !== authenticatedUser) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Cannot change password for another administrator account.",
      });
    }

    const targetUser =
      authenticatedUser ||
      requestedUser ||
      String(process.env.ADMIN_DEFAULT_USERNAME || "admin").trim().toLowerCase();
    const cleanCurrent = typeof currentPassword === "string" ? currentPassword.trim() : "";
    const cleanNew = typeof newPassword === "string" ? newPassword.trim() : "";

    if (!cleanCurrent || !cleanNew) {
      return res.status(400).json({ success: false, message: "Current and new passwords are required." });
    }

    if (cleanNew.length > 128) {
      return res.status(400).json({ success: false, message: "New password cannot exceed 128 characters." });
    }

    if (isWeakAdminPassword(cleanNew)) {
      return res.status(400).json({
        success: false,
        message: `New admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters and cannot be a common default.`,
      });
    }

    let adminDoc =
      req.admin?._id && mongoose.isValidObjectId(req.admin._id)
        ? await Admin.findById(req.admin._id).select("+password +tokenVersion")
        : null;
    if (!adminDoc) {
      adminDoc = await Admin.findOne({ username: targetUser }).select("+password +tokenVersion");
    }

    let isMatch = false;
    if (adminDoc) {
      if (isBcryptHash(adminDoc.password)) {
        isMatch = await bcrypt.compare(cleanCurrent, adminDoc.password);
      } else {
        isMatch = adminDoc.password === cleanCurrent;
      }
    } else {
      const bootstrap = await getBootstrapAdminCredentials();
      if (
        bootstrap.password &&
        targetUser === bootstrap.username &&
        cleanCurrent === bootstrap.password
      ) {
        isMatch = true;
      }
    }

    if (!isMatch) {
      return res.status(400).json({ success: false, message: "Current password does not match." });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(cleanNew, salt);

    if (!adminDoc) {
      adminDoc = await Admin.create({
        username: targetUser,
        password: hashedPassword,
        role: "admin",
        tokenVersion: 1,
      });
    } else {
      adminDoc.password = hashedPassword;
      adminDoc.tokenVersion = (Number(adminDoc.tokenVersion) || 0) + 1;
      await adminDoc.save();
    }

    const refreshedToken = generateToken({
      id: adminDoc._id,
      role: "admin",
      username: adminDoc.username,
      tokenVersion: Number(adminDoc.tokenVersion) || 0,
    });
    res.cookie("rosesparke_admin_token", refreshedToken, {
      ...getCookieOptions(),
      maxAge: parseJwtExpiryMs(),
    });

    await AuditLog.create({
      userId: String(adminDoc._id),
      userRole: "admin",
      action: "ADMIN_PASSWORD_CHANGED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: { username: adminDoc.username },
    }).catch(() => {});

    return res.json({
      success: true,
      message: "Admin password updated successfully.",
      token: refreshedToken,
    });
  } catch (error) {
    next(error);
  }
};

export const getMetrics = async (req, res, next) => {
  try {
    const signaling = req.app?.get?.("signaling");
    const liveSnapshot =
      typeof signaling?.getActiveCallsSnapshot === "function"
        ? signaling.getActiveCallsSnapshot()
        : null;

    const [
      totalClients,
      totalHosts,
      onlineHosts,
      totalCalls,
      revenueAgg,
      pendingPayouts,
      pendingReviewPayouts,
      pendingReports,
      dbActiveCalls,
    ] = await Promise.all([
      User.countDocuments({ role: "client", isDeleted: { $ne: true } }),
      Host.countDocuments({ status: "active", isDeleted: { $ne: true } }),
      Host.countDocuments({
        status: "active",
        isDeleted: { $ne: true },
        $or: [{ isOnline: true }, { online: true }],
      }),
      CallTransaction.countDocuments(),
      PaymentOrder.aggregate([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: null,
            gross: { $sum: { $ifNull: ["$amount", 0] } },
            refunded: { $sum: { $ifNull: ["$refundedAmountINR", 0] } },
          },
        },
      ]),
      Payout.countDocuments({ status: { $in: ["pending", "processing"] } }),
      Payout.countDocuments({ status: "pending", requiresAdminReview: true }),
      Report.countDocuments({ status: "pending" }),
      liveSnapshot
        ? Promise.resolve(liveSnapshot.active.length)
        : CallTransaction.countDocuments({ status: "in-progress" }),
    ]);

    const rawGross = Number(revenueAgg?.[0]?.gross) || 0;
    const rawRefunded = Number(revenueAgg?.[0]?.refunded) || 0;
    const totalRevenue = round2(Math.max(0, rawGross - rawRefunded));
    const activeCalls = liveSnapshot ? liveSnapshot.active.length : Number(dbActiveCalls) || 0;
    const ringingCalls = liveSnapshot ? liveSnapshot.ringing.length : 0;

    const summaryData = {
      totalClients,
      totalHosts,
      onlineHosts,
      activeHosts: onlineHosts,
      totalCalls,
      activeCalls,
      ringingCalls,
      pendingPayouts,
      pendingReviewPayouts,
      pendingReports,
      totalRevenue,
      systemStatus: "online",
      timestamp: new Date().toISOString(),
    };

    return res.json({
      success: true,
      admin: {
        id: req.admin?._id || null,
        username: req.admin?.username || "admin",
        role: "admin",
      },
      metrics: summaryData,
      dashboard: summaryData,
    });
  } catch (error) {
    next(error);
  }
};

export const getDashboard = getMetrics;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // Asia/Kolkata (UTC+05:30, no DST)
const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const getIstDateParts = (referenceDate = new Date()) => {
  const shifted = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
  };
};

const istStartOfDay = (year, month, day) =>
  new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS);

const istEndOfDay = (year, month, day) =>
  new Date(Date.UTC(year, month, day, 23, 59, 59, 999) - IST_OFFSET_MS);

const parseIsoDateOnlyParts = (rawInput) => {
  const rawDate = String(rawInput || "").trim();
  const dateOnlyMatch = ISO_DATE_ONLY_REGEX.exec(rawDate);
  if (!dateOnlyMatch) return null;
  const year = Number(dateOnlyMatch[1]);
  const month = Number(dateOnlyMatch[2]) - 1;
  const day = Number(dateOnlyMatch[3]);
  const check = new Date(Date.UTC(year, month, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
};

export const getIstDateRange = ({
  filter = "today",
  date = null,
  from = null,
  to = null,
  now = new Date(),
} = {}) => {
  const hasFrom = from !== null && from !== undefined && String(from).trim() !== "";
  const hasTo = to !== null && to !== undefined && String(to).trim() !== "";

  if (hasFrom || hasTo) {
    const parseBound = (rawVal) => {
      const isoParts = parseIsoDateOnlyParts(rawVal);
      if (isoParts) return isoParts;
      const parsed = new Date(String(rawVal).trim());
      if (Number.isNaN(parsed.getTime())) return null;
      return getIstDateParts(parsed);
    };

    const fromParts = hasFrom ? parseBound(from) : null;
    const toParts = hasTo ? parseBound(to) : null;
    if ((hasFrom && !fromParts) || (hasTo && !toParts)) {
      return { valid: false, startDate: null, endDate: null };
    }

    const startParts = fromParts || toParts;
    const endParts = toParts || fromParts;
    const startDate = istStartOfDay(startParts.year, startParts.month, startParts.day);
    const endDate = istEndOfDay(endParts.year, endParts.month, endParts.day);
    if (startDate.getTime() > endDate.getTime()) {
      return { valid: false, startDate: null, endDate: null };
    }
    return { valid: true, startDate, endDate };
  }

  if (date) {
    const rawDate = String(date).trim();
    const isoParts = parseIsoDateOnlyParts(rawDate);
    if (isoParts) {
      return {
        valid: true,
        startDate: istStartOfDay(isoParts.year, isoParts.month, isoParts.day),
        endDate: istEndOfDay(isoParts.year, isoParts.month, isoParts.day),
      };
    }
    if (ISO_DATE_ONLY_REGEX.test(rawDate)) {
      return { valid: false, startDate: null, endDate: null };
    }
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) {
      return { valid: false, startDate: null, endDate: null };
    }
    const { year, month, day } = getIstDateParts(parsed);
    return {
      valid: true,
      startDate: istStartOfDay(year, month, day),
      endDate: istEndOfDay(year, month, day),
    };
  }

  const { year, month, day } = getIstDateParts(now);
  const normalizedFilter = String(filter || "today").trim().toLowerCase();

  if (normalizedFilter === "all") {
    return { valid: true, startDate: new Date(0), endDate: null };
  }
  if (normalizedFilter === "yesterday") {
    return {
      valid: true,
      startDate: istStartOfDay(year, month, day - 1),
      endDate: istEndOfDay(year, month, day - 1),
    };
  }
  if (normalizedFilter === "week") {
    return {
      valid: true,
      startDate: istStartOfDay(year, month, day - 7),
      endDate: null,
    };
  }
  if (normalizedFilter === "month") {
    const prevMonthLastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const clampedDay = Math.min(day, prevMonthLastDay);
    return {
      valid: true,
      startDate: istStartOfDay(year, month - 1, clampedDay),
      endDate: null,
    };
  }
  // Default ("today" / "day") in IST
  return {
    valid: true,
    startDate: istStartOfDay(year, month, day),
    endDate: istEndOfDay(year, month, day),
  };
};

export const getIncome = async (req, res, next) => {
  try {
    const { filter = "today", date, from, to } = req.query;
    const { valid, startDate, endDate } = getIstDateRange({ filter, date, from, to });
    if (!valid) {
      return res.status(400).json({
        success: false,
        message: "Invalid date query parameter.",
      });
    }

    const createdAtFilter = endDate
      ? { $gte: startDate, $lte: endDate }
      : { $gte: startDate };

    const queryFilter = {
      $and: [
        {
          $or: [
            { settledAt: createdAtFilter },
            { settledAt: null, createdAt: createdAtFilter },
          ],
        },
        { status: { $in: ["completed", "interrupted"] } },
        {
          $or: [
            { isSettled: true },
            { isSettled: { $exists: false } },
            { status: "completed" },
          ],
        },
      ],
    };

    const paymentFilter = {
      status: "paid",
      $or: [
        { paidAt: createdAtFilter },
        { paidAt: null, createdAt: createdAtFilter },
      ],
    };

    const periodPayoutFilter = {
      status: "completed",
      $or: [
        { processedAt: createdAtFilter },
        { processedAt: null, createdAt: createdAtFilter },
      ],
    };

    const liveCallActivityFilter = {
      $or: [
        { settledAt: createdAtFilter },
        { startTime: createdAtFilter },
        { startTime: null, createdAt: createdAtFilter },
      ],
    };

    const [
      calls,
      liveCallDocs,
      payments,
      activeHosts,
      mainLedger,
      walletAgg,
      pendingReviewPayoutsCount,
      periodPayouts,
      unreconciledOrdersCount,
      activeAdminPayout,
    ] = await Promise.all([
      CallTransaction.find(queryFilter).sort({ createdAt: -1 }).lean(),
      CallTransaction.find(liveCallActivityFilter)
        .sort({ startTime: -1, createdAt: -1 })
        .limit(100)
        .lean(),
      PaymentOrder.find(paymentFilter).sort({ paidAt: -1, createdAt: -1 }).lean(),
      Host.find({ status: "active", isDeleted: { $ne: true } })
        .select("_id name image avatar isOnline online isBusy status ratePerMinute")
        .lean(),
      PlatformLedger.findOne({ key: "main" }).lean(),
      User.aggregate([
        { $match: { isDeleted: { $ne: true } } },
        {
          $group: {
            _id: null,
            totalNetINR: { $sum: { $ifNull: ["$walletNetValueINR", 0] } },
          },
        },
      ]),
      Payout.countDocuments({ status: "pending", requiresAdminReview: true }),
      Payout.find(periodPayoutFilter)
        .select("recipientType amount payoutFeeINR")
        .lean(),
      PaymentOrder.countDocuments({
        status: "paid",
        feeReconciled: { $ne: true },
        orderId: { $not: /^order_dev_/ },
      }),
      Payout.findOne({ recipientType: "admin", status: "processing" })
        .sort({ createdAt: -1 })
        .select("payoutId amount status utr paymentMethod transferMode failureReason createdAt")
        .lean(),
    ]);

    const periodPayoutFeesINR = round2(
      periodPayouts.reduce((sum, p) => sum + (Number(p.payoutFeeINR) || 0), 0)
    );
    const periodHostWithdrawnINR = round2(
      periodPayouts
        .filter((p) => p.recipientType !== "admin")
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );
    const periodAdminWithdrawnINR = round2(
      periodPayouts
        .filter((p) => p.recipientType === "admin")
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );

    const totalBilled = calls.reduce(
      (sum, c) =>
        sum +
        (c.isSettled
          ? c.netBilledRupees ?? c.totalBilledRupees ?? 0
          : c.totalBilledRupees || c.netBilledRupees || 0),
      0
    );
    const hostShare = calls.reduce((sum, c) => sum + (c.hostEarningsRupees || 0), 0);
    const adminCommission = calls.reduce((sum, c) => sum + (c.adminCommissionRupees || 0), 0);
    const rewardsPool = calls.reduce((sum, c) => sum + (c.rewardsRupees || 0), 0);
    const callGatewayFees = calls.reduce(
      (sum, c) => sum + (c.gatewayRupees ?? c.cashfreeFeeRupees ?? 0),
      0
    );

    const activeSplitCfg = getSplitConfig();

    let clientDepositGross = 0;
    let cashfreeFeesActual = 0;
    let periodRefundedAmountINR = 0;

    const recentPaymentsForList = payments.slice(0, 200);
    const depositUserObjectIds = Array.from(
      new Set(
        recentPaymentsForList
          .map((p) => String(p.userId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );
    const depositUsers = depositUserObjectIds.length
      ? await User.find({ _id: { $in: depositUserObjectIds } })
          .select("_id userCode nickname")
          .lean()
      : [];
    const depositUserMap = new Map(depositUsers.map((u) => [String(u._id), u]));

    const depositTransactions = [];
    for (let idx = 0; idx < payments.length; idx += 1) {
      const p = payments[idx];
      const rawGross = round2(Math.max(0, Number(p.amount) || 0));
      const refundedAmt = round2(
        Math.min(
          rawGross,
          Math.max(
            0,
            Number(p.refundedAmountINR) || (p.refundStatus === "SUCCESS" ? rawGross : 0)
          )
        )
      );
      const effectiveGross = round2(Math.max(0, rawGross - refundedAmt));
      const hasExplicitNetOrReconciled =
        Boolean(p.feeReconciled) ||
        (p.netAmountINR !== undefined && p.netAmountINR !== null && p.netAmountINR > 0);
      const fee =
        hasExplicitNetOrReconciled &&
        p.gatewayFeeINR !== undefined &&
        p.gatewayFeeINR !== null &&
        p.gatewayFeeINR >= 0
          ? round2(p.gatewayFeeINR)
          : p.netAmountINR !== undefined && p.netAmountINR !== null && p.netAmountINR > 0
          ? round2(Math.max(0, rawGross - p.netAmountINR))
          : round2(rawGross * (activeSplitCfg.cashfreeFeePercent / 100));
      const netBeforeRefund =
        p.netAmountINR !== undefined && p.netAmountINR !== null && p.netAmountINR > 0
          ? round2(p.netAmountINR)
          : round2(Math.max(0, rawGross - fee));
      const effectiveNet = round2(netBeforeRefund - refundedAmt);

      clientDepositGross += effectiveGross;
      cashfreeFeesActual += fee;
      periodRefundedAmountINR += refundedAmt;

      if (idx < 200) {
        const rawUserId = String(p.userId || "").trim();
        const matchedDepositUser = depositUserMap.get(rawUserId);
        const safeUserDisplay =
          matchedDepositUser?.userCode ||
          matchedDepositUser?.nickname ||
          (rawUserId && !rawUserId.includes("@") ? rawUserId : "Client");

        depositTransactions.push({
          id: p.orderId,
          user: safeUserDisplay,
          userCode: matchedDepositUser?.userCode || null,
          userNickname: matchedDepositUser?.nickname || null,
          pack: `Package (${p.coins} coins)`,
          amount: `₹${rawGross}`,
          grossAmount: rawGross,
          refundedAmountINR: refundedAmt,
          gatewayFeeINR: fee,
          serviceChargeINR: round2(p.serviceChargeINR || 0),
          serviceTaxINR: round2(p.serviceTaxINR || 0),
          netAmountINR: effectiveNet,
          feeSource: p.feeSource || "estimated_pending_settlement",
          feeReconciled: Boolean(p.feeReconciled),
          paymentGroup: p.paymentGroup || null,
          bankReference: p.bankReference || null,
          gateway: p.gateway || "Cashfree",
          paymentMethod: p.paymentMethod || "Cashfree Checkout",
          status:
            refundedAmt >= rawGross && rawGross > 0
              ? "Refunded"
              : refundedAmt > 0
              ? "Partially Refunded"
              : "Success",
          timestamp: p.paidAt || p.createdAt,
        });
      }
    }

    clientDepositGross = round2(clientDepositGross);
    cashfreeFeesActual = round2(cashfreeFeesActual);
    periodRefundedAmountINR = round2(periodRefundedAmountINR);
    const clientDepositNet = round2(clientDepositGross - cashfreeFeesActual);

    const cashfreeFeesTotal = round2(cashfreeFeesActual + callGatewayFees);
    const rewardFundAvailable = round2(
      Math.max(0, Number(mainLedger?.rewardFundAvailableINR) || 0)
    );
    const unspentUserWalletLiabilityINR = round2(
      Math.max(0, Number(walletAgg?.[0]?.totalNetINR) || 0)
    );

    // Group calls by host to compute activeHostsToday (including hosts suspended/deactivated after calls)
    const hostCallMap = new Map();
    calls.forEach((c) => {
      const hid = String(c.hostId);
      if (!hostCallMap.has(hid)) {
        hostCallMap.set(hid, {
          calls: [],
          totalCoins: 0,
          hostEarnings: 0,
          ownerEarnings: 0,
          fallbackHostName: c.hostName || "Host",
        });
      }
      const entry = hostCallMap.get(hid);
      entry.calls.push(c);
      entry.totalCoins += c.coinsDeducted || 0;
      entry.hostEarnings += c.hostEarningsRupees || 0;
      entry.ownerEarnings += c.adminCommissionRupees || 0;
    });

    const activeHostIdSet = new Set(activeHosts.map((h) => String(h._id)));
    const missingCallHostIds = Array.from(hostCallMap.keys()).filter(
      (hid) => !activeHostIdSet.has(hid) && mongoose.isValidObjectId(hid)
    );
    const extraCallHosts = missingCallHostIds.length
      ? await Host.find({ _id: { $in: missingCallHostIds } })
          .select("_id name image avatar isOnline online isBusy status ratePerMinute")
          .lean()
      : [];
    const allHostsForIncome = [...activeHosts, ...extraCallHosts];
    const seenHostIds = new Set();

    const activeHostsToday = [];
    const inactiveHostsToday = [];

    allHostsForIncome.forEach((h) => {
      const hid = String(h._id);
      seenHostIds.add(hid);
      const isOnline = h.status === "active" && Boolean(h.isOnline || h.online);
      const statusStr =
        h.status !== "active" ? h.status : h.isBusy ? "busy" : isOnline ? "online" : "offline";

      if (hostCallMap.has(hid)) {
        const stats = hostCallMap.get(hid);
        activeHostsToday.push({
          hostId: hid,
          name: h.name,
          avatar: h.image || h.avatar,
          status: statusStr,
          videoRate: Number(callPricing.videoCustomerPerMinute.toFixed(2)),
          ratePerMinute: h.ratePerMinute || callPricing.videoCoinsPerMinute,
          callCount: stats.calls.length,
          liveCoins: stats.totalCoins,
          coinsEarnedToday: stats.totalCoins,
          hostEarnings: round2(stats.hostEarnings),
          ownerEarnings: round2(stats.ownerEarnings),
        });
      } else if (h.status === "active") {
        inactiveHostsToday.push({
          hostId: hid,
          name: h.name,
          avatar: h.image || h.avatar,
          status: statusStr,
        });
      }
    });

    // Include any historical call rows whose host document was hard-removed
    for (const [hid, stats] of hostCallMap.entries()) {
      if (seenHostIds.has(hid)) continue;
      activeHostsToday.push({
        hostId: hid,
        name: stats.fallbackHostName || "Removed Host",
        avatar: "/rosesparke.logoMain.png",
        status: "deleted",
        videoRate: Number(callPricing.videoCustomerPerMinute.toFixed(2)),
        ratePerMinute: callPricing.videoCoinsPerMinute,
        callCount: stats.calls.length,
        liveCoins: stats.totalCoins,
        coinsEarnedToday: stats.totalCoins,
        hostEarnings: round2(stats.hostEarnings),
        ownerEarnings: round2(stats.ownerEarnings),
      });
    }

    const adminWithdrawableINR = computeAdminWithdrawableINR(mainLedger);
    const { masked: maskedAdminPayoutAccount } = getResolvedAdminPayoutAccount(mainLedger);
    const adminTransferMode =
      maskedAdminPayoutAccount.preferredMethod === "upi" && maskedAdminPayoutAccount.hasUpiId
        ? "upi"
        : "imps";
    const maxSafeAdminWithdrawINR = computeMaxAdminWithdrawableAfterFee(
      adminWithdrawableINR,
      adminTransferMode
    );
    const estimatedAdminTransferFeeINR = estimateCashfreePayoutFeeINR(
      maxSafeAdminWithdrawINR || getPayoutMinAmount(),
      adminTransferMode
    );
    const settlementVarianceINR = round2(Number(mainLedger?.settlementVarianceINR) || 0);
    const unrecoveredRefundsINR = round2(Number(mainLedger?.unrecoveredRefundsINR) || 0);
    const payoutLiquidityAlert = mainLedger?.payoutLiquidityAlert?.active
      ? {
          active: true,
          message: mainLedger.payoutLiquidityAlert.message || "",
          payoutId: mainLedger.payoutLiquidityAlert.payoutId || null,
          amountINR: round2(Number(mainLedger.payoutLiquidityAlert.amountINR) || 0),
          triggeredAt: mainLedger.payoutLiquidityAlert.triggeredAt || null,
          updatedAt: mainLedger.payoutLiquidityAlert.updatedAt || null,
        }
      : {
          active: false,
          message: "",
          payoutId: null,
          amountINR: 0,
          triggeredAt: null,
          updatedAt: null,
        };
    const sanitizedLedger = mainLedger
      ? {
          ...mainLedger,
          adminPayoutAccount: maskedAdminPayoutAccount,
        }
      : null;

    // Resolve unique user codes & host names for Live Activity & Call Transactions table
    const liveCallerObjectIds = Array.from(
      new Set(
        liveCallDocs
          .map((c) => String(c.callerId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id) && !depositUserMap.has(id))
      )
    );
    const extraCallUsers = liveCallerObjectIds.length
      ? await User.find({ _id: { $in: liveCallerObjectIds } })
          .select("_id userCode nickname")
          .lean()
      : [];
    const liveCallUserMap = new Map(depositUserMap);
    for (const u of extraCallUsers) {
      liveCallUserMap.set(String(u._id), u);
    }

    const liveCallHostMap = new Map(allHostsForIncome.map((h) => [String(h._id), h]));
    const missingLiveHostIds = Array.from(
      new Set(
        liveCallDocs
          .map((c) => String(c.hostId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id) && !liveCallHostMap.has(id))
      )
    );
    if (missingLiveHostIds.length) {
      const extraLiveHosts = await Host.find({ _id: { $in: missingLiveHostIds } })
        .select("_id name")
        .lean();
      for (const h of extraLiveHosts) {
        liveCallHostMap.set(String(h._id), h);
      }
    }

    const callTransactions = liveCallDocs.map((c) => {
      const rawCallerId = String(c.callerId || "").trim();
      const matchedCaller = liveCallUserMap.get(rawCallerId);
      const rawHostId = String(c.hostId || "").trim();
      const matchedHost = liveCallHostMap.get(rawHostId);

      const userSpentINR = round2(
        Math.max(0, Number(c.netBilledRupees ?? c.totalBilledRupees ?? 0) || 0)
      );
      const hostShareINR = round2(Math.max(0, Number(c.hostEarningsRupees) || 0));
      const adminShareINR = round2(Math.max(0, Number(c.adminCommissionRupees) || 0));
      const rewardINR = round2(Math.max(0, Number(c.rewardsRupees) || 0));

      const rawStatus = String(c.status || "").toLowerCase();
      let status = "Failed";
      if (rawStatus === "in-progress") {
        status = "Processing";
      } else if (rawStatus === "completed" || (rawStatus === "interrupted" && c.isSettled)) {
        status = "Completed";
      }

      const hostSharePct =
        userSpentINR > 0
          ? Math.round((hostShareINR / userSpentINR) * 100)
          : activeSplitCfg.hostPercent;
      const adminSharePct =
        userSpentINR > 0
          ? Math.round((adminShareINR / userSpentINR) * 100)
          : activeSplitCfg.adminPercent;
      const rewardSharePct =
        userSpentINR > 0
          ? rewardINR > 0
            ? Math.max(0, 100 - hostSharePct - adminSharePct)
            : 0
          : 0;

      return {
        id: c.callId || String(c._id),
        callId: c.callId || String(c._id),
        callType: c.callType === "video" ? "video" : "audio",
        startTime: c.startTime || c.createdAt,
        endTime: c.endTime || c.settledAt || null,
        durationSeconds: Math.max(0, Math.round(Number(c.billedSeconds ?? c.durationSeconds) || 0)),
        userId:
          matchedCaller?.userCode ||
          (rawCallerId ? `#${rawCallerId.slice(-6).toUpperCase()}` : "Unknown"),
        rawUserId: rawCallerId,
        userNickname: matchedCaller?.nickname || c.callerName || "Client",
        hostId: rawHostId ? `Host #${rawHostId.slice(-6).toUpperCase()}` : "Unknown",
        rawHostId,
        hostName: matchedHost?.name || c.hostName || "Host",
        userSpentINR,
        hostShareINR,
        adminShareINR,
        rewardINR,
        hostSharePct,
        adminSharePct,
        rewardSharePct,
        status,
        rawStatus,
      };
    });

    return res.json({
      success: true,
      serverTimestamp: new Date().toISOString(),
      ownerTotalIncome: round2(adminCommission),
      hostTotalIncome: round2(hostShare),
      clientDepositIncome: clientDepositGross,
      clientDepositGross,
      periodRefundedAmountINR,
      cashfreeFeesActual,
      clientDepositNet,
      rewardFundTotal: round2(rewardsPool),
      rewardFundAvailable,
      cashfreeFeesTotal,
      unspentUserWalletLiabilityINR,
      adminWithdrawableINR,
      maxSafeAdminWithdrawINR,
      adminTransferMode,
      estimatedAdminTransferFeeINR,
      settlementVarianceINR,
      unrecoveredRefundsINR,
      payoutLiquidityAlert,
      activeAdminPayout: activeAdminPayout || null,
      totalAdminEarnedINR: round2(Number(mainLedger?.totalAdminEarnedINR) || 0),
      totalAdminWithdrawnINR: round2(Number(mainLedger?.totalAdminWithdrawnINR) || 0),
      totalAdminPendingWithdrawINR: round2(Number(mainLedger?.totalAdminPendingWithdrawINR) || 0),
      totalAdminPendingFeeBufferINR: round2(Number(mainLedger?.totalAdminPendingFeeBufferINR) || 0),
      totalManualOfflineDepositsINR: round2(Number(mainLedger?.totalManualOfflineDepositsINR) || 0),
      totalPayoutFeesINR: round2(Number(mainLedger?.totalPayoutFeesINR) || 0),
      totalHostWithdrawnINR: round2(Number(mainLedger?.totalHostWithdrawnINR) || 0),
      periodPayoutFeesINR,
      periodHostWithdrawnINR,
      periodAdminWithdrawnINR,
      unreconciledOrdersCount,
      autoPayoutsPaused: Boolean(mainLedger?.autoPayoutsPaused),
      autoPayoutsPausedReason: mainLedger?.autoPayoutsPausedReason || "",
      payoutMinEnabled: getHostPayoutMinConfig().enabled,
      payoutMinAmount: getHostPayoutMinConfig().minAmount,
      configuredPayoutMinAmount: getHostPayoutMinConfig().configuredAmount,
      payoutDailyAutoLimitINR: getPayoutDailyAutoLimit(),
      adminPayoutAccount: maskedAdminPayoutAccount,
      pendingReviewPayoutsCount,
      splitConfig: getSplitConfig(),
      ledger: sanitizedLedger,
      activeHostsToday,
      inactiveHostsToday,
      depositTransactions,
      callTransactions,
      income: {
        totalBilled: round2(totalBilled),
        hostShare: round2(hostShare),
        adminCommission: round2(adminCommission),
        rewardsPool: round2(rewardsPool),
        rewardFund: round2(rewardsPool),
        rewardFundAvailable,
        gatewayFees: cashfreeFeesTotal,
        cashfreeFees: cashfreeFeesTotal,
        clientDepositGross,
        clientDepositNet,
        periodRefundedAmountINR,
        unspentUserWalletLiabilityINR,
        totalCalls: calls.length,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getHostInvites = async (req, res, next) => {
  try {
    const invites = await HostInvite.find({ hiddenFromAdmin: { $ne: true } })
      .sort({ createdAt: -1 })
      .limit(100);
    return res.json({ success: true, invites });
  } catch (error) {
    next(error);
  }
};

export const revokeHostInvite = async (req, res, next) => {
  try {
    const { inviteId } = req.params;
    if (!mongoose.isValidObjectId(inviteId)) {
      return res.status(400).json({ success: false, message: "Invalid invite ID." });
    }
    const invite = await HostInvite.findByIdAndUpdate(
      inviteId,
      { $set: { isRevoked: true, revokedAt: new Date() } },
      { new: true }
    );
    if (!invite) {
      return res.status(404).json({ success: false, message: "Host invite not found." });
    }
    return res.json({ success: true, invite });
  } catch (error) {
    next(error);
  }
};

export const deleteHostInvite = async (req, res, next) => {
  try {
    const { inviteId } = req.params;
    if (!mongoose.isValidObjectId(inviteId)) {
      return res.status(400).json({ success: false, message: "Invalid invite ID." });
    }
    const invite = await HostInvite.findByIdAndUpdate(
      inviteId,
      { $set: { isRevoked: true, revokedAt: new Date(), hiddenFromAdmin: true } },
      { new: true }
    );
    if (!invite) {
      return res.status(404).json({ success: false, message: "Host invite not found." });
    }
    return res.json({ success: true, message: "Invite deleted." });
  } catch (error) {
    next(error);
  }
};

export const registerLady = async (req, res, next) => {
  try {
    const { name, phone, pin, validity = "24h" } = req.body;
    const cleanPhone = String(phone || "").trim();

    if (!cleanPhone || !isValidPhoneNumber(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "A valid phone number (10-15 digits) is required.",
      });
    }

    const normalizedValidity = normalizeInviteValidity(validity);
    const expiresAt = computeInviteExpiresAt(normalizedValidity);

    let hashedPin = null;
    if (pin !== undefined && pin !== null && String(pin).trim() !== "") {
      const cleanPin = String(pin).trim();
      if (cleanPin.length < 4) {
        return res.status(400).json({
          success: false,
          message: "Security PIN must be at least 4 characters.",
        });
      }
      hashedPin = isBcryptHash(cleanPin) ? cleanPin : await bcrypt.hash(cleanPin, 10);
    }

    const token = generateEncryptedInviteToken({
      phone: cleanPhone,
      name,
      validity: normalizedValidity,
      expires_at: expiresAt.getTime(),
    });

    const invite = await HostInvite.create({
      phone: cleanPhone,
      name: name || "",
      pin: hashedPin,
      token,
      validity: normalizedValidity,
      expiresAt,
    });

    const baseUrl =
      (process.env.CLIENT_URL || "").trim().replace(/\/+$/, "") ||
      (req.get?.("host")
        ? `${req.protocol || "https"}://${req.get("host")}`
        : process.env.NODE_ENV !== "production"
        ? "http://localhost:8956"
        : "");

    return res.status(201).json({
      success: true,
      message: "Host invitation generated successfully.",
      invite,
      token,
      inviteUrl: `${baseUrl}/host/join?invite=${token}`,
    });
  } catch (error) {
    next(error);
  }
};

const formatIstDateLabel = (dateVal) => {
  if (!dateVal) return "Date unavailable";
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return "Date unavailable";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};

const formatIstTimeLabel = (dateVal) => {
  if (!dateVal) return "—";
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
};

const formatDurationMinutesText = (seconds) => {
  const mins = Math.max(0, Math.round((Number(seconds) || 0) / 60));
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs > 0) {
    return `${hrs} hr${hrs > 1 ? "s" : ""}${rem > 0 ? ` ${rem} min` : ""}`;
  }
  return `${mins} min`;
};

const formatCallClockDuration = (seconds) => {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
};

const disconnectUserSocketsSafe = (req, userId, reason, message) => {
  const io = req?.app?.get?.("io");
  if (!io || !userId) return;
  const uid = String(userId);
  try {
    io.to?.(`user:${uid}`)?.emit?.("call:force-disconnect", {
      reason,
      message,
    });
    io.in?.(`user:${uid}`)?.disconnectSockets?.(true);
  } catch {}
};

export const getLadies = async (req, res, next) => {
  try {
    const filter = req.query.includeDeleted === "true" ? {} : { isDeleted: { $ne: true } };
    const hostDocs = await Host.find(filter).sort({ createdAt: -1 });
    const hostIds = hostDocs.map((h) => String(h._id));

    const [hostCallAgg, recentCalls] = hostIds.length
      ? await Promise.all([
          CallTransaction.aggregate([
            { $match: { hostId: { $in: hostIds } } },
            {
              $group: {
                _id: "$hostId",
                totalCalls: { $sum: 1 },
                totalTalkSeconds: {
                  $sum: { $ifNull: ["$billedSeconds", { $ifNull: ["$durationSeconds", 0] }] },
                },
              },
            },
          ]),
          CallTransaction.find({ hostId: { $in: hostIds } })
            .sort({ createdAt: -1 })
            .limit(3000)
            .lean(),
        ])
      : [[], []];

    const statsByHost = new Map(hostCallAgg.map((row) => [String(row._id), row]));
    const callsByHost = new Map();
    for (const tx of recentCalls) {
      const hid = String(tx.hostId || "");
      if (!callsByHost.has(hid)) callsByHost.set(hid, []);
      callsByHost.get(hid).push(tx);
    }

    const ladies = hostDocs.map((doc) => {
      const hostObj = doc.toJSON();
      const hid = String(doc._id);
      const agg = statsByHost.get(hid);
      const txs = callsByHost.get(hid) || [];
      const totalCalls = Number(agg?.totalCalls) || txs.length;
      const totalTalkSeconds = Number(agg?.totalTalkSeconds) || 0;
      if (txs.length === 0) {
        return {
          ...hostObj,
          totalCalls,
          totalTalkSeconds,
        };
      }

      const dayGroups = new Map();
      for (const tx of txs) {
        const ts = tx.startTime || tx.createdAt;
        const dateLabel = formatIstDateLabel(ts);
        if (!dayGroups.has(dateLabel)) {
          dayGroups.set(dateLabel, []);
        }
        dayGroups.get(dateLabel).push(tx);
      }

      const aggregatedShifts = Array.from(dayGroups.entries()).map(([date, dayTxs], idx) => {
        const sortedAsc = [...dayTxs].sort(
          (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
        );
        const firstTx = sortedAsc[0];
        const lastTx = sortedAsc[sortedAsc.length - 1];
        const totalSec = dayTxs.reduce((sum, c) => sum + (Number(c.durationSeconds) || 0), 0);
        const totalEarned = round2(
          dayTxs.reduce((sum, c) => sum + (Number(c.hostEarningsRupees) || 0), 0)
        );

        return {
          id: `shift_${hid}_${idx}`,
          date,
          startTime: formatIstTimeLabel(firstTx?.startTime || firstTx?.createdAt),
          endTime: formatIstTimeLabel(lastTx?.endTime || lastTx?.createdAt),
          duration: formatDurationMinutesText(totalSec),
          shiftEarnings: totalEarned,
          calls: dayTxs.map((c) => ({
            id: String(c.callId || c._id),
            callType: c.callType === "video" ? "video" : "audio",
            clientName: c.callerName || "Client",
            time: formatIstTimeLabel(c.createdAt),
            duration: formatCallClockDuration(c.durationSeconds),
            hostEarningsRupees: Number(c.hostEarningsRupees) || 0,
            status: c.status || "completed",
          })),
        };
      });

      return {
        ...hostObj,
        totalCalls,
        totalTalkSeconds,
        shifts: aggregatedShifts,
      };
    });

    return res.json({ success: true, ladies, data: ladies });
  } catch (error) {
    next(error);
  }
};

export const updateLady = async (req, res, next) => {
  try {
    const { hostId } = req.params;
    const rawBody = req.body || {};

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
    const prevCallWith = host.currentCallWith;

    if (rawBody.name !== undefined) {
      const cleanName = String(rawBody.name || "").trim();
      if (!cleanName || cleanName.length > 80) {
        return res.status(400).json({
          success: false,
          message: "Host name must be between 1 and 80 characters.",
        });
      }
      host.name = cleanName;
    }

    if (rawBody.bio !== undefined) {
      host.bio = String(rawBody.bio || "").trim().slice(0, 500);
    }

    if (rawBody.image !== undefined || rawBody.avatar !== undefined) {
      const resolvedImg = String(rawBody.image ?? rawBody.avatar ?? "").trim();
      if (resolvedImg) {
        if (!isSafeImageUrl(resolvedImg)) {
          return res.status(400).json({
            success: false,
            message: "Invalid host photo URL format.",
          });
        }
        host.image = resolvedImg;
        host.avatar = resolvedImg;
      }
    }

    if (rawBody.images !== undefined) {
      if (!Array.isArray(rawBody.images) || rawBody.images.length > 10) {
        return res.status(400).json({
          success: false,
          message: "images must be an array of at most 10 valid image URLs.",
        });
      }
      const cleanImages = [];
      for (const item of rawBody.images) {
        const cleanUrl = String(item || "").trim();
        if (!cleanUrl || !isSafeImageUrl(cleanUrl)) {
          return res.status(400).json({
            success: false,
            message: "One or more host gallery photo URLs are invalid.",
          });
        }
        cleanImages.push(cleanUrl);
      }
      host.images = cleanImages;
    }

    if (rawBody.languages !== undefined) {
      if (!Array.isArray(rawBody.languages)) {
        return res.status(400).json({
          success: false,
          message: "languages must be an array of strings.",
        });
      }
      host.languages = rawBody.languages
        .map((item) => String(item || "").trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 20);
    }

    if (rawBody.interests !== undefined) {
      if (!Array.isArray(rawBody.interests)) {
        return res.status(400).json({
          success: false,
          message: "interests must be an array of strings.",
        });
      }
      host.interests = rawBody.interests
        .map((item) => String(item || "").trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 20);
    }

    if (rawBody.ratePerMinute !== undefined) {
      const parsedRate = Number(rawBody.ratePerMinute);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 10000) {
        return res.status(400).json({
          success: false,
          message: "ratePerMinute must be a positive number.",
        });
      }
      host.ratePerMinute = Math.round(parsedRate);
    }

    if (rawBody.isOnline !== undefined || rawBody.online !== undefined) {
      const parsedOnline = parseStrictBoolean(
        rawBody.isOnline !== undefined ? rawBody.isOnline : rawBody.online
      );
      if (parsedOnline === null) {
        return res.status(400).json({
          success: false,
          message: "isOnline must be a boolean value.",
        });
      }
      host.isOnline = parsedOnline;
      host.online = parsedOnline;
    }

    if (rawBody.isBusy !== undefined) {
      const parsedBusy = parseStrictBoolean(rawBody.isBusy);
      if (parsedBusy === null) {
        return res.status(400).json({
          success: false,
          message: "isBusy must be a boolean value.",
        });
      }
      host.isBusy = parsedBusy;
    }

    if (rawBody.servicePreference !== undefined || rawBody.serviceType !== undefined) {
      const rawPref = String(rawBody.servicePreference ?? rawBody.serviceType ?? "")
        .trim()
        .toLowerCase();
      if (rawPref.includes("both") || (rawPref.includes("audio") && rawPref.includes("video"))) {
        host.servicePreference = "Both";
        host.serviceType = "both";
      } else if (rawPref.includes("audio") || rawPref.includes("voice")) {
        host.servicePreference = "Audio Call";
        host.serviceType = "audio";
      } else if (rawPref.includes("video")) {
        host.servicePreference = "Video Call";
        host.serviceType = "video";
      } else {
        return res.status(400).json({
          success: false,
          message: "Invalid service preference. Allowed values: Audio Call, Video Call, Both.",
        });
      }
    }

    if (rawBody.phone !== undefined) {
      const cleanPhone = String(rawBody.phone || "").trim();
      if (!cleanPhone || !isValidPhoneNumber(cleanPhone)) {
        return res.status(400).json({
          success: false,
          message: "Invalid host phone number format.",
        });
      }
      host.phone = cleanPhone;
    }

    if (rawBody.age !== undefined && rawBody.age !== null && String(rawBody.age).trim() !== "") {
      const parsedAge = Number(rawBody.age);
      if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99) {
        return res.status(400).json({
          success: false,
          message: "Host age must be an integer between 18 and 99.",
        });
      }
      host.age = parsedAge;
    }

    if (rawBody.status !== undefined) {
      const cleanStatus = String(rawBody.status || "").trim().toLowerCase();
      if (!["active", "suspended", "pending", "deleted"].includes(cleanStatus)) {
        return res.status(400).json({
          success: false,
          message: "Invalid host status. Allowed values: active, suspended, pending, deleted.",
        });
      }
      host.status = cleanStatus;
    }

    let payoutDetailsChanged = false;
    const rawUpi =
      rawBody.upiId !== undefined
        ? rawBody.upiId
        : rawBody.gpayNumber !== undefined
        ? rawBody.gpayNumber
        : undefined;
    if (rawUpi !== undefined) {
      const nextUpi = String(rawUpi || "").trim();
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
      rawBody.bankAccount !== undefined ||
      rawBody.ifsc !== undefined ||
      rawBody.bankDetails !== undefined ||
      rawBody.bankAccountName !== undefined
    ) {
      const existingPlainAcc = decryptBankAccount(host.bankDetails?.accountNumber || "").trim();
      const maskedExistingAcc = maskBankAccount(existingPlainAcc);
      const existingIfsc = String(host.bankDetails?.ifsc || "").trim().toUpperCase();
      const incomingObj =
        rawBody.bankDetails && typeof rawBody.bankDetails === "object" ? rawBody.bankDetails : {};

      const rawAccInput =
        rawBody.bankAccount !== undefined
          ? String(rawBody.bankAccount).trim()
          : incomingObj.accountNumber !== undefined
          ? String(incomingObj.accountNumber).trim()
          : existingPlainAcc;
      const nextAcc =
        existingPlainAcc &&
        (rawAccInput === maskedExistingAcc || rawAccInput.includes("•"))
          ? existingPlainAcc
          : rawAccInput;

      const nextIfsc =
        rawBody.ifsc !== undefined
          ? String(rawBody.ifsc).trim().toUpperCase()
          : incomingObj.ifsc !== undefined
          ? String(incomingObj.ifsc).trim().toUpperCase()
          : existingIfsc;

      if (nextAcc !== "" && !isValidBankAccount(nextAcc)) {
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
      if ((nextAcc && !nextIfsc) || (!nextAcc && nextIfsc)) {
        return res.status(400).json({
          success: false,
          message: "Both Bank Account Number and IFSC code are required together.",
        });
      }

      if (nextAcc !== existingPlainAcc || nextIfsc !== existingIfsc) {
        payoutDetailsChanged = true;
      }
      if (!host.bankDetails) host.bankDetails = {};
      host.bankDetails.accountNumber = nextAcc;
      host.bankDetails.ifsc = nextIfsc;
      const nextAccName = rawBody.bankAccountName ?? incomingObj.accountName;
      if (nextAccName !== undefined) {
        host.bankDetails.accountName = String(nextAccName).trim().slice(0, 120);
        payoutDetailsChanged = true;
      }
      if (incomingObj.bankName !== undefined) {
        host.bankDetails.bankName = String(incomingObj.bankName).trim().slice(0, 120);
      }
    }

    if (payoutDetailsChanged) {
      host.cashfreeBeneficiaryId = "";
      host.cashfreeBeneficiaryHash = "";
    }

    let shouldRevokeTokens = false;
    if (Object.prototype.hasOwnProperty.call(rawBody, "pin")) {
      if (
        rawBody.pin !== null &&
        rawBody.pin !== undefined &&
        String(rawBody.pin).trim() !== ""
      ) {
        const cleanPin = String(rawBody.pin).trim();
        if (cleanPin.length < 4 || cleanPin.length > 32) {
          return res.status(400).json({
            success: false,
            message: "Security PIN must be between 4 and 32 characters.",
          });
        }
        host.pin = isBcryptHash(cleanPin) ? cleanPin : await bcrypt.hash(cleanPin, 10);
        shouldRevokeTokens = true;
      }
    }

    const becameInactive =
      (host.status === "suspended" || host.status === "deleted") && prevStatus !== host.status;
    if (becameInactive) {
      host.isOnline = false;
      host.online = false;
      host.isBusy = false;
      host.currentCallWith = null;
      if (host.status === "deleted") {
        host.isDeleted = true;
        host.deletedAt = host.deletedAt || new Date();
      }
      shouldRevokeTokens = true;
    }

    if (shouldRevokeTokens) {
      host.tokenVersion = (Number(host.tokenVersion) || 0) + 1;
    }

    await host.save();

    if (becameInactive) {
      const io = req.app?.get?.("io");
      if (io) {
        io.emit?.("host:status-changed", {
          userId: String(host._id),
          hostId: String(host._id),
          online: false,
          isOnline: false,
          isBusy: false,
          status: host.status,
        });
        if (prevCallWith) {
          io.to?.(`user:${prevCallWith}`)?.emit?.("call:ended", {
            reason: "host_suspended",
            message: "Host is no longer available.",
          });
        }
        disconnectUserSocketsSafe(
          req,
          host._id,
          "account_suspended",
          "Your host account status has been updated by administration."
        );
      }
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_HOST_UPDATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        hostId: String(host._id),
        hostName: host.name,
        status: host.status,
        payoutDetailsChanged,
        pinUpdated: Boolean(rawBody.pin && String(rawBody.pin).trim()),
      },
    }).catch(() => {});

    return res.json({ success: true, lady: host });
  } catch (error) {
    next(error);
  }
};

/**
 * Soft-delete / deactivate Host from Admin Directory
 */
export const deleteLady = async (req, res, next) => {
  try {
    const { hostId } = req.params;

    if (!mongoose.isValidObjectId(hostId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Host ID format. A valid database ObjectId is required.",
      });
    }

    const host = await Host.findById(hostId).select("+tokenVersion");
    if (!host || host.isDeleted) {
      return res.status(404).json({
        success: false,
        message: "Host record not found or already deactivated.",
      });
    }

    const activeProcessingPayout = await Payout.exists({
      recipientType: "host",
      hostId: host._id,
      status: "processing",
    });
    if (activeProcessingPayout) {
      return res.status(409).json({
        success: false,
        message:
          "Cannot deactivate this host while a bank/UPI payout transfer is currently processing. Sync the payout first.",
      });
    }

    const adminIdentity = getAdminActorIdentity(req);
    const activePeerId = host.currentCallWith;

    host.isDeleted = true;
    host.deletedAt = new Date();
    host.deletedBy = adminIdentity;
    host.status = "deleted";
    host.isOnline = false;
    host.online = false;
    host.isBusy = false;
    host.currentCallWith = null;
    host.tokenVersion = (Number(host.tokenVersion) || 0) + 1;
    await host.save();

    const io = req.app?.get?.("io");
    if (io) {
      io.emit?.("host:status-changed", {
        userId: String(host._id),
        hostId: String(host._id),
        online: false,
        isOnline: false,
        isBusy: false,
      });
      if (activePeerId) {
        io.to?.(`user:${activePeerId}`)?.emit?.("call:ended", {
          reason: "host_deactivated",
          message: "Host profile was deactivated by administration.",
        });
      }
      disconnectUserSocketsSafe(
        req,
        host._id,
        "account_deleted",
        "Your host profile has been deactivated by administration."
      );
    }

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "HOST_DELETED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        hostId: String(host._id),
        hostName: host.name,
        phone: host.phone,
        deletedAt: host.deletedAt,
      },
    }).catch((err) => console.error("[AuditLog Error] deleteLady:", err.message));

    return res.json({
      success: true,
      message: `Host "${host.name}" deactivated and removed successfully from directory.`,
      hostId: String(host._id),
    });
  } catch (error) {
    next(error);
  }
};

export const getClients = async (req, res, next) => {
  try {
    const baseFilter =
      req.query.includeDeleted === "true"
        ? { role: "client" }
        : { role: "client", isDeleted: { $ne: true } };

    const statusParam = String(req.query?.status || "all").trim().toLowerCase();
    const search = String(req.query?.search || "").trim();
    const hasPagingParams = req.query?.page !== undefined || req.query?.limit !== undefined;
    const page = Math.max(1, Number.parseInt(String(req.query?.page || "1"), 10) || 1);
    const defaultLimit = hasPagingParams ? 24 : 100;
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(String(req.query?.limit || defaultLimit), 10) || defaultLimit)
    );
    const skip = (page - 1) * limit;

    const filterClauses = [baseFilter];
    if (statusParam === "banned") {
      filterClauses.push({ isBanned: true });
    } else if (statusParam === "frozen") {
      filterClauses.push({ isWalletFrozen: true, isBanned: { $ne: true } });
    } else if (statusParam === "active") {
      filterClauses.push({ isBanned: { $ne: true } });
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(escaped, "i");
      const searchOr = [{ nickname: rx }, { userCode: rx }, { phone: rx }];
      if (mongoose.isValidObjectId(search)) {
        searchOr.push({ _id: new mongoose.Types.ObjectId(search) });
      }
      filterClauses.push({ $or: searchOr });
    }

    const queryFilter = filterClauses.length > 1 ? { $and: filterClauses } : baseFilter;

    // Privacy enforcement: NEVER return user email addresses in bulk Admin client listings.
    const [clientDocs, total, statsAgg, lifetimePurchasedAgg] = await Promise.all([
      User.find(queryFilter)
        .select("-email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      User.countDocuments(queryFilter),
      User.aggregate([
        { $match: baseFilter },
        {
          $group: {
            _id: null,
            totalClients: { $sum: 1 },
            bannedClients: { $sum: { $cond: [{ $eq: ["$isBanned", true] }, 1, 0] } },
            frozenClients: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ["$isWalletFrozen", true] }, { $ne: ["$isBanned", true] }] },
                  1,
                  0,
                ],
              },
            },
            activeClients: { $sum: { $cond: [{ $ne: ["$isBanned", true] }, 1, 0] } },
          },
        },
      ]),
      PaymentOrder.aggregate([
        { $match: { status: "paid" } },
        { $group: { _id: null, totalCoins: { $sum: { $ifNull: ["$coins", 0] } } } },
      ]),
    ]);

    const clientIds = clientDocs.map((c) => String(c._id));
    const perPageHistoryCap = Math.min(1000, Math.max(100, clientIds.length * 40));

    const [callAgg, orderAgg, callTxs, paidOrders] = clientIds.length
      ? await Promise.all([
          CallTransaction.aggregate([
            { $match: { callerId: { $in: clientIds } } },
            {
              $group: {
                _id: "$callerId",
                totalCalls: { $sum: 1 },
                totalSpentCoins: { $sum: { $ifNull: ["$coinsDeducted", 0] } },
              },
            },
          ]),
          PaymentOrder.aggregate([
            { $match: { userId: { $in: clientIds }, status: "paid" } },
            {
              $group: {
                _id: "$userId",
                totalPurchasedCoins: { $sum: { $ifNull: ["$coins", 0] } },
              },
            },
          ]),
          CallTransaction.find({ callerId: { $in: clientIds } })
            .sort({ createdAt: -1 })
            .limit(perPageHistoryCap)
            .lean(),
          PaymentOrder.find({ userId: { $in: clientIds }, status: "paid" })
            .sort({ createdAt: -1 })
            .limit(perPageHistoryCap)
            .lean(),
        ])
      : [[], [], [], []];

    const callStatsByClient = new Map(callAgg.map((row) => [String(row._id), row]));
    const orderStatsByClient = new Map(orderAgg.map((row) => [String(row._id), row]));

    const callsByClient = new Map();
    for (const tx of callTxs) {
      const uid = String(tx.callerId || "");
      if (!callsByClient.has(uid)) callsByClient.set(uid, []);
      callsByClient.get(uid).push(tx);
    }

    const ordersByClient = new Map();
    for (const order of paidOrders) {
      const uid = String(order.userId || "");
      if (!ordersByClient.has(uid)) ordersByClient.set(uid, []);
      ordersByClient.get(uid).push(order);
    }

    const clients = clientDocs.map((doc) => {
      const clientObj = sanitizeAdminClientPayload(doc);
      const uid = String(doc._id);
      const userCalls = callsByClient.get(uid) || [];
      const userOrders = ordersByClient.get(uid) || [];
      const callStats = callStatsByClient.get(uid);
      const orderStats = orderStatsByClient.get(uid);

      const totalCalls = Number(callStats?.totalCalls) || userCalls.length;
      const totalSpentCoins =
        Number(callStats?.totalSpentCoins) ||
        userCalls.reduce((sum, c) => sum + (Number(c.coinsDeducted) || 0), 0);
      const totalPurchasedCoins =
        Number(orderStats?.totalPurchasedCoins) ||
        userOrders.reduce((sum, o) => sum + (Number(o.coins) || 0), 0);

      const eventsByDate = new Map();
      const pushEvent = (ts, eventObj) => {
        const dateLabel = formatIstDateLabel(ts);
        if (!eventsByDate.has(dateLabel)) {
          eventsByDate.set(dateLabel, []);
        }
        eventsByDate.get(dateLabel).push({ ts: new Date(ts || 0).getTime(), event: eventObj });
      };

      for (const order of userOrders) {
        const ts = order.paidAt || order.createdAt;
        pushEvent(ts, {
          id: String(order.orderId || order._id),
          type: "recharge",
          method: order.paymentMethod || order.gateway || "Cashfree",
          txId: order.orderId,
          coinsAdded: Number(order.coins) || 0,
        });
      }

      for (const call of userCalls) {
        const ts = call.createdAt || call.startTime;
        pushEvent(ts, {
          id: String(call.callId || call._id),
          type: "call",
          callType: call.callType === "video" ? "video" : "audio",
          hostName: call.hostName || "Host",
          duration: formatCallClockDuration(call.durationSeconds),
          durationSeconds: Number(call.durationSeconds) || 0,
          coinsSpent: Number(call.coinsDeducted) || 0,
        });
      }

      const sessions = Array.from(eventsByDate.entries()).map(([date, entries], idx) => {
        entries.sort((a, b) => b.ts - a.ts);
        const earliestTs = entries[entries.length - 1]?.ts;
        const latestTs = entries[0]?.ts;
        const daySeconds = entries.reduce(
          (sum, item) => sum + (Number(item.event.durationSeconds) || 0),
          0
        );
        const dayCoinsSpent = entries.reduce(
          (sum, item) => sum + (item.event.type === "call" ? Number(item.event.coinsSpent) || 0 : 0),
          0
        );

        return {
          id: `session_${uid}_${idx}`,
          date,
          onlineTime: formatIstTimeLabel(earliestTs),
          offlineTime: formatIstTimeLabel(latestTs),
          duration: daySeconds > 0 ? formatDurationMinutesText(daySeconds) : "Recharge Activity",
          coinsSpent: dayCoinsSpent,
          events: entries.map((e) => e.event),
        };
      });

      return {
        ...clientObj,
        totalCalls,
        totalSpentCoins,
        totalPurchasedCoins,
        sessions,
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const st = statsAgg?.[0] || {};

    return res.json({
      success: true,
      clients,
      data: clients,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
      stats: {
        totalClients: Number(st.totalClients) || 0,
        activeClients: Number(st.activeClients) || 0,
        bannedClients: Number(st.bannedClients) || 0,
        frozenClients: Number(st.frozenClients) || 0,
        totalLifetimePurchasedCoins: Number(lifetimePurchasedAgg?.[0]?.totalCoins) || 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

const resolveAdminTargetUser = async (
  userId,
  { includeTokenVersion = false, includeLoginHistory = false } = {}
) => {
  if (!userId) return null;
  const clean = String(userId).trim();
  if (!clean) return null;
  const selects = [];
  if (includeTokenVersion) selects.push("+tokenVersion");
  if (includeLoginHistory) selects.push("+loginHistory");
  const selectSpec = selects.length ? selects.join(" ") : undefined;

  if (mongoose.isValidObjectId(clean)) {
    const q = User.findById(clean);
    const byId = selectSpec ? await q.select(selectSpec) : await q;
    if (byId) return byId;
  }

  const upper = clean.toUpperCase();
  if (USER_CODE_REGEX.test(upper)) {
    const q = User.findOne({ userCode: upper });
    const byCode = selectSpec ? await q.select(selectSpec) : await q;
    if (byCode) return byCode;
  }

  const q = User.findOne({
    $or: [
      { userCode: upper },
      { email: clean.toLowerCase() },
      { nicknameLower: clean.toLowerCase() },
      { nickname: clean },
    ],
  });
  return selectSpec ? await q.select(selectSpec) : await q;
};

export const updateClientCoins = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { coinBalance, adjustment, netAmountINR, fundingSource } = req.body;

    const user = await resolveAdminTargetUser(userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (user.isDeleted) {
      return res.status(400).json({
        success: false,
        message: "Cannot modify coin balance for a deactivated client account.",
      });
    }

    const prevCoins = Math.max(0, Number(user.coinBalance) || 0);
    const prevTotalNet = round2(Math.max(0, Number(user.walletNetValueINR) || 0));
    const prevRewardCoins = Math.min(prevCoins, Math.max(0, Number(user.rewardCoinBalance) || 0));
    const prevRewardNet = round2(
      Math.min(prevTotalNet, Math.max(0, Number(user.rewardNetValueINR) || 0))
    );
    const prevFreeCoins = Math.min(
      Math.max(0, prevCoins - prevRewardCoins),
      Math.max(0, Number(user.freeCoinBalance) || 0)
    );

    if (coinBalance !== undefined) {
      const parsedBalance = Number(coinBalance);
      if (!Number.isFinite(parsedBalance) || parsedBalance < 0 || parsedBalance > 10000000) {
        return res.status(400).json({
          success: false,
          message: "coinBalance must be a valid non-negative number.",
        });
      }
      user.coinBalance = Math.round(parsedBalance);
    } else if (adjustment !== undefined) {
      const parsedAdjustment = Number(adjustment);
      if (!Number.isFinite(parsedAdjustment) || Math.abs(parsedAdjustment) > 10000000) {
        return res.status(400).json({
          success: false,
          message: "adjustment must be a valid number.",
        });
      }
      user.coinBalance = Math.max(0, Math.round(prevCoins + parsedAdjustment));
    } else {
      return res.status(400).json({
        success: false,
        message: "Either coinBalance or adjustment is required.",
      });
    }

    const addedCoins = user.coinBalance - prevCoins;
    const cleanSource = String(fundingSource || "").trim().toLowerCase();
    const adminIdentity = getAdminActorIdentity(req);
    let appliedNetINR = 0;
    let reservedRewardBackingINR = 0;
    let manualOfflinePaidINR = 0;
    const hasExplicitNetInput =
      netAmountINR !== undefined && netAmountINR !== null && String(netAmountINR).trim() !== "";

    if (user.coinBalance === 0) {
      user.walletNetValueINR = 0;
      user.rewardCoinBalance = 0;
      user.rewardNetValueINR = 0;
      user.freeCoinBalance = 0;
    } else if (user.coinBalance < prevCoins && prevCoins > 0) {
      // Scale walletNetValueINR, reward & free buckets proportionally on coin reduction
      const ratio = user.coinBalance / prevCoins;
      const nextRewardCoins = Math.min(user.coinBalance, Math.floor(prevRewardCoins * ratio));
      const nextFreeCoins = Math.min(
        Math.max(0, user.coinBalance - nextRewardCoins),
        Math.floor(prevFreeCoins * ratio)
      );
      const nextRewardNet = round2(prevRewardNet * ratio);
      const nextTotalNet = round2(Math.max(nextRewardNet, prevTotalNet * ratio));
      user.rewardCoinBalance = nextRewardCoins;
      user.freeCoinBalance = nextFreeCoins;
      user.rewardNetValueINR = nextRewardNet;
      user.walletNetValueINR = nextTotalNet;
    } else if (addedCoins > 0 && cleanSource === "reward") {
      if (hasExplicitNetInput && (!Number.isFinite(Number(netAmountINR)) || Number(netAmountINR) <= 0)) {
        return res.status(400).json({
          success: false,
          message: "netAmountINR must be a positive number for reward-backed coin credits.",
        });
      }
      const rewardBackingINR = hasExplicitNetInput
        ? round2(Number(netAmountINR))
        : round2(addedCoins * COIN_TO_INR_RATIO);

      const reservedLedger = await reserveRewardFundINR(rewardBackingINR);
      if (!reservedLedger) {
        return res.status(400).json({
          success: false,
          message: `Insufficient Reward Fund balance to back ${addedCoins} reward coins (requires ₹${rewardBackingINR.toFixed(2)}).`,
        });
      }
      reservedRewardBackingINR = rewardBackingINR;

      user.rewardCoinBalance = Math.min(user.coinBalance, prevRewardCoins + addedCoins);
      user.rewardNetValueINR = round2(prevRewardNet + rewardBackingINR);
      user.walletNetValueINR = round2(prevTotalNet + rewardBackingINR);
      appliedNetINR = rewardBackingINR;
    } else if (addedCoins > 0 && cleanSource === "paid") {
      if (hasExplicitNetInput && (!Number.isFinite(Number(netAmountINR)) || Number(netAmountINR) < 0)) {
        return res.status(400).json({
          success: false,
          message: "netAmountINR must be a non-negative number.",
        });
      }
      const paidBackingINR = hasExplicitNetInput
        ? round2(Number(netAmountINR))
        : round2(addedCoins * COIN_TO_INR_RATIO);

      user.walletNetValueINR = round2(
        Math.max(user.rewardNetValueINR || 0, prevTotalNet + paidBackingINR)
      );
      appliedNetINR = paidBackingINR;
      manualOfflinePaidINR = paidBackingINR;
    } else if (hasExplicitNetInput) {
      // Optional explicit cash backing when Admin credits an offline/manual bank deposit without fundingSource
      const parsedNet = Number(netAmountINR);
      if (!Number.isFinite(parsedNet) || parsedNet < 0) {
        return res.status(400).json({
          success: false,
          message: "netAmountINR must be a non-negative number.",
        });
      }
      user.walletNetValueINR = round2(
        Math.max(user.rewardNetValueINR || 0, (user.walletNetValueINR || 0) + parsedNet)
      );
      appliedNetINR = round2(parsedNet);
      manualOfflinePaidINR = appliedNetINR;
    } else if (addedCoins > 0) {
      // ₹0 promotional / manual bonus coins go into freeCoinBalance so paid ₹/coin valuation is never diluted
      user.freeCoinBalance = Math.min(
        Math.max(0, user.coinBalance - prevRewardCoins),
        prevFreeCoins + addedCoins
      );
    }

    try {
      await user.save();
    } catch (saveErr) {
      if (reservedRewardBackingINR > 0) {
        await refundRewardFundINR(reservedRewardBackingINR).catch(() => {});
      }
      throw saveErr;
    }

    if (manualOfflinePaidINR > 0) {
      await recordManualOfflineDepositInLedger(manualOfflinePaidINR).catch((err) =>
        console.error("[PlatformLedger] recordManualOfflineDepositInLedger error:", err.message)
      );
    }

    const auditAction =
      addedCoins > 0 && cleanSource === "reward"
        ? "ADMIN_MANUAL_REWARD_CREDIT"
        : addedCoins > 0 && cleanSource === "paid"
        ? "ADMIN_MANUAL_PAID_CREDIT"
        : "ADMIN_MANUAL_COIN_UPDATE";

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: auditAction,
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        targetUserId: String(user._id),
        targetUserCode: user.userCode || null,
        previousCoins: prevCoins,
        newCoins: user.coinBalance,
        deltaCoins: addedCoins,
        fundingSource: cleanSource || "manual",
        appliedNetINR,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      fundingSource: cleanSource || "manual",
      appliedNetINR,
      user: sanitizeAdminClientPayload(user),
    });
  } catch (error) {
    next(error);
  }
};

export const banClient = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { isBanned, reason } = req.body;

    const user = await resolveAdminTargetUser(userId, { includeTokenVersion: true });
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (user.isDeleted) {
      return res.status(400).json({
        success: false,
        message: "Cannot modify ban state for a deactivated client account.",
      });
    }

    let newBanState;
    if (isBanned !== undefined) {
      const parsed = parseStrictBoolean(isBanned);
      if (parsed === null) {
        return res.status(400).json({ success: false, message: "isBanned must be a boolean." });
      }
      newBanState = parsed;
    } else {
      newBanState = !user.isBanned;
    }

    user.isBanned = newBanState;
    user.banReason = newBanState
      ? String(reason || "Suspended by Administrator").trim().slice(0, 300)
      : null;
    if (newBanState) {
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    }
    await user.save();

    if (newBanState) {
      disconnectUserSocketsSafe(
        req,
        user._id,
        "account_banned",
        user.banReason || "Your account has been suspended by administration."
      );
      await Report.updateMany(
        { reportedUserId: String(user._id), status: "pending" },
        {
          $set: {
            status: "resolved",
            actionTaken: "Account banned by Administrator",
            resolvedAt: new Date(),
          },
        }
      ).catch(() => {});
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: newBanState ? "CLIENT_BANNED" : "CLIENT_UNBANNED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        targetUserId: String(user._id),
        targetUserCode: user.userCode || null,
        isBanned: user.isBanned,
        reason: user.banReason,
      },
    }).catch((err) => console.error("[AuditLog Error] banClient:", err.message));

    return res.json({ success: true, user: sanitizeAdminClientPayload(user) });
  } catch (error) {
    next(error);
  }
};

const setClientWalletFreezeState = async (req, res, next, frozen) => {
  try {
    const { userId } = req.params;
    const user = await resolveAdminTargetUser(userId);
    if (!user || user.isDeleted) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    user.isWalletFrozen = Boolean(frozen);
    user.frozenCoins = frozen ? Math.max(0, Number(user.coinBalance) || 0) : 0;
    await user.save();

    if (frozen) {
      disconnectUserSocketsSafe(
        req,
        user._id,
        "wallet_frozen",
        "Your wallet has been frozen by administration."
      );
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: frozen ? "CLIENT_WALLET_FROZEN" : "CLIENT_WALLET_UNFROZEN",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        targetUserId: String(user._id),
        targetUserCode: user.userCode || null,
        isWalletFrozen: user.isWalletFrozen,
        frozenCoins: user.frozenCoins,
        reason: req.body?.reason ? String(req.body.reason).trim().slice(0, 300) : null,
      },
    }).catch((err) => console.error("[AuditLog Error] freezeClientWallet:", err.message));

    return res.json({
      success: true,
      user: sanitizeAdminClientPayload(user),
      isWalletFrozen: user.isWalletFrozen,
      frozenCoins: user.frozenCoins,
    });
  } catch (error) {
    next(error);
  }
};

export const freezeClientWallet = (req, res, next) =>
  setClientWalletFreezeState(req, res, next, true);

export const unfreezeClientWallet = (req, res, next) =>
  setClientWalletFreezeState(req, res, next, false);

/**
 * Dedicated Admin User ID Identity Lookup (Single-User Only, Strictly Audit-Logged).
 * This is the ONLY standard Admin surface where a user's email address is revealed,
 * strictly tied to inspecting a specific User ID (RSU-XXXXXX).
 */
export const getClientIdentity = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const user = await resolveAdminTargetUser(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User record not found for this User ID." });
    }

    if (!user.userCode) {
      user.userCode = await User.generateUniqueUserCode();
      await user.save().catch(() => {});
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: String(user._id),
      userRole: "admin",
      action: "ADMIN_VIEW_USER_EMAIL",
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
      details: {
        adminIdentity,
        targetUserId: String(user._id),
        targetUserCode: user.userCode,
        source: "user_id_section",
      },
    }).catch((err) => console.error("[AuditLog Error] getClientIdentity:", err.message));

    return res.json({
      success: true,
      identity: {
        userId: String(user._id),
        userCode: user.userCode,
        nickname: user.nickname,
        email: user.email,
        authProvider: user.authProvider,
        emailVerified: Boolean(user.emailVerified),
        isBanned: Boolean(user.isBanned),
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Soft-delete / deactivate Client User from Admin
 */
export const deleteClient = async (req, res, next) => {
  try {
    const { userId } = req.params;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Client ID format. A valid database ObjectId is required.",
      });
    }

    const user = await User.findById(userId).select("+tokenVersion");
    if (!user || user.isDeleted) {
      return res.status(404).json({
        success: false,
        message: "Client account not found or already deactivated.",
      });
    }

    const adminIdentity = getAdminActorIdentity(req);

    user.isDeleted = true;
    user.deletedAt = new Date();
    user.deletedBy = adminIdentity;
    user.isBanned = true;
    user.banReason = "Account deactivated by Administrator";
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    disconnectUserSocketsSafe(
      req,
      user._id,
      "account_banned",
      "Your account has been deactivated by administration."
    );

    // IT Rules 2021 Rule 3(1)(h): start 180-day (+5 day buffer) post-cancellation retention clock
    const postCancelExpiry = new Date(Date.now() + 185 * 24 * 60 * 60 * 1000);
    await AuditLog.updateMany(
      { userId: String(user._id), expiresAt: null },
      { $set: { expiresAt: postCancelExpiry } }
    ).catch(() => {});

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "CLIENT_DEACTIVATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        clientId: String(user._id),
        targetUserId: String(user._id),
        userCode: user.userCode || null,
        nickname: user.nickname,
        deletedAt: user.deletedAt,
      },
    }).catch((err) => console.error("[AuditLog Error] deleteClient:", err.message));

    return res.json({
      success: true,
      message: `Client account "${user.nickname || user.userCode || "Client"}" deactivated successfully.`,
      userId: String(user._id),
      userCode: user.userCode || null,
    });
  } catch (error) {
    next(error);
  }
};

export const getReports = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query?.status) {
      const cleanStatus = String(req.query.status).trim().toLowerCase();
      if (["pending", "reviewed", "resolved", "dismissed", "warned"].includes(cleanStatus)) {
        filter.status = cleanStatus;
      }
    }

    const search = String(req.query?.search || "").trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(escaped, "i");
      filter.$or = [
        { ticketNumber: rx },
        { complainantName: rx },
        { complainantEmail: rx },
        { complainantPhone: rx },
        { reportedUserId: rx },
        { reason: rx },
        { reasonTag: rx },
        { incidentType: rx },
      ];
    }

    const page = Math.max(1, Number.parseInt(String(req.query?.page || "1"), 10) || 1);
    const limit = Math.min(
      500,
      Math.max(1, Number.parseInt(String(req.query?.limit || "200"), 10) || 200)
    );
    const skip = (page - 1) * limit;

    const [rawReports, total, countsAgg] = await Promise.all([
      Report.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Report.countDocuments(filter),
      Report.aggregate([
        {
          $group: {
            _id: null,
            all: { $sum: 1 },
            pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const userIds = new Set();
    const userCodes = new Set();
    const hostIds = new Set();
    const callIds = new Set();
    for (const r of rawReports) {
      const rawReported = String(r.reportedUserId || "").trim();
      if (mongoose.isValidObjectId(rawReported)) {
        userIds.add(rawReported);
      } else if (/^RSU-\d{6}$/i.test(rawReported)) {
        userCodes.add(rawReported.toUpperCase());
      }
      if (r.reporterRole === "host" && mongoose.isValidObjectId(r.reporterId)) {
        hostIds.add(String(r.reporterId));
      } else if (mongoose.isValidObjectId(r.reporterId)) {
        userIds.add(String(r.reporterId));
      }
      if (r.callId) callIds.add(String(r.callId));
    }

    const userOrClauses = [];
    if (userIds.size) userOrClauses.push({ _id: { $in: Array.from(userIds) } });
    if (userCodes.size) userOrClauses.push({ userCode: { $in: Array.from(userCodes) } });

    const [users, hosts, calls] = await Promise.all([
      userOrClauses.length
        ? User.find({ $or: userOrClauses })
            .select("_id nickname userCode isBanned strikeCount")
            .lean()
        : [],
      hostIds.size
        ? Host.find({ _id: { $in: Array.from(hostIds) } })
            .select("_id name phone status")
            .lean()
        : [],
      callIds.size
        ? CallTransaction.find({ callId: { $in: Array.from(callIds) } })
            .select("callId callType durationSeconds billedSeconds hostId hostName callerName")
            .lean()
        : [],
    ]);

    const userMap = new Map();
    for (const u of users) {
      userMap.set(String(u._id), u);
      if (u.userCode) userMap.set(String(u.userCode).toUpperCase(), u);
    }
    const hostMap = new Map(hosts.map((h) => [String(h._id), h]));
    const callMap = new Map(calls.map((c) => [String(c.callId), c]));

    const reports = rawReports.map((r) => {
      const rawReported = String(r.reportedUserId || "").trim();
      const targetUser =
        userMap.get(rawReported) || userMap.get(rawReported.toUpperCase()) || null;
      const reporterHost =
        r.reporterRole === "host"
          ? hostMap.get(String(r.reporterId || ""))
          : null;
      const reporterUser =
        r.reporterRole !== "host"
          ? userMap.get(String(r.reporterId || ""))
          : null;
      const matchedCall = r.callId ? callMap.get(String(r.callId)) : null;
      const durationSec = Number(matchedCall?.billedSeconds ?? matchedCall?.durationSeconds) || 0;

      return {
        ...r,
        id: String(r._id),
        source: r.source || "in_call_report",
        ticketNumber: r.ticketNumber || null,
        complainantName: r.complainantName || null,
        complainantEmail: r.complainantEmail || null,
        complainantPhone: r.complainantPhone || null,
        incidentType: r.incidentType || null,
        timestamp: r.createdAt,
        hostName:
          reporterHost?.name ||
          matchedCall?.hostName ||
          (r.reporterRole === "host" ? "Host" : null),
        reporterName:
          reporterHost?.name || reporterUser?.nickname || r.reporterRole || "Reporter",
        userName: targetUser?.nickname || matchedCall?.callerName || "Client",
        userCode: targetUser?.userCode || null,
        hasLinkedUserAccount: Boolean(targetUser),
        resolvedTargetUserId: targetUser ? String(targetUser._id) : null,
        targetIsBanned: Boolean(targetUser?.isBanned),
        targetStrikeCount: Number(targetUser?.strikeCount) || 0,
        callType: matchedCall?.callType || null,
        callDuration: matchedCall ? formatCallClockDuration(durationSec) : null,
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const c = countsAgg?.[0] || {};

    return res.json({
      success: true,
      reports,
      data: reports,
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
      counts: {
        all: Number(c.all) || 0,
        pending: Number(c.pending) || 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const resolveReport = async (req, res, next) => {
  try {
    const { reportId } = req.params;
    const { actionTaken, status = "resolved" } = req.body;

    if (!mongoose.isValidObjectId(reportId)) {
      return res.status(400).json({ success: false, message: "Invalid report ID format." });
    }

    const nextStatus = String(status || "resolved").trim().toLowerCase();
    if (!["resolved", "dismissed"].includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: "Report status must be 'resolved' or 'dismissed'.",
      });
    }

    const cleanAction =
      actionTaken !== undefined && actionTaken !== null
        ? String(actionTaken).trim().slice(0, 300)
        : undefined;

    const report = await Report.findByIdAndUpdate(
      reportId,
      { status: nextStatus, ...(cleanAction !== undefined ? { actionTaken: cleanAction } : {}), resolvedAt: new Date() },
      { new: true }
    );

    if (!report) {
      return res.status(404).json({ success: false, message: "Report not found." });
    }

    // When dismissing a false/unsubstantiated report, recalculate the user's active strike count
    // so dismissed reports are strictly excluded from the 3-strike auto-ban policy.
    let targetStrikeCount = null;
    if (nextStatus === "dismissed" && report.reportedUserId) {
      const targetUser = await resolveAdminTargetUser(report.reportedUserId);
      if (targetUser && !targetUser.isDeleted) {
        const targetIds = Array.from(
          new Set([String(targetUser._id), String(report.reportedUserId)].filter(Boolean))
        );
        const distinctReporters = await Report.distinct("reporterId", {
          reportedUserId: { $in: targetIds },
          source: { $in: ["in_call_report", "host_block", "admin"] },
          status: { $ne: "dismissed" },
        });
        targetStrikeCount = distinctReporters.length;
        if (Number(targetUser.strikeCount || 0) !== targetStrikeCount) {
          targetUser.strikeCount = targetStrikeCount;
          await targetUser.save().catch(() => {});
        }
      }
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: nextStatus === "dismissed" ? "REPORT_DISMISSED" : "REPORT_RESOLVED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        reportId: String(report._id),
        reportedUserId: report.reportedUserId,
        status: nextStatus,
        actionTaken: cleanAction || null,
        ...(targetStrikeCount !== null ? { recalculatedStrikeCount: targetStrikeCount } : {}),
      },
    }).catch(() => {});

    return res.json({
      success: true,
      report,
      ...(targetStrikeCount !== null ? { targetStrikeCount } : {}),
    });
  } catch (error) {
    next(error);
  }
};

export const warnReport = async (req, res, next) => {
  try {
    const { reportId } = req.params;
    if (!mongoose.isValidObjectId(reportId)) {
      return res.status(400).json({ success: false, message: "Invalid report ID format." });
    }

    const actionTaken = String(
      req.body?.actionTaken || "Official Warning Issued by Moderator"
    )
      .trim()
      .slice(0, 300);

    // Atomic status: "pending" transition prevents duplicate strike stacking on repeated clicks
    const report = await Report.findOneAndUpdate(
      { _id: reportId, status: "pending" },
      { $set: { status: "warned", actionTaken, resolvedAt: new Date() } },
      { new: true }
    );

    if (!report) {
      const existing = await Report.findById(reportId).lean();
      if (!existing) {
        return res.status(404).json({ success: false, message: "Report not found." });
      }
      return res.status(400).json({
        success: false,
        message: `Report has already been processed with status '${existing.status}'.`,
      });
    }

    const targetUser = await resolveAdminTargetUser(report.reportedUserId);
    if (targetUser && !targetUser.isDeleted) {
      await User.findByIdAndUpdate(targetUser._id, { $inc: { strikeCount: 1 } });
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "REPORT_WARNING_ISSUED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        reportId: String(report._id),
        reportedUserId: report.reportedUserId,
        targetUserId: targetUser ? String(targetUser._id) : report.reportedUserId,
        actionTaken,
      },
    }).catch((err) => console.error("[AuditLog Error] warnReport:", err.message));

    return res.json({ success: true, report });
  } catch (error) {
    next(error);
  }
};

export const getUserAuditTrail = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const user = await resolveAdminTargetUser(userId, { includeLoginHistory: true });

    if (!user) {
      return res.status(404).json({ success: false, message: "User record not found." });
    }

    if (!user.userCode) {
      user.userCode = await User.generateUniqueUserCode();
      await user.save().catch(() => {});
    }

    const userIdStr = user._id.toString();
    const adminIdentity = getAdminActorIdentity(req);

    // Record every Law Enforcement Dossier access (which includes email) in AuditLog
    await AuditLog.create({
      userId: userIdStr,
      userRole: "admin",
      action: "ADMIN_VIEW_LE_DOSSIER",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        adminIdentity,
        targetUserId: userIdStr,
        targetUserCode: user.userCode || null,
        source: "law_enforcement_dossier",
      },
    }).catch((err) => console.error("[AuditLog Error] getUserAuditTrail:", err.message));

    const [reports, auditLogs, calls, payments] = await Promise.all([
      Report.find({ reportedUserId: userIdStr }).sort({ createdAt: -1 }).limit(200).lean(),
      AuditLog.find({
        $or: [
          { userId: userIdStr },
          { "details.targetUserId": userIdStr },
          { "details.clientId": userIdStr },
          { "details.reportedUserId": userIdStr },
        ],
      })
        .sort({ createdAt: -1 })
        .limit(500)
        .lean(),
      CallTransaction.find({ callerId: userIdStr }).sort({ createdAt: -1 }).limit(500).lean(),
      PaymentOrder.find({ userId: userIdStr }).sort({ createdAt: -1 }).limit(500).lean(),
    ]);

    const legalDeclarations = [];
    if (user.is18PlusVerified) {
      legalDeclarations.push("Affirmative consent recorded that user is 18 years of age or older");
    } else {
      legalDeclarations.push("18+ age verification flag not recorded on account");
    }
    if (user.termsAccepted) {
      legalDeclarations.push(
        "Agreement recorded to RoseSparke Intermediary Guidelines & Section 79 IT Act terms"
      );
      legalDeclarations.push(
        "Acknowledgment recorded that CSAM, harassment, and non-consensual recordings result in immediate law enforcement referral"
      );
    } else {
      legalDeclarations.push("Platform terms acceptance flag not recorded on account");
    }

    const generatedAt = new Date().toISOString();
    const dossierPayload = {
      complianceCertificate: {
        title: "CERTIFICATE OF COMPLIANCE & LAW ENFORCEMENT AUDIT DOSSIER",
        statutoryAuthority:
          "Information Technology Act, 2000 (Section 79) & Intermediary Guidelines Rules 2021",
        dataRetentionStandard: "Rule 3(1)(h) 180-Day Data Retention Standard",
        platformName: "RoseSparke Live Audio/Video Intermediary",
        transmissionMode: "End-to-End P2P WebRTC (DTLS 1.2 / SRTP 128-bit AES)",
        serverMediaStorage:
          "ZERO (No raw audio/video frames are stored, recorded, or intercepted by RoseSparke servers)",
        generatedAt,
      },
      userRegistration: {
        userId: user._id,
        userCode: user.userCode || null,
        email: user.email,
        nickname: user.nickname,
        role: user.role,
        authProvider: user.authProvider,
        createdAt: user.createdAt,
        currentCoinBalance: user.coinBalance,
        isBanned: user.isBanned,
        banReason: user.banReason,
        strikeCount: user.strikeCount || 0,
      },
      legalConsentAndAgeVerification: {
        is18PlusVerified: Boolean(user.is18PlusVerified),
        termsAccepted: Boolean(user.termsAccepted),
        termsAcceptedAt: user.termsAcceptedAt || null,
        signupIpAddress: user.signupIpAddress || user.ipAddress || "Not Recorded",
        legalDeclarations,
      },
      accessAndLoginHistory: Array.isArray(user.loginHistory) ? user.loginHistory : [],
      securityAuditTrail: auditLogs,
      incidentReportsAgainstUser: reports.map((r) => ({
        ...r,
        timestamp: r.createdAt,
      })),
      callTransactionRecords: calls.map((c) => ({
        callId: c.callId,
        hostId: c.hostId,
        durationMinutes: c.billedMinutes,
        billedRupees: c.totalBilledRupees,
        hostEarningsRupees: c.hostEarningsRupees,
        adminCommissionRupees: c.adminCommissionRupees,
        rewardsRupees: c.rewardsRupees || 0,
        rewardFundRupees: c.rewardsRupees || 0,
        gatewayRupees: c.gatewayRupees || 0,
        cashfreeFeeRupees: c.gatewayRupees || 0,
        status: c.status,
        timestamp: c.createdAt,
      })),
      financialPaymentOrders: payments.map((p) => ({
        orderId: p.orderId,
        paymentSessionId: p.paymentSessionId || null,
        paymentId: p.paymentId,
        gateway: p.gateway || "Cashfree",
        amount: p.amount,
        coinsAwarded: p.coins,
        status: p.status,
        timestamp: p.createdAt,
      })),
    };

    const custodyHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(dossierPayload))
      .digest("hex");

    const dossier = {
      ...dossierPayload,
      complianceCertificate: {
        ...dossierPayload.complianceCertificate,
        custodyHash: `sha256:${custodyHash}`,
      },
    };

    return res.json({ success: true, dossier });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Admin Payout Bank/UPI Settings (Masked) & Emergency Pause State
 */
export const getAdminPayoutSettings = async (req, res, next) => {
  try {
    const ledger = await getMainLedger();
    const { masked } = getResolvedAdminPayoutAccount(ledger);
    return res.json({
      success: true,
      adminPayoutAccount: masked,
      autoPayoutsPaused: Boolean(ledger?.autoPayoutsPaused),
      autoPayoutsPausedReason: ledger?.autoPayoutsPausedReason || "",
      autoPayoutsPausedAt: ledger?.autoPayoutsPausedAt || null,
      payoutMinEnabled: getHostPayoutMinConfig().enabled,
      payoutMinAmount: getHostPayoutMinConfig().minAmount,
      configuredPayoutMinAmount: getHostPayoutMinConfig().configuredAmount,
      payoutDailyAutoLimitINR: getPayoutDailyAutoLimit(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update Admin Payout Bank/UPI Settings & Emergency Auto-Payout Pause Toggle
 */
export const updateAdminPayoutSettingsController = async (req, res, next) => {
  try {
    const updated = await updateAdminPayoutSettings(req.body || {});
    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_PAYOUT_SETTINGS_UPDATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        autoPayoutsPaused: updated.autoPayoutsPaused,
        autoPayoutsPausedReason: updated.autoPayoutsPausedReason || null,
        preferredMethod: updated.adminPayoutAccount?.preferredMethod || null,
        bankAccountMasked: updated.adminPayoutAccount?.bankAccount || null,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      message: "Admin payout settings updated successfully.",
      adminPayoutAccount: updated.adminPayoutAccount,
      autoPayoutsPaused: updated.autoPayoutsPaused,
      autoPayoutsPausedReason: updated.autoPayoutsPausedReason,
      autoPayoutsPausedAt: updated.autoPayoutsPausedAt,
    });
  } catch (error) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ success: false, message: error.message });
    }
    next(error);
  }
};

/**
 * Admin Instant Self-Withdrawal via Cashfree Payouts V2
 */
export const adminWithdraw = async (req, res, next) => {
  try {
    const adminIdentity = String(
      req.admin?._id || req.admin?.id || req.admin?.username || req.user?.id || "admin"
    );
    const idempotencyKey =
      req.body?.idempotencyKey || req.headers?.["idempotency-key"] || null;
    const result = await initiateAdminWithdrawal({
      amount: req.body?.amount,
      adminIdentity,
      idempotencyKey,
      io: req.app?.get?.("io"),
      req,
    });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
};

/**
 * Admin Manual Trigger for Queued Pending Host Payout
 */
export const triggerAdminPayout = async (req, res, next) => {
  try {
    const { payoutId } = req.params;
    const adminIdentity = String(
      req.admin?._id || req.admin?.id || req.admin?.username || req.user?.id || "admin"
    );
    const result = await triggerPendingHostPayout({
      payoutId,
      adminIdentity,
      adminNotes: req.body?.adminNotes,
      io: req.app?.get?.("io"),
      req,
    });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
};

/**
 * List all Host & Admin Payout Requests for Admin Moderation (with Pagination)
 */
export const getAdminPayouts = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query?.recipientType && ["host", "admin"].includes(String(req.query.recipientType))) {
      filter.recipientType = String(req.query.recipientType);
    }
    if (req.query?.status) {
      filter.status = String(req.query.status).trim().toLowerCase();
    }

    const page = Math.max(1, Number.parseInt(String(req.query?.page || "1"), 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(String(req.query?.limit || "50"), 10) || 50)
    );
    const skip = (page - 1) * limit;

    const [payouts, total, ledger, pendingReviewCount] = await Promise.all([
      Payout.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Payout.countDocuments(filter),
      getMainLedger(),
      Payout.countDocuments({ status: "pending", requiresAdminReview: true }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      success: true,
      payouts,
      total,
      page,
      limit,
      totalPages,
      hasMore: skip + payouts.length < total,
      autoPayoutsPaused: Boolean(ledger?.autoPayoutsPaused),
      pendingReviewCount,
      payoutMinEnabled: getHostPayoutMinConfig().enabled,
      payoutMinAmount: getHostPayoutMinConfig().minAmount,
      configuredPayoutMinAmount: getHostPayoutMinConfig().configuredAmount,
      payoutLiquidityAlert: ledger?.payoutLiquidityAlert?.active
        ? ledger.payoutLiquidityAlert
        : { active: false },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Admin On-Demand Cashfree Live Status Sync for a single "processing" payout
 */
export const syncAdminPayoutStatus = async (req, res, next) => {
  try {
    const { payoutId } = req.params;
    const result = await syncSinglePayoutStatusWithCashfree(payoutId, {
      io: req.app?.get?.("io"),
    });
    const statusCode = result.statusCode || 200;
    return res.status(statusCode).json({
      success: statusCode < 400,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Admin Batch Sync for all stuck "processing" payouts against Cashfree Payouts V2
 */
export const syncAllProcessingPayouts = async (req, res, next) => {
  try {
    const minAgeMs =
      req.body?.minAgeMs !== undefined ? Math.max(0, Number(req.body.minAgeMs) || 0) : 0;
    const limit = Math.min(100, Math.max(1, Number(req.body?.limit) || 30));
    const result = await reconcileStuckProcessingPayouts({
      minAgeMs,
      limit,
      io: req.app?.get?.("io"),
    });
    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Moderate Payout Request (Trigger Transfer, Complete with UTR, or Reject/Reverse with Atomic Single Refund)
 */
export const updatePayoutStatus = async (req, res, next) => {
  try {
    const { payoutId } = req.params;
    const { status, adminNotes, triggerTransfer, utr } = req.body;

    const cleanStatus = String(status || "").trim().toLowerCase();
    if (
      !["pending", "processing", "completed", "rejected", "failed", "reversed"].includes(
        cleanStatus
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid payout status. Allowed values: pending, processing, completed, rejected, failed, reversed.",
      });
    }

    let payout = await Payout.findOne({ payoutId });
    if (!payout && mongoose.isValidObjectId(payoutId)) {
      payout = await Payout.findById(payoutId);
    }
    if (!payout) {
      return res.status(404).json({ success: false, message: "Payout record not found." });
    }

    const previousStatus = payout.status;
    const isAllowedPostCompletionReversal =
      previousStatus === "completed" && cleanStatus === "reversed";

    if (
      ["completed", "rejected", "failed", "reversed"].includes(previousStatus) &&
      cleanStatus !== previousStatus &&
      !isAllowedPostCompletionReversal
    ) {
      return res.status(400).json({
        success: false,
        message: `Payout is already in terminal status '${previousStatus}'.`,
      });
    }

    if (cleanStatus === previousStatus) {
      return res.json({ success: true, payout });
    }

    // Never allow manually downgrading or cancelling an in-flight gateway 'processing' payout without live Cashfree sync
    if (
      previousStatus === "processing" &&
      ["pending", "rejected", "failed", "reversed"].includes(cleanStatus)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Cannot manually override an in-flight 'processing' payout. Run Live Cashfree Sync first so the gateway confirms whether the transfer failed or succeeded.",
      });
    }

    const io = req.app?.get?.("io");
    const adminIdentity = getAdminActorIdentity(req);

    if (["rejected", "failed", "reversed"].includes(cleanStatus)) {
      const refundRes = await refundPayoutAtomically(payout._id, {
        terminalStatus: cleanStatus,
        reason: adminNotes || `Marked ${cleanStatus} by Administrator`,
        adminNotes,
        io,
      });
      if (!refundRes.refunded) {
        return res.status(400).json({
          success: false,
          message: `Payout could not be updated from status '${refundRes.payout?.status}'.`,
        });
      }

      await AuditLog.create({
        userId: adminIdentity,
        userRole: "admin",
        action: "ADMIN_MANUAL_PAYOUT_REFUNDED",
        ipAddress: req.ip || "Unknown",
        userAgent: req.headers?.["user-agent"] || "Admin Portal",
        details: {
          payoutId: refundRes.payout.payoutId,
          recipientType: refundRes.payout.recipientType,
          amount: refundRes.payout.amount,
          previousStatus,
          nextStatus: cleanStatus,
          wasCompletedReversal: Boolean(refundRes.wasCompletedReversal),
          adminNotes: adminNotes || null,
        },
      }).catch(() => {});

      return res.json({
        success: true,
        refunded: true,
        wasCompletedReversal: Boolean(refundRes.wasCompletedReversal),
        payout: refundRes.payout,
        remainingBalance: refundRes.remainingBalance,
      });
    }

    if (cleanStatus === "processing" && previousStatus === "pending" && triggerTransfer !== false) {
      const triggerRes = await triggerPendingHostPayout({
        payoutId: payout.payoutId,
        adminIdentity,
        adminNotes,
        io,
        req,
      });
      return res.status(triggerRes.statusCode).json(triggerRes.body);
    }

    if (cleanStatus === "completed") {
      const cleanUtr = String(utr || "").trim();
      if (cleanUtr.length < 4) {
        return res.status(400).json({
          success: false,
          message:
            "A valid bank UTR / transaction reference (at least 4 characters) is required to manually mark a payout as completed.",
        });
      }
      const completeRes = await completePayoutAtomically(payout._id, {
        utr: cleanUtr,
        adminNotes,
        io,
      });
      if (!completeRes.completed) {
        return res.status(400).json({
          success: false,
          message: `Payout is already in terminal status '${completeRes.payout?.status}'.`,
        });
      }

      await AuditLog.create({
        userId: adminIdentity,
        userRole: "admin",
        action: "ADMIN_MANUAL_PAYOUT_COMPLETED",
        ipAddress: req.ip || "Unknown",
        userAgent: req.headers?.["user-agent"] || "Admin Portal",
        details: {
          payoutId: completeRes.payout.payoutId,
          recipientType: completeRes.payout.recipientType,
          amount: completeRes.payout.amount,
          utr: cleanUtr,
          adminNotes: adminNotes || null,
        },
      }).catch(() => {});

      return res.json({ success: true, payout: completeRes.payout });
    }

    payout.status = cleanStatus;
    if (adminNotes !== undefined) payout.adminNotes = adminNotes;
    await payout.save();

    return res.json({ success: true, payout });
  } catch (error) {
    next(error);
  }
};

export const retryAdminPayout = async (req, res, next) => {
  try {
    const { payoutId } = req.params;
    const { adminNotes } = req.body || {};
    const io = req.app?.get?.("io");
    const adminIdentity = getAdminActorIdentity(req);
    const result = await retryFailedPayout({
      payoutId,
      adminIdentity,
      adminNotes,
      io,
      req,
    });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
};

export default {
  getAdminLoginStatus,
  adminLogin,
  adminLogout,
  adminChangePassword,
  getMetrics,
  getDashboard,
  getIstDateRange,
  getIncome,
  getAdminPayoutSettings,
  updateAdminPayoutSettingsController,
  adminWithdraw,
  triggerAdminPayout,
  retryAdminPayout,
  registerLady,
  getHostInvites,
  revokeHostInvite,
  deleteHostInvite,
  getLadies,
  updateLady,
  deleteLady,
  getClients,
  updateClientCoins,
  banClient,
  freezeClientWallet,
  unfreezeClientWallet,
  deleteClient,
  getClientIdentity,
  getReports,
  resolveReport,
  warnReport,
  getUserAuditTrail,
  getAdminPayouts,
  syncAdminPayoutStatus,
  syncAllProcessingPayouts,
  updatePayoutStatus,
};
