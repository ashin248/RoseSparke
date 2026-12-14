import crypto from "crypto";
import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { PaymentOrder } from "../models/PaymentOrder.js";
import { Payout } from "../models/Payout.js";
import { Report } from "../models/Report.js";
import { Reward } from "../models/Reward.js";
import { AuditLog } from "../models/AuditLog.js";
import { CallTransaction } from "../models/CallTransaction.js";
import {
  PlatformLedger,
  recordRefundInLedger,
  recordUnrecoveredRefundInLedger,
} from "../models/PlatformLedger.js";
import {
  PlatformConfig,
  savePlatformConfig,
} from "../models/PlatformConfig.js";
import {
  DEFAULT_RECHARGE_PACKAGES,
  getRechargePackages,
  getAudioCoinsPerMinute,
  getVideoCoinsPerMinute,
  round2,
} from "../config/pricing.js";
import {
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
  maskBankAccount,
} from "../config/cashfreePayout.js";
import { getRuntimePlatformConfig } from "../config/runtimePlatformConfig.js";
import {
  getCashfreeConfig,
  createCashfreeRefund,
} from "../config/cashfree.js";
import { clawbackUserWalletForRefund } from "./paymentController.js";
import { sendGrievanceReplyEmail } from "../services/emailService.js";
import { buildPublicPricingConfig } from "./configController.js";
import { decryptBankAccount } from "../utils/cryptoHelper.js";

const getAdminActorIdentity = (req) =>
  String(
    req?.admin?._id ||
      req?.admin?.id ||
      req?.admin?.username ||
      req?.user?.id ||
      req?.user?._id ||
      "admin"
  );

const escapeRegex = (value) =>
  String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseOptionalDateRange = ({ from, to } = {}) => {
  const range = {};
  if (from) {
    const parsedFrom = new Date(String(from).trim());
    if (!Number.isNaN(parsedFrom.getTime())) {
      range.$gte = parsedFrom;
    }
  }
  if (to) {
    const rawTo = String(to).trim();
    const parsedTo = /^\d{4}-\d{2}-\d{2}$/.test(rawTo)
      ? new Date(`${rawTo}T23:59:59.999+05:30`)
      : new Date(rawTo);
    if (!Number.isNaN(parsedTo.getTime())) {
      range.$lte = parsedTo;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
};

const formatIstCsvTimestamp = (val) => {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
};

/**
 * RFC 4180 CSV serializer with CSV formula-injection neutralization
 * (prefixes leading =, +, -, @, \t, \r with a single quote so Excel/Sheets cannot execute formulas).
 */
const escapeCsvCell = (raw) => {
  if (raw === null || raw === undefined) return '""';
  let str = String(raw).replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

const buildCsvDocument = (headers, rows) => {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
};

// ============================================================================
// 1. PAYMENT ORDERS & CASHFREE PG REFUNDS
// ============================================================================

export const getAdminOrders = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(String(req.query?.page || "1"), 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(String(req.query?.limit || "25"), 10) || 25)
    );
    const skip = (page - 1) * limit;
    const statusParam = String(req.query?.status || "all").trim().toLowerCase();
    const search = String(req.query?.search || "").trim();
    const dateRange = parseOptionalDateRange({
      from: req.query?.from,
      to: req.query?.to,
    });

    const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);
    const andClauses = [];

    if (dateRange) {
      andClauses.push({ createdAt: dateRange });
    }

    if (statusParam === "paid") {
      andClauses.push({ status: "paid" });
    } else if (statusParam === "pending" || statusParam === "created") {
      andClauses.push({ status: { $in: ["created", "processing"] }, createdAt: { $gte: thirtyMinAgo } });
    } else if (statusParam === "failed") {
      andClauses.push({ status: "failed" });
    } else if (statusParam === "expired") {
      andClauses.push({
        $or: [
          { status: "created", createdAt: { $lt: thirtyMinAgo } },
          { status: "failed", errorReason: /EXPIRED|CANCELLED/i },
        ],
      });
    } else if (statusParam === "refunded") {
      andClauses.push({
        $or: [
          { refundedAmountINR: { $gt: 0 } },
          { refundStatus: { $nin: [null, ""] } },
        ],
      });
    } else if (statusParam === "disputed") {
      andClauses.push({
        disputeStatus: { $nin: [null, ""] },
      });
    }

    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      const matchedUsers = await User.find({
        $or: [{ nickname: rx }, { userCode: rx }],
      })
        .select("_id")
        .limit(50)
        .lean();
      const matchedUserIds = matchedUsers.map((u) => String(u._id));
      andClauses.push({
        $or: [
          { orderId: rx },
          { paymentId: rx },
          { bankReference: rx },
          { packageLabel: rx },
          { userId: rx },
          ...(matchedUserIds.length ? [{ userId: { $in: matchedUserIds } }] : []),
        ],
      });
    }

    const filter = andClauses.length > 0 ? { $and: andClauses } : {};

    const [ordersRaw, total, summaryAgg] = await Promise.all([
      PaymentOrder.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      PaymentOrder.countDocuments(filter),
      PaymentOrder.aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidCount: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, 1, 0] } },
            pendingCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $in: ["$status", ["created", "processing"]] },
                      { $gte: ["$createdAt", thirtyMinAgo] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            expiredCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$status", "created"] },
                      { $lt: ["$createdAt", thirtyMinAgo] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            failedCount: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
            refundedCount: {
              $sum: {
                $cond: [{ $gt: [{ $ifNull: ["$refundedAmountINR", 0] }, 0] }, 1, 0],
              },
            },
            disputedCount: {
              $sum: {
                $cond: [
                  { $and: [{ $ne: ["$disputeStatus", null] }, { $ne: ["$disputeStatus", ""] }] },
                  1,
                  0,
                ],
              },
            },
            totalPaidGrossINR: {
              $sum: { $cond: [{ $eq: ["$status", "paid"] }, { $ifNull: ["$amount", 0] }, 0] },
            },
            totalRefundedINR: { $sum: { $ifNull: ["$refundedAmountINR", 0] } },
          },
        },
      ]),
    ]);

    const userObjectIds = Array.from(
      new Set(
        ordersRaw
          .map((o) => String(o.userId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );
    const users = userObjectIds.length
      ? await User.find({ _id: { $in: userObjectIds } })
          .select("_id nickname userCode coinBalance isBanned isWalletFrozen")
          .lean()
      : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const orders = ordersRaw.map((o) => {
      const u = userMap.get(String(o.userId || ""));
      const isExpired =
        o.status === "created" &&
        o.createdAt &&
        new Date(o.createdAt).getTime() < thirtyMinAgo.getTime();
      const gross = round2(Number(o.amount) || 0);
      const refunded = round2(Number(o.refundedAmountINR) || 0);
      const refundableRemainingINR =
        o.status === "paid" ? round2(Math.max(0, gross - refunded)) : 0;

      return {
        ...o,
        id: String(o._id),
        displayStatus: isExpired ? "expired" : o.status,
        isExpired,
        refundableRemainingINR,
        userNickname: u?.nickname || "Client",
        userCode: u?.userCode || null,
        userCoinBalance: typeof u?.coinBalance === "number" ? u.coinBalance : null,
      };
    });

    const s = summaryAgg?.[0] || {};
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      success: true,
      orders,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
      stats: {
        totalOrders: Number(s.totalOrders) || 0,
        paidCount: Number(s.paidCount) || 0,
        pendingCount: Number(s.pendingCount) || 0,
        expiredCount: Number(s.expiredCount) || 0,
        failedCount: Number(s.failedCount) || 0,
        refundedCount: Number(s.refundedCount) || 0,
        disputedCount: Number(s.disputedCount) || 0,
        totalPaidGrossINR: round2(Number(s.totalPaidGrossINR) || 0),
        totalRefundedINR: round2(Number(s.totalRefundedINR) || 0),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const refundAdminOrder = async (req, res, next) => {
  try {
    const rawOrderId = String(req.params?.orderId || "").trim();
    const { amount, reason } = req.body || {};
    if (!rawOrderId) {
      return res.status(400).json({ success: false, message: "Order ID is required." });
    }

    const order = await PaymentOrder.findOne(
      mongoose.isValidObjectId(rawOrderId)
        ? { $or: [{ orderId: rawOrderId }, { _id: rawOrderId }] }
        : { orderId: rawOrderId }
    );
    if (!order) {
      return res.status(404).json({ success: false, message: "Payment order not found." });
    }
    if (order.status !== "paid") {
      return res.status(400).json({
        success: false,
        message: `Only 'paid' orders can be refunded (current status: '${order.status}').`,
      });
    }

    const alreadyRefunded = round2(Math.max(0, Number(order.refundedAmountINR) || 0));
    const maxRemaining = round2(Math.max(0, (Number(order.amount) || 0) - alreadyRefunded));
    if (maxRemaining <= 0) {
      return res.status(400).json({
        success: false,
        message: "This order has already been fully refunded.",
      });
    }

    const requestedAmount =
      amount !== undefined && amount !== null && String(amount).trim() !== ""
        ? round2(Number(amount))
        : maxRemaining;

    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Refund amount must be a positive number.",
      });
    }
    if (requestedAmount > maxRemaining + 0.001) {
      return res.status(400).json({
        success: false,
        message: `Refund amount (₹${requestedAmount}) exceeds remaining refundable balance (₹${maxRemaining}).`,
      });
    }

    const refundNote = String(reason || "Admin initiated refund")
      .trim()
      .slice(0, 250);
    const refundId = `rfnd_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const isDevOrder = String(order.orderId || "").startsWith("order_dev_");

    let cfConfig;
    try {
      cfConfig = getCashfreeConfig();
    } catch (cfgErr) {
      return res.status(503).json({
        success: false,
        message: cfgErr?.message || "Cashfree PG is not configured.",
      });
    }

    let gatewayRefund = null;
    let gatewayStatus = "SUCCESS";
    let cfRefundId = null;
    let isDevSimulated = false;

    if (cfConfig.isConfigured && !isDevOrder) {
      try {
        gatewayRefund = await createCashfreeRefund(
          order.orderId,
          {
            refund_id: refundId,
            refund_amount: requestedAmount,
            refund_note: refundNote,
            refund_speed: "STANDARD",
          },
          cfConfig
        );
        cfRefundId = gatewayRefund?.cf_refund_id ? String(gatewayRefund.cf_refund_id) : null;
        gatewayStatus = String(gatewayRefund?.refund_status || "PENDING")
          .trim()
          .toUpperCase();
      } catch (cfErr) {
        return res.status(cfErr?.status >= 400 && cfErr?.status < 600 ? cfErr.status : 502).json({
          success: false,
          message: `Cashfree refund failed: ${cfErr?.message || "Gateway error"}`,
          gatewayResponse: cfErr?.gatewayResponse || null,
        });
      }
    } else if (!cfConfig.isProductionMode) {
      isDevSimulated = true;
      gatewayStatus = "SUCCESS";
      cfRefundId = `cf_dev_${refundId}`;
    } else {
      return res.status(503).json({
        success: false,
        message: "Cashfree PG credentials are not configured in production.",
      });
    }

    const adminIdentity = getAdminActorIdentity(req);
    const refundDedupIds = [refundId, cfRefundId].filter(Boolean);

    let updatedOrder = order;
    let recoveredNetINR = 0;
    let unrecoveredNetINR = 0;
    let coinsClawedBack = 0;

    if (gatewayStatus === "SUCCESS") {
      const nextCumulativeRefunded = round2(alreadyRefunded + requestedAmount);
      const lockedOrder = await PaymentOrder.findOneAndUpdate(
        {
          _id: order._id,
          status: "paid",
          processedRefundIds: { $nin: refundDedupIds },
          refundedAmountINR: alreadyRefunded,
        },
        {
          $set: {
            refundedAmountINR: nextCumulativeRefunded,
            refundStatus: "SUCCESS",
          },
          $addToSet: {
            processedRefundIds: { $each: refundDedupIds },
          },
        },
        { new: true }
      );

      if (lockedOrder) {
        updatedOrder = lockedOrder;
        const proportion =
          order.amount > 0 ? Math.min(1, requestedAmount / order.amount) : 1;
        const proportionalFee = round2((order.gatewayFeeINR || 0) * proportion);
        const refundedNet = round2(Math.max(0, requestedAmount - proportionalFee));

        await recordRefundInLedger({
          refundedGrossINR: requestedAmount,
          refundedFeeINR: 0,
          refundedNetINR: refundedNet,
        });

        const coinsToClawBack = Math.round((order.coins || 0) * proportion);
        unrecoveredNetINR = refundedNet;

        if (order.userId && mongoose.isValidObjectId(order.userId) && coinsToClawBack > 0) {
          const clawback = await clawbackUserWalletForRefund(
            order.userId,
            coinsToClawBack,
            refundedNet
          );
          recoveredNetINR = clawback.recoveredNetINR;
          unrecoveredNetINR = clawback.unrecoveredNetINR;
          coinsClawedBack = clawback.coinsClawedBack;
        }

        if (unrecoveredNetINR > 0) {
          await recordUnrecoveredRefundInLedger(unrecoveredNetINR);
        }
      }
    } else {
      // Refund accepted by Cashfree as PENDING/ONHOLD — webhook will finalize ledger & clawback when SUCCESS arrives
      updatedOrder =
        (await PaymentOrder.findByIdAndUpdate(
          order._id,
          { $set: { refundStatus: gatewayStatus } },
          { new: true }
        )) || order;
    }

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_PAYMENT_REFUND_INITIATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        orderId: order.orderId,
        targetUserId: String(order.userId || ""),
        refundId,
        cfRefundId,
        amountINR: requestedAmount,
        reason: refundNote,
        gatewayStatus,
        isDevSimulated,
        coinsClawedBack,
        recoveredNetINR,
        unrecoveredNetINR,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      message:
        gatewayStatus === "SUCCESS"
          ? `Refund of ₹${requestedAmount.toFixed(2)} processed${isDevSimulated ? " (Dev Sandbox)" : ""} for ${order.orderId}.`
          : `Refund of ₹${requestedAmount.toFixed(2)} initiated with Cashfree (Status: ${gatewayStatus}). Final ledger settlement will sync automatically via webhook.`,
      refundId,
      cfRefundId,
      gatewayStatus,
      isDevSimulated,
      coinsClawedBack,
      recoveredNetINR,
      unrecoveredNetINR,
      order: updatedOrder,
    });
  } catch (error) {
    next(error);
  }
};

// ============================================================================
// 2. DEDICATED GRIEVANCE & SUPPORT TICKET REPLY
// ============================================================================

export const replyToGrievance = async (req, res, next) => {
  try {
    const { reportId } = req.params;
    if (!mongoose.isValidObjectId(reportId)) {
      return res.status(400).json({ success: false, message: "Invalid grievance report ID." });
    }

    const replyMessage = String(req.body?.message || "").trim().slice(0, 4000);
    const markResolved = Boolean(req.body?.markResolved);
    if (!replyMessage || replyMessage.length < 3) {
      return res.status(400).json({
        success: false,
        message: "Reply message must be at least 3 characters.",
      });
    }

    const report = await Report.findById(reportId);
    if (!report) {
      return res.status(404).json({ success: false, message: "Grievance ticket not found." });
    }

    const recipientEmail = String(
      report.complainantEmail ||
        (typeof report.reporterId === "string" && report.reporterId.includes("@")
          ? report.reporterId
          : "")
    )
      .trim()
      .toLowerCase();

    if (!recipientEmail || !recipientEmail.includes("@")) {
      return res.status(400).json({
        success: false,
        message: "No complainant email address is attached to this ticket.",
      });
    }

    const adminIdentity = getAdminActorIdentity(req);
    const nextStatus = markResolved ? "resolved" : report.status;
    const now = new Date();

    const emailRes = await sendGrievanceReplyEmail({
      to: recipientEmail,
      ticketNumber: report.ticketNumber || `GRV-${String(report._id).slice(-6).toUpperCase()}`,
      complainantName: report.complainantName || "",
      incidentType: report.incidentType || report.reasonTag || "General Grievance",
      replyMessage,
      status: nextStatus,
      repliedAt: now,
    });

    if (!emailRes?.success) {
      return res.status(502).json({
        success: false,
        message: `Failed to send reply email: ${emailRes?.error || "Email provider error"}`,
      });
    }

    const replyEntry = {
      message: replyMessage,
      sentAt: now,
      sentBy: req.admin?.username || adminIdentity,
      recipientEmail,
      deliveryProvider: emailRes.provider || (emailRes.simulated ? "dev-console" : "email"),
    };

    if (!Array.isArray(report.adminReplies)) {
      report.adminReplies = [];
    }
    report.adminReplies.push(replyEntry);
    if (!report.acknowledgedAt) {
      report.acknowledgedAt = now;
    }
    if (markResolved) {
      report.status = "resolved";
      report.resolvedAt = now;
      report.actionTaken = `Resolved with Grievance Officer email reply (${replyMessage.slice(0, 140)})`;
    }
    await report.save();

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_GRIEVANCE_REPLY_SENT",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        reportId: String(report._id),
        ticketNumber: report.ticketNumber || null,
        recipientEmail,
        markResolved,
        provider: replyEntry.deliveryProvider,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      simulated: Boolean(emailRes.simulated),
      message: emailRes.simulated
        ? "Reply saved and logged to development email console."
        : `Official reply email sent to ${recipientEmail}.`,
      reply: replyEntry,
      report,
    });
  } catch (error) {
    next(error);
  }
};

// ============================================================================
// 3. DYNAMIC ADMIN PLATFORM SETTINGS (Coin Packs, Rates, Toggles, Payout Caps)
// ============================================================================

const parseEnvBool = (val, fallback = false) => {
  if (val === undefined || val === null || String(val).trim() === "") return fallback;
  const norm = String(val).trim().toLowerCase();
  if (["true", "1", "yes"].includes(norm)) return true;
  if (["false", "0", "no"].includes(norm)) return false;
  return fallback;
};

export const getPlatformSettings = async (req, res, next) => {
  try {
    const dbDoc = await PlatformConfig.findOne({ key: "main" }).lean();
    const runtime = getRuntimePlatformConfig();
    const effective = {
      audioCoinsPerMinute: getAudioCoinsPerMinute(),
      videoCoinsPerMinute: getVideoCoinsPerMinute(),
      mobileOnlyMode:
        typeof runtime.mobileOnlyMode === "boolean"
          ? runtime.mobileOnlyMode
          : parseEnvBool(process.env.MOBILE_ONLY_MODE, false),
      screenProtectionEnabled:
        typeof runtime.screenProtectionEnabled === "boolean"
          ? runtime.screenProtectionEnabled
          : parseEnvBool(process.env.SCREEN_PROTECTION_ENABLED, false),
      payoutMinAmount: getPayoutMinAmount(),
      dailyAutoLimitINR: getPayoutDailyAutoLimit(),
      coinPackages: getRechargePackages(),
    };

    return res.json({
      success: true,
      settings: effective,
      defaults: {
        audioCoinsPerMinute: 50,
        videoCoinsPerMinute: 90,
        mobileOnlyMode: parseEnvBool(process.env.MOBILE_ONLY_MODE, false),
        screenProtectionEnabled: parseEnvBool(process.env.SCREEN_PROTECTION_ENABLED, false),
        payoutMinAmount: Number(process.env.PAYOUT_MIN_AMOUNT) || 300,
        dailyAutoLimitINR: Number(process.env.PAYOUT_DAILY_AUTO_LIMIT_INR) || 10000,
        coinPackages: DEFAULT_RECHARGE_PACKAGES,
      },
      updatedAt: dbDoc?.updatedAt || null,
      updatedBy: dbDoc?.updatedBy || null,
    });
  } catch (error) {
    next(error);
  }
};

export const updatePlatformSettings = async (req, res, next) => {
  try {
    const body = req.body || {};
    const updates = {};

    if (body.audioCoinsPerMinute !== undefined) {
      const n = Number(body.audioCoinsPerMinute);
      if (!Number.isInteger(n) || n < 5 || n > 1000) {
        return res.status(400).json({
          success: false,
          message: "Audio coins/minute must be a whole number between 5 and 1000.",
        });
      }
      updates.audioCoinsPerMinute = n;
    }

    if (body.videoCoinsPerMinute !== undefined) {
      const n = Number(body.videoCoinsPerMinute);
      if (!Number.isInteger(n) || n < 5 || n > 2000) {
        return res.status(400).json({
          success: false,
          message: "Video coins/minute must be a whole number between 5 and 2000.",
        });
      }
      updates.videoCoinsPerMinute = n;
    }

    if (body.mobileOnlyMode !== undefined) {
      if (typeof body.mobileOnlyMode !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "mobileOnlyMode must be a boolean.",
        });
      }
      updates.mobileOnlyMode = body.mobileOnlyMode;
    }

    if (body.screenProtectionEnabled !== undefined) {
      if (typeof body.screenProtectionEnabled !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "screenProtectionEnabled must be a boolean.",
        });
      }
      updates.screenProtectionEnabled = body.screenProtectionEnabled;
    }

    if (body.payoutMinAmount !== undefined) {
      const n = Number(body.payoutMinAmount);
      if (!Number.isInteger(n) || n < 10 || n > 50000) {
        return res.status(400).json({
          success: false,
          message: "Minimum payout amount must be a whole rupee between ₹10 and ₹50,000.",
        });
      }
      updates.payoutMinAmount = n;
    }

    if (body.dailyAutoLimitINR !== undefined) {
      const n = Number(body.dailyAutoLimitINR);
      if (!Number.isFinite(n) || n < 0 || n > 500000) {
        return res.status(400).json({
          success: false,
          message: "Daily auto-payout limit must be between ₹0 and ₹5,00,000.",
        });
      }
      updates.dailyAutoLimitINR = round2(n);
    }

    if (body.coinPackages !== undefined) {
      if (body.coinPackages === null) {
        updates.coinPackages = null;
      } else if (!Array.isArray(body.coinPackages) || body.coinPackages.length === 0 || body.coinPackages.length > 12) {
        return res.status(400).json({
          success: false,
          message: "coinPackages must contain between 1 and 12 packs.",
        });
      } else {
        const seenIds = new Set();
        const sanitizedPacks = [];
        for (let i = 0; i < body.coinPackages.length; i++) {
          const raw = body.coinPackages[i] || {};
          const id = Number(raw.id) || i + 1;
          const priceINR = Math.round(Number(raw.priceINR ?? raw.price));
          const coins = Math.round(Number(raw.coins));
          const label = String(raw.label || `Pack ${id}`).trim().slice(0, 32);
          if (!Number.isInteger(id) || id < 1 || seenIds.has(id)) {
            return res.status(400).json({
              success: false,
              message: `Duplicate or invalid coin pack ID at index ${i + 1}.`,
            });
          }
          if (!Number.isFinite(priceINR) || priceINR < 1 || priceINR > 100000) {
            return res.status(400).json({
              success: false,
              message: `Pack "${label}" priceINR must be between ₹1 and ₹1,00,000.`,
            });
          }
          if (!Number.isFinite(coins) || coins < 1 || coins > 1000000) {
            return res.status(400).json({
              success: false,
              message: `Pack "${label}" coins must be between 1 and 1,000,000.`,
            });
          }
          if (!label) {
            return res.status(400).json({
              success: false,
              message: `Pack #${id} requires a label.`,
            });
          }
          seenIds.add(id);
          sanitizedPacks.push({
            id,
            priceINR,
            coins,
            label,
            highlight: Boolean(raw.highlight),
          });
        }
        updates.coinPackages = sanitizedPacks;
      }
    }

    const adminIdentity = getAdminActorIdentity(req);
    const saved = await savePlatformConfig(updates, req.admin?.username || adminIdentity);

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_PLATFORM_SETTINGS_UPDATED",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        updatedKeys: Object.keys(updates),
        audioCoinsPerMinute: getAudioCoinsPerMinute(),
        videoCoinsPerMinute: getVideoCoinsPerMinute(),
        mobileOnlyMode: saved?.mobileOnlyMode ?? null,
        screenProtectionEnabled: saved?.screenProtectionEnabled ?? null,
        payoutMinAmount: getPayoutMinAmount(),
        dailyAutoLimitINR: getPayoutDailyAutoLimit(),
        coinPacksCount: getRechargePackages().length,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      message: "Platform settings saved and applied live.",
      settings: {
        audioCoinsPerMinute: getAudioCoinsPerMinute(),
        videoCoinsPerMinute: getVideoCoinsPerMinute(),
        mobileOnlyMode:
          typeof saved?.mobileOnlyMode === "boolean"
            ? saved.mobileOnlyMode
            : parseEnvBool(process.env.MOBILE_ONLY_MODE, false),
        screenProtectionEnabled:
          typeof saved?.screenProtectionEnabled === "boolean"
            ? saved.screenProtectionEnabled
            : parseEnvBool(process.env.SCREEN_PROTECTION_ENABLED, false),
        payoutMinAmount: getPayoutMinAmount(),
        dailyAutoLimitINR: getPayoutDailyAutoLimit(),
        coinPackages: getRechargePackages(),
      },
      liveConfig: buildPublicPricingConfig({ includeAdminInternal: true }),
      updatedAt: saved?.updatedAt || new Date().toISOString(),
      updatedBy: saved?.updatedBy || req.admin?.username || adminIdentity,
    });
  } catch (error) {
    next(error);
  }
};

// ============================================================================
// 4. GLOBAL AUDIT LOGS VIEWER
// ============================================================================

export const getAuditLogs = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(String(req.query?.page || "1"), 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(String(req.query?.limit || "50"), 10) || 50)
    );
    const skip = (page - 1) * limit;
    const action = String(req.query?.action || "").trim();
    const role = String(req.query?.role || "").trim().toLowerCase();
    const search = String(req.query?.search || "").trim();
    const dateRange = parseOptionalDateRange({
      from: req.query?.from,
      to: req.query?.to,
    });

    const filter = {};
    if (action && action !== "all") {
      filter.action = action;
    }
    if (["client", "host", "admin", "system"].includes(role)) {
      filter.userRole = role;
    }
    if (dateRange) {
      filter.createdAt = dateRange;
    }
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { action: rx },
        { userId: rx },
        { ipAddress: rx },
        { userAgent: rx },
        { "details.orderId": rx },
        { "details.payoutId": rx },
        { "details.ticketNumber": rx },
        { "details.targetUserCode": rx },
        { "details.targetUserId": rx },
      ];
    }

    const [logs, total, actions] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(filter),
      AuditLog.distinct("action"),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      success: true,
      logs: logs.map((l) => ({
        ...l,
        id: String(l._id),
      })),
      actions: actions.filter(Boolean).sort(),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ============================================================================
// 5. LIVE CALLS MONITOR, EMERGENCY DISCONNECT & SCRATCH CARDS AUDIT
// ============================================================================

export const getLiveCalls = async (req, res, next) => {
  try {
    const signaling = req.app?.get?.("signaling");
    const snapshot =
      typeof signaling?.getActiveCallsSnapshot === "function"
        ? signaling.getActiveCallsSnapshot()
        : { active: [], ringing: [] };

    // Also inspect any DB-persisted in-progress calls that might not be in this worker's memory map
    const activeIds = new Set(snapshot.active.map((c) => c.callId));
    const dbInProgress = await CallTransaction.find({
      status: "in-progress",
      createdAt: { $gte: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const staleDbCalls = dbInProgress
      .filter((tx) => !activeIds.has(String(tx.callId)))
      .map((tx) => ({
        callId: String(tx.callId),
        status: "in-progress-db",
        callType: tx.callType || "audio",
        callerId: String(tx.callerId || ""),
        callerName: tx.callerName || "Caller",
        hostId: String(tx.hostId || ""),
        hostName: tx.hostName || "Host",
        startedAt: tx.startTime || tx.createdAt,
        elapsedSeconds: Number(tx.billedSeconds ?? tx.durationSeconds) || 0,
        billedSeconds: Number(tx.billedSeconds ?? tx.durationSeconds) || 0,
        coinsDeducted: Number(tx.coinsDeducted) || 0,
        netSpentINR: round2(Number(tx.netBilledRupees ?? tx.totalBilledRupees) || 0),
        hostEarningsRupees: round2(Number(tx.hostEarningsRupees) || 0),
        adminCommissionRupees: round2(Number(tx.adminCommissionRupees) || 0),
      }));

    return res.json({
      success: true,
      activeCalls: [...snapshot.active, ...staleDbCalls],
      ringingCalls: snapshot.ringing,
      counts: {
        active: snapshot.active.length + staleDbCalls.length,
        ringing: snapshot.ringing.length,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
};

export const disconnectLiveCall = async (req, res, next) => {
  try {
    const callId = String(req.params?.callId || "").trim();
    const reason = String(
      req.body?.reason || "Emergency disconnect by Administrator"
    )
      .trim()
      .slice(0, 240);

    if (!callId) {
      return res.status(400).json({ success: false, message: "Call ID is required." });
    }

    const signaling = req.app?.get?.("signaling");
    const adminIdentity = getAdminActorIdentity(req);
    let result = { ok: false, notFound: true };

    if (typeof signaling?.forceDisconnectCall === "function") {
      result = await signaling.forceDisconnectCall(callId, reason);
    }

    if (!result.ok) {
      // Fallback: settle stale DB in-progress CallTransaction if socket session already ended
      const staleTx = await CallTransaction.findOneAndUpdate(
        { callId, status: "in-progress" },
        { $set: { status: "interrupted", endTime: new Date(), endReason: "admin_force_disconnect" } },
        { new: true }
      );
      if (!staleTx) {
        return res.status(404).json({
          success: false,
          message: "Active call session not found or already ended.",
        });
      }
      if (staleTx.hostId && mongoose.isValidObjectId(staleTx.hostId)) {
        await Host.findByIdAndUpdate(staleTx.hostId, {
          $set: { isBusy: false, currentCallWith: null },
        }).catch(() => {});
      }
      result = {
        ok: true,
        callId,
        callerId: String(staleTx.callerId || ""),
        hostId: String(staleTx.hostId || ""),
        billedSeconds: Number(staleTx.billedSeconds ?? staleTx.durationSeconds) || 0,
        coinsDeducted: Number(staleTx.coinsDeducted) || 0,
        staleDbRecovered: true,
      };
    }

    await AuditLog.create({
      userId: adminIdentity,
      userRole: "admin",
      action: "ADMIN_FORCE_DISCONNECT_CALL",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: {
        callId,
        reason,
        callerId: result.callerId || null,
        hostId: result.hostId || null,
        billedSeconds: result.billedSeconds ?? 0,
        coinsDeducted: result.coinsDeducted ?? 0,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      message: `Call ${callId} forcefully disconnected and billing finalized.`,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminRewards = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(String(req.query?.page || "1"), 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(String(req.query?.limit || "25"), 10) || 25)
    );
    const skip = (page - 1) * limit;
    const status = String(req.query?.status || "all").trim().toLowerCase();
    const search = String(req.query?.search || "").trim();

    const filter = {};
    if (status === "scratched") {
      filter.isScratched = true;
    } else if (status === "unscratched") {
      filter.isScratched = { $ne: true };
    }

    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      const matchedUsers = await User.find({
        $or: [{ nickname: rx }, { userCode: rx }],
      })
        .select("_id")
        .limit(50)
        .lean();
      const matchedUserObjectIds = matchedUsers
        .map((u) => u._id)
        .filter((id) => mongoose.isValidObjectId(id));
      const orClauses = [{ callId: rx }, { hostName: rx }];
      if (mongoose.isValidObjectId(search)) {
        orClauses.push({ userId: new mongoose.Types.ObjectId(search) });
      }
      if (matchedUserObjectIds.length > 0) {
        orClauses.push({ userId: { $in: matchedUserObjectIds } });
      }
      filter.$or = orClauses;
    }

    const [rewardsRaw, total, aggStats, ledger] = await Promise.all([
      Reward.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Reward.countDocuments(filter),
      Reward.aggregate([
        {
          $group: {
            _id: null,
            totalCards: { $sum: 1 },
            scratchedCards: { $sum: { $cond: [{ $eq: ["$isScratched", true] }, 1, 0] } },
            unscratchedCards: { $sum: { $cond: [{ $ne: ["$isScratched", true] }, 1, 0] } },
            totalCoinsIssued: { $sum: { $ifNull: ["$coinsWon", 0] } },
            totalCoinsScratched: {
              $sum: { $cond: [{ $eq: ["$isScratched", true] }, { $ifNull: ["$coinsWon", 0] }, 0] },
            },
            totalInrIssued: { $sum: { $ifNull: ["$inrValue", 0] } },
          },
        },
      ]),
      PlatformLedger.findOne({ key: "main" }).lean(),
    ]);

    const userObjectIds = Array.from(
      new Set(
        rewardsRaw
          .map((r) => String(r.userId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );
    const users = userObjectIds.length
      ? await User.find({ _id: { $in: userObjectIds } })
          .select("_id nickname userCode")
          .lean()
      : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const rewards = rewardsRaw.map((r) => {
      const u = userMap.get(String(r.userId || ""));
      return {
        ...r,
        id: String(r._id),
        userNickname: u?.nickname || "Client",
        userCode: u?.userCode || null,
      };
    });

    const st = aggStats?.[0] || {};
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      success: true,
      rewards,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
      stats: {
        totalCards: Number(st.totalCards) || 0,
        scratchedCards: Number(st.scratchedCards) || 0,
        unscratchedCards: Number(st.unscratchedCards) || 0,
        totalCoinsIssued: Number(st.totalCoinsIssued) || 0,
        totalCoinsScratched: Number(st.totalCoinsScratched) || 0,
        totalInrIssued: round2(Number(st.totalInrIssued) || 0),
        rewardFundAvailableINR: round2(Number(ledger?.rewardFundAvailableINR) || 0),
        rewardFundAllocatedINR: round2(Number(ledger?.rewardFundTotalAllocatedINR) || 0),
        rewardFundClaimedINR: round2(Number(ledger?.rewardFundTotalClaimedINR) || 0),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ============================================================================
// 6. COMPLIANCE & ACCOUNTING CSV EXPORTS (Payouts, GST Orders, TDS Report)
// ============================================================================

export const exportPayoutsCsv = async (req, res, next) => {
  try {
    const status = String(req.query?.status || "all").trim().toLowerCase();
    const recipientType = String(req.query?.recipientType || "all").trim().toLowerCase();
    const dateRange = parseOptionalDateRange({
      from: req.query?.from,
      to: req.query?.to,
    });

    const filter = {};
    if (["pending", "processing", "completed", "failed", "rejected", "reversed"].includes(status)) {
      filter.status = status;
    }
    if (["host", "admin"].includes(recipientType)) {
      filter.recipientType = recipientType;
    }
    if (dateRange) {
      filter.createdAt = dateRange;
    }

    const payouts = await Payout.find(filter).sort({ createdAt: -1 }).limit(10000).lean();

    const headers = [
      "Payout ID",
      "Transfer ID",
      "Recipient Type",
      "Recipient Name",
      "Amount (INR)",
      "Admin Transfer Fee (INR)",
      "Transfer Mode",
      "Destination",
      "Status",
      "UTR / Bank Ref",
      "Created At (IST)",
      "Processed At (IST)",
      "Failure / Admin Notes",
    ];

    const rows = payouts.map((p) => [
      p.payoutId || String(p._id),
      p.transferId || "",
      p.recipientType || "host",
      p.hostName || (p.recipientType === "admin" ? "Admin" : "Host"),
      round2(Number(p.amount) || 0).toFixed(2),
      round2(Number(p.payoutFeeINR) || 0).toFixed(2),
      String(p.transferMode || "imps").toUpperCase(),
      p.accountDetails || p.paymentMethod || "",
      String(p.status || "").toUpperCase(),
      p.utr || "",
      formatIstCsvTimestamp(p.createdAt),
      formatIstCsvTimestamp(p.processedAt),
      p.failureReason || p.adminNotes || "",
    ]);

    const csv = buildCsvDocument(headers, rows);
    const stamp = new Date().toISOString().slice(0, 10);

    await AuditLog.create({
      userId: getAdminActorIdentity(req),
      userRole: "admin",
      action: "ADMIN_EXPORT_PAYOUTS_CSV",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: { rowCount: payouts.length, status, recipientType },
    }).catch(() => {});

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="rosesparke-payouts-${stamp}.csv"`
    );
    return res.send(csv);
  } catch (error) {
    next(error);
  }
};

export const exportGstOrdersCsv = async (req, res, next) => {
  try {
    const status = String(req.query?.status || "paid").trim().toLowerCase();
    const dateRange = parseOptionalDateRange({
      from: req.query?.from,
      to: req.query?.to,
    });

    const filter = {};
    if (status !== "all" && ["paid", "created", "processing", "failed"].includes(status)) {
      filter.status = status;
    }
    if (dateRange) {
      filter.createdAt = dateRange;
    }

    const orders = await PaymentOrder.find(filter).sort({ createdAt: -1 }).limit(10000).lean();
    const userIds = Array.from(
      new Set(
        orders
          .map((o) => String(o.userId || "").trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );
    const users = userIds.length
      ? await User.find({ _id: { $in: userIds } }).select("_id userCode nickname").lean()
      : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const headers = [
      "Order ID",
      "Cashfree Payment ID",
      "Bank Reference",
      "Date (IST)",
      "Customer Code",
      "Customer Nickname",
      "Package",
      "Coins",
      "Order Status",
      "Gross Amount (INR)",
      "Refunded Amount (INR)",
      "Net Collectible (INR)",
      "Taxable Value Excl. 18% GST (INR)",
      "GST @ 18% Inclusive (INR)",
      "CGST @ 9% (INR)",
      "SGST @ 9% (INR)",
      "Cashfree Fee (INR)",
      "Fee Reconciled",
      "Net Bank Settlement (INR)",
      "Dispute Status",
    ];

    const rows = orders.map((o) => {
      const u = userMap.get(String(o.userId || ""));
      const gross = round2(Number(o.amount) || 0);
      const refunded = round2(Number(o.refundedAmountINR) || 0);
      const collectible = o.status === "paid" ? round2(Math.max(0, gross - refunded)) : 0;
      const taxable = round2(collectible / 1.18);
      const gstTotal = round2(Math.max(0, collectible - taxable));
      const cgst = round2(gstTotal / 2);
      const sgst = round2(Math.max(0, gstTotal - cgst));

      return [
        o.orderId || String(o._id),
        o.paymentId || "",
        o.bankReference || "",
        formatIstCsvTimestamp(o.paidAt || o.createdAt),
        u?.userCode || String(o.userId || ""),
        u?.nickname || "Client",
        o.packageLabel || `${o.coins || 0} Coins`,
        Number(o.coins) || 0,
        String(o.status || "").toUpperCase(),
        gross.toFixed(2),
        refunded.toFixed(2),
        collectible.toFixed(2),
        taxable.toFixed(2),
        gstTotal.toFixed(2),
        cgst.toFixed(2),
        sgst.toFixed(2),
        round2(Number(o.gatewayFeeINR) || 0).toFixed(2),
        o.feeReconciled ? "YES" : "ESTIMATED",
        round2(Number(o.netAmountINR) || 0).toFixed(2),
        o.disputeStatus || "",
      ];
    });

    const csv = buildCsvDocument(headers, rows);
    const stamp = new Date().toISOString().slice(0, 10);

    await AuditLog.create({
      userId: getAdminActorIdentity(req),
      userRole: "admin",
      action: "ADMIN_EXPORT_GST_ORDERS_CSV",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: { rowCount: orders.length, status },
    }).catch(() => {});

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="rosesparke-gst-orders-${stamp}.csv"`
    );
    return res.send(csv);
  } catch (error) {
    next(error);
  }
};

export const exportTdsReportCsv = async (req, res, next) => {
  try {
    const dateRange = parseOptionalDateRange({
      from: req.query?.from,
      to: req.query?.to,
    });

    const matchFilter = {
      recipientType: "host",
      status: "completed",
      ...(dateRange
        ? {
            $or: [
              { processedAt: dateRange },
              { processedAt: null, createdAt: dateRange },
            ],
          }
        : {}),
    };

    const agg = await Payout.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: "$hostId",
          hostName: { $last: "$hostName" },
          payoutCount: { $sum: 1 },
          totalPaidINR: { $sum: { $ifNull: ["$amount", 0] } },
          totalPayoutFeeINR: { $sum: { $ifNull: ["$payoutFeeINR", 0] } },
          firstPayoutAt: { $min: "$createdAt" },
          lastPayoutAt: { $max: "$processedAt" },
        },
      },
      { $sort: { totalPaidINR: -1 } },
    ]);

    const hostIds = agg
      .map((row) => row._id)
      .filter((id) => id && mongoose.isValidObjectId(id));
    const hosts = hostIds.length
      ? await Host.find({ _id: { $in: hostIds } })
          .select("_id name phone status upiId bankDetails earningsTotal earningsPending")
          .lean()
      : [];
    const hostMap = new Map(hosts.map((h) => [String(h._id), h]));

    // Indian Income Tax TDS threshold guide: Sec 194J (₹30,000/FY professional fees) / Sec 194O (₹5,00,000 e-commerce)
    const TDS_194J_THRESHOLD = 30000;

    const headers = [
      "Host ID",
      "Host Nickname",
      "Account Holder Legal Name",
      "Phone",
      "Status",
      "Masked Bank Account",
      "IFSC",
      "UPI ID",
      "Completed Payouts Count",
      "Total Completed Payouts (INR)",
      "Lifetime Accrued Earnings (INR)",
      "Pending Wallet Balance (INR)",
      "Exceeds ₹30,000 (Sec 194J Review)",
      "Indicative 10% TDS Reference (INR)",
      "First Payout (IST)",
      "Last Payout (IST)",
    ];

    const rows = agg.map((row) => {
      const h = hostMap.get(String(row._id));
      const totalPaid = round2(Number(row.totalPaidINR) || 0);
      const exceeds = totalPaid >= TDS_194J_THRESHOLD;
      const plainAcc = h?.bankDetails?.accountNumber
        ? decryptBankAccount(h.bankDetails.accountNumber)
        : "";
      return [
        String(row._id || ""),
        h?.name || row.hostName || "Host",
        h?.bankDetails?.accountName || h?.name || row.hostName || "",
        h?.phone || "",
        String(h?.status || "unknown").toUpperCase(),
        plainAcc ? maskBankAccount(plainAcc) : "",
        h?.bankDetails?.ifsc || "",
        h?.upiId || "",
        Number(row.payoutCount) || 0,
        totalPaid.toFixed(2),
        round2(Number(h?.earningsTotal) || 0).toFixed(2),
        round2(Number(h?.earningsPending) || 0).toFixed(2),
        exceeds ? "YES — CA REVIEW REQUIRED" : "NO",
        exceeds ? round2(totalPaid * 0.1).toFixed(2) : "0.00",
        formatIstCsvTimestamp(row.firstPayoutAt),
        formatIstCsvTimestamp(row.lastPayoutAt),
      ];
    });

    const csv = buildCsvDocument(headers, rows);
    const stamp = new Date().toISOString().slice(0, 10);

    await AuditLog.create({
      userId: getAdminActorIdentity(req),
      userRole: "admin",
      action: "ADMIN_EXPORT_TDS_REPORT_CSV",
      ipAddress: req.ip || "Unknown",
      userAgent: req.headers?.["user-agent"] || "Admin Portal",
      details: { hostRowCount: agg.length },
    }).catch(() => {});

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="rosesparke-tds-report-${stamp}.csv"`
    );
    return res.send(csv);
  } catch (error) {
    next(error);
  }
};

export default {
  getAdminOrders,
  refundAdminOrder,
  replyToGrievance,
  getPlatformSettings,
  updatePlatformSettings,
  getAuditLogs,
  getLiveCalls,
  disconnectLiveCall,
  getAdminRewards,
  exportPayoutsCsv,
  exportGstOrdersCsv,
  exportTdsReportCsv,
};
