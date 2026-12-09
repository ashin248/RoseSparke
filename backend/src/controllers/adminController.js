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
} from "../models/PlatformLedger.js";
import {
  callPricing,
  getSplitConfig,
  COIN_TO_INR_RATIO,
  round2,
} from "../config/pricing.js";
import {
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
  completePayoutAtomically,
  refundPayoutAtomically,
  syncSinglePayoutStatusWithCashfree,
  reconcileStuckProcessingPayouts,
} from "../services/payoutService.js";
import { generateEncryptedInviteToken } from "../utils/cryptoHelper.js";
import { generateToken, isWeakAdminPassword } from "../utils/tokenGenerator.js";
import {
  DEFAULT_CLIENT_AVATAR,
  USER_CODE_REGEX,
  isSafeImageUrl,
  isValidPhoneNumber,
} from "../utils/validationHelper.js";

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

const getCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});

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
    message: "Admin Login Portal Ready. Submit POST with username and password.",
    authMethod: "POST",
    defaultUsername: "admin",
  });
};

export const adminLogin = async (req, res, next) => {
  try {
    const { username, password } = req.body;
    const cleanUser =
      (typeof username === "string" ? username : "admin").trim().toLowerCase() || "admin";
    const cleanPass = typeof password === "string" ? password.trim() : "";

    if (!cleanPass) {
      return res.status(401).json({
        success: false,
        message: "Invalid administrator credentials.",
      });
    }

    let adminDoc = await Admin.findOne({ username: cleanUser });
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
      }
    }

    if (!isMatch) {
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
      tokenVersion: adminDoc.tokenVersion || 0,
    });

    res.cookie("rosesparke_admin_token", token, {
      ...getCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.cookie("rosesparke_token", token, {
      ...getCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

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

export const adminLogout = (req, res) => {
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

    if (process.env.NODE_ENV === "production") {
      if (isWeakAdminPassword(cleanNew)) {
        return res.status(400).json({
          success: false,
          message:
            "New admin password must be at least 8 characters and cannot be a common default.",
        });
      }
    } else if (cleanNew.length < 8) {
      return res.status(400).json({ success: false, message: "New password must be at least 8 characters." });
    }

    let adminDoc =
      req.admin?._id && mongoose.isValidObjectId(req.admin._id)
        ? await Admin.findById(req.admin._id)
        : null;
    if (!adminDoc) {
      adminDoc = await Admin.findOne({ username: targetUser });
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
      });
    } else {
      adminDoc.password = hashedPassword;
      adminDoc.tokenVersion = (Number(adminDoc.tokenVersion) || 0) + 1;
      await adminDoc.save();
    }

    return res.json({ success: true, message: "Admin password updated successfully." });
  } catch (error) {
    next(error);
  }
};

export const getMetrics = async (req, res, next) => {
  try {
    const [totalClients, totalHosts, onlineHosts, totalCalls, payments] =
      await Promise.all([
        User.countDocuments({ role: "client" }),
        Host.countDocuments({ status: "active" }),
        Host.countDocuments({ $or: [{ isOnline: true }, { online: true }] }),
        CallTransaction.countDocuments(),
        PaymentOrder.find({ status: "paid" }),
      ]);

    const totalRevenue = payments.reduce((acc, p) => acc + (p.amount || 0), 0);

    const summaryData = {
      totalClients,
      totalHosts,
      onlineHosts,
      activeHosts: onlineHosts,
      totalCalls,
      totalRevenue: Number(totalRevenue.toFixed(2)),
      systemStatus: "online",
      timestamp: new Date().toISOString(),
    };

    return res.json({
      success: true,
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

export const getIstDateRange = ({ filter = "today", date = null, now = new Date() } = {}) => {
  if (date) {
    const rawDate = String(date).trim();
    const dateOnlyMatch = ISO_DATE_ONLY_REGEX.exec(rawDate);
    if (dateOnlyMatch) {
      const year = Number(dateOnlyMatch[1]);
      const month = Number(dateOnlyMatch[2]) - 1;
      const day = Number(dateOnlyMatch[3]);
      const check = new Date(Date.UTC(year, month, day));
      if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month ||
        check.getUTCDate() !== day
      ) {
        return { valid: false, startDate: null, endDate: null };
      }
      return {
        valid: true,
        startDate: istStartOfDay(year, month, day),
        endDate: istEndOfDay(year, month, day),
      };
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
  // Default: "today" in IST
  return {
    valid: true,
    startDate: istStartOfDay(year, month, day),
    endDate: istEndOfDay(year, month, day),
  };
};

export const getIncome = async (req, res, next) => {
  try {
    const { filter = "today", date } = req.query;
    const { valid, startDate, endDate } = getIstDateRange({ filter, date });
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

    const [
      calls,
      payments,
      allHosts,
      mainLedger,
      walletAgg,
      pendingReviewPayoutsCount,
      periodPayouts,
      unreconciledOrdersCount,
    ] = await Promise.all([
      CallTransaction.find(queryFilter).sort({ createdAt: -1 }),
      PaymentOrder.find(paymentFilter).sort({ paidAt: -1, createdAt: -1 }),
      Host.find({ status: "active" }),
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
    let clientDepositNet = 0;

    const depositUserObjectIds = Array.from(
      new Set(
        payments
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

    const depositTransactions = payments.map((p) => {
      const gross = round2(p.amount || 0);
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
          ? round2(Math.max(0, gross - p.netAmountINR))
          : round2(gross * (activeSplitCfg.cashfreeFeePercent / 100));
      const net =
        p.netAmountINR !== undefined && p.netAmountINR !== null && p.netAmountINR > 0
          ? round2(p.netAmountINR)
          : round2(Math.max(0, gross - fee));

      clientDepositGross += gross;
      cashfreeFeesActual += fee;
      clientDepositNet += net;

      const rawUserId = String(p.userId || "").trim();
      const matchedDepositUser = depositUserMap.get(rawUserId);
      const safeUserDisplay =
        matchedDepositUser?.userCode ||
        matchedDepositUser?.nickname ||
        (rawUserId && !rawUserId.includes("@") ? rawUserId : "Client");

      return {
        id: p.orderId,
        user: safeUserDisplay,
        userCode: matchedDepositUser?.userCode || null,
        userNickname: matchedDepositUser?.nickname || null,
        pack: `Package (${p.coins} coins)`,
        amount: `₹${gross}`,
        grossAmount: gross,
        gatewayFeeINR: fee,
        serviceChargeINR: round2(p.serviceChargeINR || 0),
        serviceTaxINR: round2(p.serviceTaxINR || 0),
        netAmountINR: net,
        feeSource: p.feeSource || "estimated_pending_settlement",
        feeReconciled: Boolean(p.feeReconciled),
        paymentGroup: p.paymentGroup || null,
        bankReference: p.bankReference || null,
        gateway: p.gateway || "Cashfree",
        paymentMethod: p.paymentMethod || "Cashfree Checkout",
        status: p.refundStatus === "SUCCESS" ? "Refunded" : "Success",
        timestamp: p.paidAt || p.createdAt,
      };
    });

    clientDepositGross = round2(clientDepositGross);
    cashfreeFeesActual = round2(cashfreeFeesActual);
    clientDepositNet = round2(clientDepositNet);

    const cashfreeFeesTotal = round2(cashfreeFeesActual + callGatewayFees);
    const rewardFundAvailable = round2(
      Math.max(0, Number(mainLedger?.rewardFundAvailableINR) || 0)
    );
    const unspentUserWalletLiabilityINR = round2(
      Math.max(0, Number(walletAgg?.[0]?.totalNetINR) || 0)
    );

    // Group calls by host to compute activeHostsToday
    const hostCallMap = new Map();
    calls.forEach((c) => {
      const hid = String(c.hostId);
      if (!hostCallMap.has(hid)) {
        hostCallMap.set(hid, {
          calls: [],
          totalCoins: 0,
          hostEarnings: 0,
          ownerEarnings: 0,
        });
      }
      const entry = hostCallMap.get(hid);
      entry.calls.push(c);
      entry.totalCoins += c.coinsDeducted || 0;
      entry.hostEarnings += c.hostEarningsRupees || 0;
      entry.ownerEarnings += c.adminCommissionRupees || 0;
    });

    const activeHostsToday = [];
    const inactiveHostsToday = [];

    allHosts.forEach((h) => {
      const hid = String(h._id);
      const isOnline = Boolean(h.isOnline || h.online);
      const statusStr = h.isBusy ? "busy" : isOnline ? "online" : "offline";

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
      } else {
        inactiveHostsToday.push({
          hostId: hid,
          name: h.name,
          avatar: h.image || h.avatar,
          status: statusStr,
        });
      }
    });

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
        }
      : { active: false, message: "", payoutId: null, amountINR: 0, triggeredAt: null };
    const sanitizedLedger = mainLedger
      ? {
          ...mainLedger,
          adminPayoutAccount: maskedAdminPayoutAccount,
        }
      : null;

    return res.json({
      success: true,
      ownerTotalIncome: round2(adminCommission),
      hostTotalIncome: round2(hostShare),
      clientDepositIncome: clientDepositGross,
      clientDepositGross,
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
      totalAdminEarnedINR: round2(Number(mainLedger?.totalAdminEarnedINR) || 0),
      totalAdminWithdrawnINR: round2(Number(mainLedger?.totalAdminWithdrawnINR) || 0),
      totalAdminPendingWithdrawINR: round2(Number(mainLedger?.totalAdminPendingWithdrawINR) || 0),
      totalPayoutFeesINR: round2(Number(mainLedger?.totalPayoutFeesINR) || 0),
      totalHostWithdrawnINR: round2(Number(mainLedger?.totalHostWithdrawnINR) || 0),
      periodPayoutFeesINR,
      periodHostWithdrawnINR,
      periodAdminWithdrawnINR,
      unreconciledOrdersCount,
      autoPayoutsPaused: Boolean(mainLedger?.autoPayoutsPaused),
      autoPayoutsPausedReason: mainLedger?.autoPayoutsPausedReason || "",
      payoutMinAmount: getPayoutMinAmount(),
      payoutDailyAutoLimitINR: getPayoutDailyAutoLimit(),
      adminPayoutAccount: maskedAdminPayoutAccount,
      pendingReviewPayoutsCount,
      splitConfig: getSplitConfig(),
      ledger: sanitizedLedger,
      activeHostsToday,
      inactiveHostsToday,
      depositTransactions,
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
        unspentUserWalletLiabilityINR,
        totalCalls: calls.length,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getRegisterLadyInfo = async (req, res, next) => {
  try {
    const recentInvites = await HostInvite.find({ hiddenFromAdmin: { $ne: true } })
      .sort({ createdAt: -1 })
      .limit(20);
    return res.json({
      success: true,
      message: "Register Lady / Host Onboarding Portal Endpoint Ready. Submit POST to generate invite.",
      schema: {
        name: "string (optional/recommended)",
        phone: "string (required, e.g. +919876543210)",
        pin: "string (optional 4-digit PIN)",
        validity: "string ('24h' | '48h' | '7d')",
      },
      recentInvites,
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
      (req.get?.("host") ? `${req.protocol || "https"}://${req.get("host")}` : "http://localhost:8956");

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

    const recentCalls = hostIds.length
      ? await CallTransaction.find({ hostId: { $in: hostIds } })
          .sort({ createdAt: -1 })
          .limit(3000)
          .lean()
      : [];

    const callsByHost = new Map();
    for (const tx of recentCalls) {
      const hid = String(tx.hostId || "");
      if (!callsByHost.has(hid)) callsByHost.set(hid, []);
      callsByHost.get(hid).push(tx);
    }

    const ladies = hostDocs.map((doc) => {
      const hostObj = doc.toJSON();
      const hid = String(doc._id);
      const txs = callsByHost.get(hid) || [];
      if (txs.length === 0) {
        return hostObj;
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
    const ALLOWED_LADY_FIELDS = [
      "name",
      "age",
      "bio",
      "phone",
      "avatar",
      "image",
      "images",
      "languages",
      "interests",
      "servicePreference",
      "serviceType",
      "ratePerMinute",
      "isOnline",
      "online",
      "isBusy",
      "status",
      "upiId",
      "bankDetails",
    ];
    const updateData = {};
    for (const key of ALLOWED_LADY_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(rawBody, key) && rawBody[key] !== undefined) {
        updateData[key] = rawBody[key];
      }
    }

    if (updateData.image !== undefined || updateData.avatar !== undefined) {
      const resolvedImg = String(updateData.image || updateData.avatar || "").trim();
      if (resolvedImg) {
        if (!isSafeImageUrl(resolvedImg)) {
          return res.status(400).json({
            success: false,
            message: "Invalid host photo URL format.",
          });
        }
        updateData.image = resolvedImg;
        updateData.avatar = resolvedImg;
      }
    }

    if (updateData.isOnline !== undefined || updateData.online !== undefined) {
      const onlineBool =
        updateData.isOnline !== undefined ? Boolean(updateData.isOnline) : Boolean(updateData.online);
      updateData.isOnline = onlineBool;
      updateData.online = onlineBool;
    }

    if (updateData.servicePreference !== undefined || updateData.serviceType !== undefined) {
      const rawPref = String(updateData.servicePreference || updateData.serviceType || "").toLowerCase();
      if (rawPref.includes("both") || (rawPref.includes("audio") && rawPref.includes("video"))) {
        updateData.servicePreference = "Both";
        updateData.serviceType = "both";
      } else if (rawPref.includes("audio") || rawPref.includes("voice")) {
        updateData.servicePreference = "Audio Call";
        updateData.serviceType = "audio";
      } else if (rawPref.includes("video")) {
        updateData.servicePreference = "Video Call";
        updateData.serviceType = "video";
      }
    }

    if (updateData.phone !== undefined) {
      const cleanPhone = String(updateData.phone || "").trim();
      if (!cleanPhone || !isValidPhoneNumber(cleanPhone)) {
        return res.status(400).json({
          success: false,
          message: "Invalid host phone number format.",
        });
      }
      updateData.phone = cleanPhone;
    }

    if (updateData.age !== undefined && updateData.age !== null && String(updateData.age).trim() !== "") {
      const parsedAge = Number(updateData.age);
      if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99) {
        return res.status(400).json({
          success: false,
          message: "Host age must be an integer between 18 and 99.",
        });
      }
      updateData.age = parsedAge;
    }

    if (rawBody.gpayNumber !== undefined && updateData.upiId === undefined) {
      updateData.upiId = String(rawBody.gpayNumber || "").trim();
    }

    let payoutDetailsChanged = false;
    if (updateData.upiId !== undefined) {
      const nextUpi = String(updateData.upiId || "").trim();
      if (nextUpi !== "" && !isValidUpiVpa(nextUpi)) {
        return res.status(400).json({
          success: false,
          message: "Invalid UPI ID format. Please enter a valid UPI ID (e.g., name@okaxis).",
        });
      }
      updateData.upiId = nextUpi;
      payoutDetailsChanged = true;
    }

    if (rawBody.bankAccount !== undefined || rawBody.ifsc !== undefined || updateData.bankDetails !== undefined) {
      const incomingBank =
        updateData.bankDetails && typeof updateData.bankDetails === "object"
          ? { ...updateData.bankDetails }
          : {};
      if (rawBody.bankAccount !== undefined) {
        incomingBank.accountNumber = String(rawBody.bankAccount).trim();
      }
      if (rawBody.ifsc !== undefined) {
        incomingBank.ifsc = String(rawBody.ifsc).trim().toUpperCase();
      }

      const nextAcc =
        incomingBank.accountNumber !== undefined ? String(incomingBank.accountNumber).trim() : "";
      const nextIfsc =
        incomingBank.ifsc !== undefined ? String(incomingBank.ifsc).trim().toUpperCase() : "";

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

      if (incomingBank.ifsc !== undefined) incomingBank.ifsc = nextIfsc;
      if (incomingBank.accountNumber !== undefined) incomingBank.accountNumber = nextAcc;
      updateData.bankDetails = incomingBank;
      payoutDetailsChanged = true;
    }

    if (payoutDetailsChanged) {
      updateData.cashfreeBeneficiaryId = "";
      updateData.cashfreeBeneficiaryHash = "";
    }

    if (Object.prototype.hasOwnProperty.call(rawBody, "pin")) {
      if (
        rawBody.pin !== null &&
        rawBody.pin !== undefined &&
        String(rawBody.pin).trim() !== ""
      ) {
        const cleanPin = String(rawBody.pin).trim();
        if (cleanPin.length < 4) {
          return res.status(400).json({
            success: false,
            message: "Security PIN must be at least 4 characters.",
          });
        }
        updateData.pin = isBcryptHash(cleanPin) ? cleanPin : await bcrypt.hash(cleanPin, 10);
      }
    }

    const updateOperation = updateData.pin
      ? { $set: updateData, $inc: { tokenVersion: 1 } }
      : { $set: updateData };

    let updated = null;
    if (mongoose.isValidObjectId(hostId)) {
      updated = await Host.findByIdAndUpdate(hostId, updateOperation, { new: true });
    }
    if (!updated) {
      updated = await Host.findOneAndUpdate(
        { $or: [{ phone: hostId }, { name: hostId }] },
        updateOperation,
        { new: true }
      );
    }
    if (!updated) {
      return res.status(404).json({ success: false, message: "Host not found." });
    }
    return res.json({ success: true, lady: updated });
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

    const adminIdentity = String(
      req.admin?._id || req.admin?.id || req.admin?.username || req.user?.id || req.user?._id || "admin"
    );

    host.isDeleted = true;
    host.deletedAt = new Date();
    host.deletedBy = adminIdentity;
    host.status = "deleted";
    host.isOnline = false;
    host.online = false;
    host.isBusy = false;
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
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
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
    const filter = req.query.includeDeleted === "true"
      ? { role: "client" }
      : { role: "client", isDeleted: { $ne: true } };
    // Privacy enforcement: NEVER return user email addresses in bulk Admin client listings.
    const clientDocs = await User.find(filter).select("-email").sort({ createdAt: -1 });
    const clientIds = clientDocs.map((c) => String(c._id));

    const [callTxs, paidOrders] = clientIds.length
      ? await Promise.all([
          CallTransaction.find({ callerId: { $in: clientIds } })
            .sort({ createdAt: -1 })
            .limit(4000)
            .lean(),
          PaymentOrder.find({ userId: { $in: clientIds }, status: "paid" })
            .sort({ createdAt: -1 })
            .limit(4000)
            .lean(),
        ])
      : [[], []];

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

      const totalCalls = userCalls.length;
      const totalSpentCoins = userCalls.reduce((sum, c) => sum + (Number(c.coinsDeducted) || 0), 0);
      const totalPurchasedCoins = userOrders.reduce((sum, o) => sum + (Number(o.coins) || 0), 0);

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

    return res.json({ success: true, clients, data: clients });
  } catch (error) {
    next(error);
  }
};

const resolveAdminTargetUser = async (userId, { includeTokenVersion = false } = {}) => {
  if (!userId) return null;
  const clean = String(userId).trim();
  if (!clean) return null;
  const selectSpec = includeTokenVersion ? "+tokenVersion" : undefined;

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

    const prevCoins = Math.max(0, Number(user.coinBalance) || 0);
    const prevTotalNet = round2(Math.max(0, Number(user.walletNetValueINR) || 0));
    const prevRewardCoins = Math.min(prevCoins, Math.max(0, Number(user.rewardCoinBalance) || 0));
    const prevRewardNet = round2(
      Math.min(prevTotalNet, Math.max(0, Number(user.rewardNetValueINR) || 0))
    );

    if (coinBalance !== undefined) {
      const parsedBalance = Number(coinBalance);
      if (!Number.isFinite(parsedBalance) || parsedBalance < 0) {
        return res.status(400).json({
          success: false,
          message: "coinBalance must be a non-negative number.",
        });
      }
      user.coinBalance = Math.round(parsedBalance);
    } else if (adjustment !== undefined) {
      const parsedAdjustment = Number(adjustment);
      if (!Number.isFinite(parsedAdjustment)) {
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

    if (user.coinBalance === 0) {
      user.walletNetValueINR = 0;
      user.rewardCoinBalance = 0;
      user.rewardNetValueINR = 0;
    } else if (user.coinBalance < prevCoins && prevCoins > 0) {
      // Scale walletNetValueINR & reward buckets proportionally on coin reduction so remaining coins never inflate ₹/coin
      const ratio = user.coinBalance / prevCoins;
      const nextRewardCoins = Math.min(user.coinBalance, Math.floor(prevRewardCoins * ratio));
      const nextRewardNet = round2(prevRewardNet * ratio);
      const nextTotalNet = round2(Math.max(nextRewardNet, prevTotalNet * ratio));
      user.rewardCoinBalance = nextRewardCoins;
      user.rewardNetValueINR = nextRewardNet;
      user.walletNetValueINR = nextTotalNet;
    } else if (addedCoins > 0 && cleanSource === "reward") {
      const hasExplicitNet =
        netAmountINR !== undefined && netAmountINR !== null && String(netAmountINR).trim() !== "";
      if (hasExplicitNet && (!Number.isFinite(Number(netAmountINR)) || Number(netAmountINR) <= 0)) {
        return res.status(400).json({
          success: false,
          message: "netAmountINR must be a positive number for reward-backed coin credits.",
        });
      }
      const rewardBackingINR = hasExplicitNet
        ? round2(Number(netAmountINR))
        : round2(addedCoins * COIN_TO_INR_RATIO);

      const reservedLedger = await reserveRewardFundINR(rewardBackingINR);
      if (!reservedLedger) {
        return res.status(400).json({
          success: false,
          message: `Insufficient Reward Fund balance to back ${addedCoins} reward coins (requires ₹${rewardBackingINR.toFixed(2)}).`,
        });
      }

      user.rewardCoinBalance = Math.min(user.coinBalance, prevRewardCoins + addedCoins);
      user.rewardNetValueINR = round2(prevRewardNet + rewardBackingINR);
      user.walletNetValueINR = round2(prevTotalNet + rewardBackingINR);
      appliedNetINR = rewardBackingINR;

      await AuditLog.create({
        userId: adminIdentity,
        userRole: "admin",
        action: "ADMIN_MANUAL_REWARD_CREDIT",
        ipAddress: req.ip || "127.0.0.1",
        userAgent: req.headers["user-agent"] || "Admin Portal",
        details: {
          targetUserId: String(user._id),
          targetUserCode: user.userCode || null,
          addedCoins,
          rewardBackingINR,
        },
      }).catch(() => {});
    } else if (addedCoins > 0 && cleanSource === "paid") {
      const hasExplicitNet =
        netAmountINR !== undefined && netAmountINR !== null && String(netAmountINR).trim() !== "";
      if (hasExplicitNet && (!Number.isFinite(Number(netAmountINR)) || Number(netAmountINR) < 0)) {
        return res.status(400).json({
          success: false,
          message: "netAmountINR must be a non-negative number.",
        });
      }
      const paidBackingINR = hasExplicitNet
        ? round2(Number(netAmountINR))
        : round2(addedCoins * COIN_TO_INR_RATIO);

      user.walletNetValueINR = round2(
        Math.max(user.rewardNetValueINR || 0, prevTotalNet + paidBackingINR)
      );
      appliedNetINR = paidBackingINR;

      await AuditLog.create({
        userId: adminIdentity,
        userRole: "admin",
        action: "ADMIN_MANUAL_PAID_CREDIT",
        ipAddress: req.ip || "127.0.0.1",
        userAgent: req.headers["user-agent"] || "Admin Portal",
        details: {
          targetUserId: String(user._id),
          targetUserCode: user.userCode || null,
          addedCoins,
          paidBackingINR,
        },
      }).catch(() => {});
    } else if (netAmountINR !== undefined && netAmountINR !== null && String(netAmountINR).trim() !== "") {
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
    }

    await user.save();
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

    const newBanState = isBanned !== undefined ? Boolean(isBanned) : !user.isBanned;
    user.isBanned = newBanState;
    user.banReason = newBanState ? (reason || "Suspended by Administrator") : null;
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
    }

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: newBanState ? "CLIENT_BANNED" : "CLIENT_UNBANNED",
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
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

    const adminIdentity = getAdminActorIdentity(req);
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: frozen ? "CLIENT_WALLET_FROZEN" : "CLIENT_WALLET_UNFROZEN",
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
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

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "CLIENT_DEACTIVATED",
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
      details: {
        clientId: String(user._id),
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
    const reports = await Report.find().sort({ createdAt: -1 });
    return res.json({ success: true, reports, data: reports });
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

    const report = await Report.findByIdAndUpdate(
      reportId,
      { status: nextStatus, actionTaken, resolvedAt: new Date() },
      { new: true }
    );

    if (!report) {
      return res.status(404).json({ success: false, message: "Report not found." });
    }

    return res.json({ success: true, report });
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

    const report = await Report.findByIdAndUpdate(
      reportId,
      { status: "warned", actionTaken, resolvedAt: new Date() },
      { new: true }
    );

    if (!report) {
      return res.status(404).json({ success: false, message: "Report not found." });
    }

    const targetUser = await resolveAdminTargetUser(report.reportedUserId);
    if (targetUser && !targetUser.isDeleted) {
      targetUser.strikeCount = (Number(targetUser.strikeCount) || 0) + 1;
      await targetUser.save();
    }

    const adminIdentity = String(
      req.admin?._id || req.admin?.id || req.admin?.username || req.user?.id || req.user?._id || "admin"
    );
    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "REPORT_WARNING_ISSUED",
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
      details: {
        reportId: String(report._id),
        reportedUserId: report.reportedUserId,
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
    const user = await resolveAdminTargetUser(userId);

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
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "Admin Portal",
      details: {
        adminIdentity,
        targetUserId: userIdStr,
        targetUserCode: user.userCode || null,
        source: "law_enforcement_dossier",
      },
    }).catch((err) => console.error("[AuditLog Error] getUserAuditTrail:", err.message));

    const [reports, auditLogs, calls, payments] = await Promise.all([
      Report.find({ reportedUserId: userIdStr }).sort({ createdAt: -1 }),
      AuditLog.find({ userId: userIdStr }).sort({ createdAt: -1 }),
      CallTransaction.find({ callerId: userIdStr }).sort({ createdAt: -1 }),
      PaymentOrder.find({ userId: userIdStr }).sort({ createdAt: -1 }),
    ]);

    const dossier = {
      complianceCertificate: {
        title: "CERTIFICATE OF COMPLIANCE & LAW ENFORCEMENT AUDIT DOSSIER",
        statutoryAuthority:
          "Information Technology Act, 2000 (Section 79) & Intermediary Guidelines Rules 2021",
        dataRetentionStandard: "Rule 3(1)(h) 180-Day Data Retention Standard",
        platformName: "RoseSparke Live Audio/Video Intermediary",
        transmissionMode: "End-to-End P2P WebRTC (DTLS 1.2 / SRTP 128-bit AES)",
        serverMediaStorage:
          "ZERO (No raw audio/video frames are stored, recorded, or intercepted by RoseSparke servers)",
        generatedAt: new Date().toISOString(),
        custodyHash: Buffer.from(`${userIdStr}-${Date.now()}`).toString("base64"),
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
        is18PlusVerified: user.is18PlusVerified,
        termsAccepted: user.termsAccepted,
        termsAcceptedAt: user.termsAcceptedAt,
        signupIpAddress: user.signupIpAddress || user.ipAddress || "127.0.0.1",
        legalDeclarations: [
          "Affirmative consent that user is 18 years of age or older",
          "Agreement to RoseSparke Intermediary Guidelines & Section 79 IT Act terms",
          "Explicit agreement that CSAM, harassment, and non-consensual recordings result in immediate law enforcement referral",
        ],
      },
      accessAndLoginHistory: user.loginHistory || [],
      securityAuditTrail: auditLogs,
      incidentReportsAgainstUser: reports,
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
      payoutMinAmount: getPayoutMinAmount(),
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
    const result = await initiateAdminWithdrawal({
      amount: req.body?.amount,
      adminIdentity,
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
      payoutMinAmount: getPayoutMinAmount(),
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

    const io = req.app?.get?.("io");
    const adminIdentity = String(
      req.admin?._id || req.admin?.id || req.admin?.username || req.user?.id || "admin"
    );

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
        ipAddress: req.ip || "127.0.0.1",
        userAgent: req.headers["user-agent"] || "Admin Portal",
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
  getRegisterLadyInfo,
  registerLady,
  getLadies,
  updateLady,
  deleteLady,
  getClients,
  updateClientCoins,
  banClient,
  deleteClient,
  getClientIdentity,
  getReports,
  resolveReport,
  getUserAuditTrail,
  getAdminPayouts,
  syncAdminPayoutStatus,
  syncAllProcessingPayouts,
  updatePayoutStatus,
};
