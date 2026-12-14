import crypto from "crypto";
import mongoose from "mongoose";
import { PaymentOrder } from "../models/PaymentOrder.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { User } from "../models/User.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  creditLedgerFromPayment,
  adjustLedgerSettlementFeeDelta,
  recordRefundInLedger,
  recordSettlementVarianceInLedger,
  recordUnrecoveredRefundInLedger,
} from "../models/PlatformLedger.js";
import {
  findRechargePackage,
  calculatePaymentNetBreakdown,
  round2,
} from "../config/pricing.js";
import { verifyToken } from "../utils/tokenGenerator.js";
import {
  getCashfreeConfig,
  createCashfreeOrder,
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  fetchCashfreeOrderSettlements,
  extractCashfreeFeeDetails,
} from "../config/cashfree.js";
import { isWebhookTimestampFresh } from "../config/cashfreePayout.js";
import { processCashfreePayoutWebhook } from "../services/payoutService.js";
import { normalizeIndianMobileNumber } from "../utils/validationHelper.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_CAS_RETRIES = 6;

const isProductionEnv = () => {
  const cfEnv = String(process.env.CASHFREE_ENV || "").trim().toLowerCase();
  return (
    process.env.NODE_ENV === "production" ||
    cfEnv === "production" ||
    cfEnv === "prod" ||
    cfEnv === "live"
  );
};

/**
 * Resolves the authenticated client ID safely:
 * 1. Always trusts req.user (already DB-verified by requireClient/requireAuth).
 * 2. Only falls back to Authorization Bearer -> client cookie when invoked directly in unit tests without middleware.
 *    Never lets a stale/cross-role cookie shadow a valid req.user or Bearer token.
 */
const resolveAuthenticatedClientId = (req) => {
  if (req.user?._id) return String(req.user._id);
  if (req.user?.id) return String(req.user.id);

  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]) {
      const decoded = verifyToken(match[1].trim());
      if (decoded?.id && (decoded.role === "client" || !decoded.role)) {
        return String(decoded.id);
      }
    }
  }

  const cookieToken = req.cookies?.rosesparke_token;
  if (cookieToken) {
    const decoded = verifyToken(cookieToken);
    if (decoded?.id && (decoded.role === "client" || !decoded.role)) {
      return String(decoded.id);
    }
  }

  return null;
};

const resolveUserDoc = async (identifier) => {
  if (!identifier) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;

  const query = mongoose.isValidObjectId(raw)
    ? User.findById(raw)
    : User.findOne({
        $or: [{ email: raw.toLowerCase() }, { nickname: raw }],
      });

  if (!query) return null;
  if (typeof query.select === "function") {
    const selected = query.select(
      "_id email nickname phone role coinBalance walletNetValueINR rewardCoinBalance rewardNetValueINR freeCoinBalance isBanned isDeleted isWalletFrozen"
    );
    return typeof selected.lean === "function" ? await selected.lean() : await selected;
  }
  return await query;
};

const sanitizeCustomerId = (val) => {
  const raw = String(val || "").trim();
  if (!raw) return `user_${Date.now()}`;
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 45);
  return cleaned || `user_${Date.now()}`;
};

const resolveCustomerDetails = (userDoc, resolvedUserId, req, validatedPhone) => {
  const customerId = sanitizeCustomerId(userDoc?._id || resolvedUserId);

  const rawName =
    userDoc?.nickname || req.user?.nickname || req.user?.name || "RoseSparke User";
  const customerName = String(rawName).trim().slice(0, 100) || "RoseSparke User";

  const candidateEmail = String(
    userDoc?.email || req.user?.email || ""
  )
    .trim()
    .toLowerCase();
  const customerEmail = EMAIL_REGEX.test(candidateEmail)
    ? candidateEmail
    : "payments@rosesparke.com";

  return {
    customer_id: customerId,
    customer_name: customerName,
    customer_email: customerEmail,
    customer_phone: validatedPhone,
  };
};

const buildOrderMeta = (environment) => {
  const meta = {};
  const isProd = environment === "production";

  const rawReturnUrl = String(process.env.CASHFREE_RETURN_URL || "").trim();
  const rawClientUrl = String(process.env.CLIENT_URL || "").trim();

  if (rawReturnUrl) {
    try {
      const parsed = new URL(rawReturnUrl);
      const allowedProtocol = isProd
        ? parsed.protocol === "https:"
        : parsed.protocol === "http:" || parsed.protocol === "https:";
      if (allowedProtocol) {
        meta.return_url = rawReturnUrl;
      }
    } catch {
      // Ignore malformed CASHFREE_RETURN_URL
    }
  } else if (rawClientUrl) {
    try {
      const parsed = new URL(rawClientUrl);
      const allowedProtocol = isProd
        ? parsed.protocol === "https:"
        : parsed.protocol === "http:" || parsed.protocol === "https:";
      if (allowedProtocol) {
        meta.return_url = `${parsed.origin}/?order_id={order_id}`;
      }
    } catch {
      // Ignore malformed CLIENT_URL
    }
  }

  const rawWebhookUrl = String(process.env.CASHFREE_WEBHOOK_URL || "").trim();
  if (rawWebhookUrl) {
    try {
      const parsed = new URL(rawWebhookUrl);
      if (parsed.protocol === "https:") {
        meta.notify_url = rawWebhookUrl;
      }
    } catch {
      // Ignore malformed CASHFREE_WEBHOOK_URL
    }
  }

  return meta;
};

const verifyCashfreeOrderStatus = async (orderId, cfConfig, expectedGrossINR = 0) => {
  const cfOrder = await fetchCashfreeOrder(orderId, cfConfig);
  const payments = await fetchCashfreeOrderPayments(orderId, cfConfig).catch(() => []);
  const paymentsList = Array.isArray(payments) ? payments : [];

  const orderStatus = String(cfOrder?.order_status || "").toUpperCase();
  const successfulPayment =
    paymentsList.find(
      (p) => String(p?.payment_status || "").toUpperCase() === "SUCCESS"
    ) || null;

  const isPaid = orderStatus === "PAID" || Boolean(successfulPayment);
  const isFailed =
    !isPaid &&
    (orderStatus === "EXPIRED" ||
      orderStatus === "TERMINATED" ||
      orderStatus === "TERMINATION_REQUESTED" ||
      orderStatus === "FAILED" ||
      orderStatus === "CANCELLED");

  const cfPaymentId = successfulPayment?.cf_payment_id
    ? String(successfulPayment.cf_payment_id)
    : null;
  const paymentGroup = successfulPayment?.payment_group
    ? String(successfulPayment.payment_group)
    : null;
  const bankReference = successfulPayment?.bank_reference
    ? String(successfulPayment.bank_reference)
    : null;
  const paidAmount = successfulPayment?.payment_amount ?? null;
  const paidCurrency =
    successfulPayment?.payment_currency || cfOrder?.order_currency || null;

  let settlementData = null;
  if (isPaid) {
    settlementData = await fetchCashfreeOrderSettlements(orderId, cfConfig).catch(() => null);
  }

  const grossForFee = Number(paidAmount ?? cfOrder?.order_amount ?? expectedGrossINR) || 0;
  const feeDetails = isPaid
    ? extractCashfreeFeeDetails({
        settlementData,
        paymentData: successfulPayment,
        grossAmountINR: grossForFee,
      })
    : {
        hasExactFee: false,
        serviceChargeINR: 0,
        serviceTaxINR: 0,
        totalFeeINR: null,
        netAmountINR: null,
        feeSource: "estimated_pending_settlement",
      };

  return {
    isPaid,
    isFailed,
    orderStatus,
    cfPaymentId,
    paymentGroup,
    bankReference,
    paidAmount,
    paidCurrency,
    cfOrder,
    payments: paymentsList,
    settlementData,
    feeDetails,
  };
};

/**
 * Fail-closed paid amount and currency verifier:
 * Requires at least one verified numeric amount >= expectedAmount - 0.01
 * and rejects any non-INR currency.
 */
const hasPaidAmountMismatch = (cfCheck, expectedAmount) => {
  const minimumExpected = Number(expectedAmount) - 0.01;
  if (!Number.isFinite(minimumExpected) || minimumExpected <= 0) {
    return true;
  }

  const rawCurrency =
    cfCheck?.paidCurrency ||
    cfCheck?.cfOrder?.order_currency ||
    null;
  if (rawCurrency && String(rawCurrency).trim().toUpperCase() !== "INR") {
    return true;
  }

  let verifiedAtLeastOneAmount = false;

  if (
    cfCheck?.cfOrder?.order_amount !== undefined &&
    cfCheck.cfOrder.order_amount !== null
  ) {
    const orderAmt = Number(cfCheck.cfOrder.order_amount);
    if (!Number.isFinite(orderAmt) || orderAmt < minimumExpected) {
      return true;
    }
    verifiedAtLeastOneAmount = true;
  }

  if (cfCheck?.paidAmount !== undefined && cfCheck.paidAmount !== null) {
    const paidAmt = Number(cfCheck.paidAmount);
    if (!Number.isFinite(paidAmt) || paidAmt < minimumExpected) {
      return true;
    }
    verifiedAtLeastOneAmount = true;
  }

  // Fail closed if Cashfree response contained neither order_amount nor paidAmount
  return !verifiedAtLeastOneAmount;
};

const STALE_PROCESSING_LOCK_MS = 2 * 60 * 1000;

const acquireOrderProcessingLock = async (
  orderId,
  { allowFailedRecovery = false } = {}
) => {
  const now = new Date();
  const staleBefore = new Date(Date.now() - STALE_PROCESSING_LOCK_MS);
  const statusBranches = [
    { status: "created" },
    {
      status: "processing",
      paymentId: null,
      $or: [
        { processingStartedAt: { $lt: staleBefore } },
        { processingStartedAt: null, updatedAt: { $lt: staleBefore } },
      ],
    },
  ];

  // Allow recovering a previously failed attempt when a subsequent Cashfree payment succeeds
  if (allowFailedRecovery) {
    statusBranches.push({ status: "failed", coinsCredited: { $ne: true } });
  }

  return PaymentOrder.findOneAndUpdate(
    {
      orderId,
      coinsCredited: { $ne: true },
      $or: statusBranches,
    },
    { $set: { status: "processing", processingStartedAt: now } },
    { new: true, runValidators: true }
  );
};

const creditUserWallet = async (targetUserId, coins, netAmountINR = 0) => {
  if (!targetUserId) return null;

  const safeNetINR = round2(Math.max(0, Number(netAmountINR) || 0));
  const walletUpdatePipeline = [
    {
      $set: {
        coinBalance: { $add: [{ $ifNull: ["$coinBalance", 0] }, coins] },
        walletNetValueINR: {
          $round: [{ $add: [{ $ifNull: ["$walletNetValueINR", 0] }, safeNetINR] }, 2],
        },
        lastActive: new Date(),
      },
    },
  ];

  let updatedUser = null;
  if (mongoose.isValidObjectId(targetUserId)) {
    updatedUser = await User.findByIdAndUpdate(
      targetUserId,
      walletUpdatePipeline,
      { new: true, updatePipeline: true }
    );
  }
  if (!updatedUser) {
    const normalized = String(targetUserId).trim();
    updatedUser = await User.findOneAndUpdate(
      {
        $or: [
          { email: normalized.toLowerCase() },
          { nickname: normalized },
        ],
      },
      walletUpdatePipeline,
      { new: true, updatePipeline: true }
    );
  }
  return updatedUser;
};

/**
 * Atomically adjusts a user's paid walletNetValueINR delta using optimistic CAS
 * so concurrent call deductions cannot cause stranded INR or TOCTOU drift.
 */
const adjustUserPaidWalletNetDelta = async (targetUserId, netDeltaINR = 0) => {
  const delta = round2(Number(netDeltaINR) || 0);
  if (!targetUserId || delta === 0 || !mongoose.isValidObjectId(targetUserId)) {
    return { updatedUser: null, appliedDeltaINR: 0, unappliedDeltaINR: delta };
  }

  const buildNullableZero = (field, rawVal) =>
    rawVal === undefined || rawVal === null
      ? { $or: [{ [field]: 0 }, { [field]: { $exists: false } }, { [field]: null }] }
      : { [field]: rawVal };

  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
    const beforeUser = await User.findById(targetUserId)
      .select("_id coinBalance rewardCoinBalance freeCoinBalance walletNetValueINR rewardNetValueINR")
      .lean();

    if (!beforeUser) {
      return { updatedUser: null, appliedDeltaINR: 0, unappliedDeltaINR: delta };
    }

    const curCoins = Math.max(0, Number(beforeUser.coinBalance) || 0);
    const curRewardCoins = Math.min(curCoins, Math.max(0, Number(beforeUser.rewardCoinBalance) || 0));
    const curFreeCoins = Math.min(
      Math.max(0, curCoins - curRewardCoins),
      Math.max(0, Number(beforeUser.freeCoinBalance) || 0)
    );
    const curPaidCoins = Math.max(0, curCoins - curRewardCoins - curFreeCoins);
    if (curPaidCoins <= 0) {
      return { updatedUser: null, appliedDeltaINR: 0, unappliedDeltaINR: delta };
    }

    const curTotalNet = round2(Math.max(0, Number(beforeUser.walletNetValueINR) || 0));
    const curRewardNet = round2(
      Math.min(curTotalNet, Math.max(0, Number(beforeUser.rewardNetValueINR) || 0))
    );
    const curPaidNet = round2(Math.max(0, curTotalNet - curRewardNet));
    const targetPaidNet = round2(Math.max(0, curPaidNet + delta));
    const appliedDeltaINR = round2(targetPaidNet - curPaidNet);
    const unappliedDeltaINR = round2(delta - appliedDeltaINR);

    if (appliedDeltaINR === 0) {
      return { updatedUser: null, appliedDeltaINR: 0, unappliedDeltaINR: delta };
    }

    const nextTotalNet = round2(curRewardNet + targetPaidNet);
    const updatedUser = await User.findOneAndUpdate(
      {
        $and: [
          { _id: targetUserId, coinBalance: beforeUser.coinBalance },
          buildNullableZero("walletNetValueINR", beforeUser.walletNetValueINR),
          buildNullableZero("rewardCoinBalance", beforeUser.rewardCoinBalance),
          buildNullableZero("rewardNetValueINR", beforeUser.rewardNetValueINR),
          buildNullableZero("freeCoinBalance", beforeUser.freeCoinBalance),
        ],
      },
      { $set: { walletNetValueINR: nextTotalNet } },
      { new: true }
    );

    if (updatedUser) {
      return { updatedUser, appliedDeltaINR, unappliedDeltaINR };
    }
  }

  return { updatedUser: null, appliedDeltaINR: 0, unappliedDeltaINR: delta };
};

/**
 * Atomic CAS refund clawback for a user's unspent paid coins & paid net INR.
 * Eliminates TOCTOU race between reading walletNetValueINR and deducting coins/net INR.
 */
export const clawbackUserWalletForRefund = async (targetUserId, coinsToClawBack, refundedNetINR) => {
  const targetCoins = Math.max(0, Math.round(Number(coinsToClawBack) || 0));
  const targetNet = round2(Math.max(0, Number(refundedNetINR) || 0));
  if (!targetUserId || !mongoose.isValidObjectId(targetUserId) || (targetCoins <= 0 && targetNet <= 0)) {
    return { recoveredNetINR: 0, unrecoveredNetINR: targetNet, coinsClawedBack: 0 };
  }

  const buildNullableZero = (field, rawVal) =>
    rawVal === undefined || rawVal === null
      ? { $or: [{ [field]: 0 }, { [field]: { $exists: false } }, { [field]: null }] }
      : { [field]: rawVal };

  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
    const preUser = await User.findById(targetUserId)
      .select("_id coinBalance rewardCoinBalance freeCoinBalance walletNetValueINR rewardNetValueINR")
      .lean();
    if (!preUser) {
      return { recoveredNetINR: 0, unrecoveredNetINR: targetNet, coinsClawedBack: 0 };
    }

    const curCoins = Math.max(0, Number(preUser.coinBalance) || 0);
    const curRewardCoins = Math.min(curCoins, Math.max(0, Number(preUser.rewardCoinBalance) || 0));
    const curFreeCoins = Math.min(
      Math.max(0, curCoins - curRewardCoins),
      Math.max(0, Number(preUser.freeCoinBalance) || 0)
    );
    const curPaidCoins = Math.max(0, curCoins - curRewardCoins - curFreeCoins);
    const actualCoinsClawed = Math.min(curPaidCoins, targetCoins);
    const nextCoins = Math.max(curRewardCoins + curFreeCoins, curCoins - actualCoinsClawed);

    const curTotalNet = round2(Math.max(0, Number(preUser.walletNetValueINR) || 0));
    const curRewardNet = round2(
      Math.min(curTotalNet, Math.max(0, Number(preUser.rewardNetValueINR) || 0))
    );
    const curPaidNet = round2(Math.max(0, curTotalNet - curRewardNet));
    const recoveredNetINR = round2(Math.min(curPaidNet, targetNet));
    const unrecoveredNetINR = round2(Math.max(0, targetNet - recoveredNetINR));
    const nextTotalNet = round2(Math.max(curRewardNet, curTotalNet - recoveredNetINR));

    const updated = await User.findOneAndUpdate(
      {
        $and: [
          { _id: targetUserId, coinBalance: preUser.coinBalance },
          buildNullableZero("walletNetValueINR", preUser.walletNetValueINR),
          buildNullableZero("rewardCoinBalance", preUser.rewardCoinBalance),
          buildNullableZero("rewardNetValueINR", preUser.rewardNetValueINR),
          buildNullableZero("freeCoinBalance", preUser.freeCoinBalance),
        ],
      },
      {
        $set: {
          coinBalance: nextCoins,
          walletNetValueINR: nextTotalNet,
        },
      },
      { new: true }
    );

    if (updated) {
      return {
        recoveredNetINR,
        unrecoveredNetINR,
        coinsClawedBack: actualCoinsClawed,
      };
    }
  }

  throw new Error(`Atomic refund clawback failed for user ${targetUserId} after retries.`);
};

/**
 * Reconciles an already-paid PaymentOrder with Cashfree's exact settlement fee
 * (from Cashfree Settlements API or SETTLEMENT_WEBHOOK) when the initial checkout
 * used a pending estimate. Atomically adjusts PaymentOrder, PlatformLedger, and User walletNetValueINR.
 */
export const applyExactSettlementFeeToOrder = async (
  orderId,
  feeDetails,
  { req = null } = {}
) => {
  if (!orderId || !feeDetails?.hasExactFee) {
    return { reconciled: false, reason: "no_exact_fee" };
  }

  const existing = await PaymentOrder.findOne({ orderId, status: "paid" });
  if (!existing) {
    return { reconciled: false, reason: "order_not_paid" };
  }

  const gross = round2(Math.max(0, Number(existing.amount) || 0));
  const actualFee = round2(Math.min(gross, Math.max(0, Number(feeDetails.totalFeeINR) || 0)));
  const actualNet = round2(Math.max(0, gross - actualFee));
  const actualPct = gross > 0 ? round2((actualFee / gross) * 100) : 0;
  const serviceCharge = round2(Math.max(0, Number(feeDetails.serviceChargeINR ?? actualFee) || 0));
  const serviceTax = round2(Math.max(0, Number(feeDetails.serviceTaxINR ?? 0) || 0));

  const oldFee = round2(Math.max(0, Number(existing.gatewayFeeINR) || 0));
  const oldNet = round2(Math.max(0, Number(existing.netAmountINR) || 0));
  const feeDelta = round2(actualFee - oldFee);
  const netDelta = round2(actualNet - oldNet);

  const now = new Date();
  const updatedOrder = await PaymentOrder.findOneAndUpdate(
    { _id: existing._id, status: "paid", feeReconciled: { $ne: true } },
    {
      $set: {
        gatewayFeePercent: actualPct,
        serviceChargeINR: serviceCharge,
        serviceTaxINR: serviceTax,
        gatewayFeeINR: actualFee,
        netAmountINR: actualNet,
        feeSource: feeDetails.feeSource || "cashfree_settlement_api",
        feeReconciled: true,
        feeReconciledAt: now,
      },
    },
    { new: true }
  );

  if (!updatedOrder) {
    return { reconciled: false, alreadyReconciled: true, order: existing };
  }

  let varianceDeltaINR = 0;
  if (feeDelta !== 0 || netDelta !== 0) {
    await adjustLedgerSettlementFeeDelta({
      feeDeltaINR: feeDelta,
      netDeltaINR: netDelta,
    });
    if (netDelta !== 0) {
      let unappliedNetDelta = netDelta;
      if (updatedOrder.userId) {
        const walletAdj = await adjustUserPaidWalletNetDelta(updatedOrder.userId, netDelta).catch(
          () => ({ appliedDeltaINR: 0, unappliedDeltaINR: netDelta })
        );
        unappliedNetDelta = round2(Number(walletAdj?.unappliedDeltaINR ?? netDelta) || 0);
      }
      if (unappliedNetDelta !== 0) {
        varianceDeltaINR = round2(-unappliedNetDelta);
        await recordSettlementVarianceInLedger(varianceDeltaINR).catch(() => {});
      }
    }
  }

  await AuditLog.create({
    userId: String(updatedOrder.userId || "system"),
    userRole: "client",
    action: "PAYMENT_FEE_RECONCILED",
    ipAddress: req?.ip || "unknown",
    userAgent: req?.headers?.["user-agent"] || "Cashfree Settlement Sync",
    details: {
      orderId: updatedOrder.orderId,
      grossAmountINR: gross,
      previousFeeINR: oldFee,
      actualFeeINR: actualFee,
      serviceChargeINR: serviceCharge,
      serviceTaxINR: serviceTax,
      feeDeltaINR: feeDelta,
      previousNetINR: oldNet,
      actualNetINR: actualNet,
      netDeltaINR: netDelta,
      varianceDeltaINR,
      feeSource: updatedOrder.feeSource,
    },
  }).catch((err) => console.error("[AuditLog Error]:", err.message));

  return {
    reconciled: true,
    order: updatedOrder,
    feeDeltaINR: feeDelta,
    netDeltaINR: netDelta,
    varianceDeltaINR,
  };
};

/**
 * Self-healing granular credit runner for PaymentOrder wallet & PlatformLedger.
 * Ensures crashes between marking `paid`, crediting `User`, and crediting `PlatformLedger`
 * can safely complete on retry without double-crediting or stranding real money.
 */
const ensureOrderWalletAndLedgerCredited = async ({
  orderDoc,
  canonicalUserId,
  grossAmountINR,
  gatewayFeeINR,
  netAmountINR,
}) => {
  let updatedUser = null;

  // 1. Wallet credit with granular walletCredited lock
  if (!orderDoc.walletCredited) {
    const walletLock = await PaymentOrder.findOneAndUpdate(
      { _id: orderDoc._id, walletCredited: { $ne: true } },
      { $set: { walletCredited: true } },
      { new: true }
    );
    if (walletLock) {
      try {
        updatedUser = await creditUserWallet(
          canonicalUserId,
          orderDoc.coins,
          netAmountINR
        );
        if (!updatedUser) {
          await PaymentOrder.updateOne(
            { _id: orderDoc._id },
            { $set: { walletCredited: false } }
          ).catch(() => {});
          const missingErr = new Error("Client account not found to credit coins.");
          missingErr.status = 404;
          throw missingErr;
        }
      } catch (walletErr) {
        await PaymentOrder.updateOne(
          { _id: orderDoc._id },
          { $set: { walletCredited: false } }
        ).catch(() => {});
        throw walletErr;
      }
    }
  } else {
    updatedUser = await resolveUserDoc(canonicalUserId);
  }

  // 2. PlatformLedger credit with granular ledgerCredited lock (only runs AFTER wallet succeeded!)
  if (!orderDoc.ledgerCredited) {
    const ledgerLock = await PaymentOrder.findOneAndUpdate(
      { _id: orderDoc._id, ledgerCredited: { $ne: true } },
      { $set: { ledgerCredited: true } },
      { new: true }
    );
    if (ledgerLock) {
      try {
        await creditLedgerFromPayment({
          grossAmountINR,
          gatewayFeeINR,
          netAmountINR,
        });
      } catch (ledgerErr) {
        await PaymentOrder.updateOne(
          { _id: orderDoc._id },
          { $set: { ledgerCredited: false } }
        ).catch(() => {});
        ledgerErr.coinsAlreadyCredited = true;
        throw ledgerErr;
      }
    }
  }

  return updatedUser;
};

const finalizeAndCreditOrder = async ({
  paymentOrder,
  paymentId,
  paymentMethod,
  paymentGroup = null,
  bankReference = null,
  feeDetails = null,
  isDevSandbox = false,
  authId,
  fallbackUserId,
  req,
}) => {
  const hasExact = Boolean(feeDetails?.hasExactFee);
  const breakdown = calculatePaymentNetBreakdown(paymentOrder.amount, paymentGroup, {
    exactFeeINR: hasExact ? feeDetails.totalFeeINR : null,
    serviceChargeINR: hasExact ? feeDetails.serviceChargeINR : null,
    serviceTaxINR: hasExact ? feeDetails.serviceTaxINR : null,
    feeSource: hasExact
      ? feeDetails.feeSource
      : isDevSandbox
      ? "dev_sandbox"
      : "estimated_pending_settlement",
    defaultUpiZero: !isDevSandbox,
  });

  const resolvedFeeReconciled = hasExact || isDevSandbox;
  const resolvedFeeSource = hasExact
    ? breakdown.feeSource
    : isDevSandbox
    ? "dev_sandbox"
    : "estimated_pending_settlement";

  const targetUserId = paymentOrder.userId || authId || fallbackUserId || null;
  const resolvedUserDoc = await resolveUserDoc(targetUserId);
  if (!resolvedUserDoc?._id) {
    const err = new Error("Client account not found for this payment order.");
    err.status = 404;
    throw err;
  }
  const canonicalUserId = String(resolvedUserDoc._id);

  const now = new Date();
  const lockedPaidOrder = await PaymentOrder.findOneAndUpdate(
    {
      _id: paymentOrder._id,
      status: "processing",
      coinsCredited: { $ne: true },
    },
    {
      $set: {
        status: "paid",
        coinsCredited: true,
        walletCredited: false,
        ledgerCredited: false,
        coinsCreditedAt: now,
        ...(paymentId ? { paymentId: String(paymentId) } : {}),
        paymentMethod: paymentMethod || paymentOrder.paymentMethod || "Cashfree Checkout",
        paymentGroup: paymentGroup || paymentOrder.paymentGroup || null,
        bankReference: bankReference || paymentOrder.bankReference || null,
        gatewayFeePercent: breakdown.gatewayFeePercent,
        serviceChargeINR: breakdown.serviceChargeINR,
        serviceTaxINR: breakdown.serviceTaxINR,
        gatewayFeeINR: breakdown.gatewayFeeINR,
        netAmountINR: breakdown.netAmountINR,
        feeSource: resolvedFeeSource,
        feeReconciled: resolvedFeeReconciled,
        feeReconciledAt: resolvedFeeReconciled ? now : null,
        paidAt: now,
        processingStartedAt: null,
        errorReason: null,
        userId: canonicalUserId,
      },
    },
    { new: true }
  );

  if (!lockedPaidOrder) {
    const existingPaid = await PaymentOrder.findById(paymentOrder._id);
    if (existingPaid && (!existingPaid.walletCredited || !existingPaid.ledgerCredited)) {
      await ensureOrderWalletAndLedgerCredited({
        orderDoc: existingPaid,
        canonicalUserId: existingPaid.userId || canonicalUserId,
        grossAmountINR: existingPaid.amount,
        gatewayFeeINR: existingPaid.gatewayFeeINR || 0,
        netAmountINR: existingPaid.netAmountINR || 0,
      }).catch(() => {});
    }
    const existingUser = await resolveUserDoc(canonicalUserId || existingPaid?.userId);
    return {
      paymentOrder: existingPaid || paymentOrder,
      updatedUser: existingUser,
      breakdown,
      alreadyProcessed: true,
    };
  }

  let updatedUser = null;
  try {
    updatedUser = await ensureOrderWalletAndLedgerCredited({
      orderDoc: lockedPaidOrder,
      canonicalUserId,
      grossAmountINR: breakdown.grossAmountINR,
      gatewayFeeINR: breakdown.gatewayFeeINR,
      netAmountINR: breakdown.netAmountINR,
    });
  } catch (creditErr) {
    if (!creditErr.coinsAlreadyCredited) {
      // Wallet credit itself failed before touching balance -> unlock order cleanly
      await PaymentOrder.updateOne(
        { _id: lockedPaidOrder._id, walletCredited: { $ne: true } },
        {
          $set: {
            status: "created",
            coinsCredited: false,
            coinsCreditedAt: null,
            processingStartedAt: null,
          },
        }
      ).catch(() => {});
    }
    throw creditErr;
  }

  if (updatedUser) {
    const io = req?.app?.get?.("io");
    if (io) {
      io.to(`user:${updatedUser._id}`).emit("wallet:balance-updated", {
        coinBalance: updatedUser.coinBalance,
        coinsAdded: lockedPaidOrder.coins,
        orderId: lockedPaidOrder.orderId,
        source: "payment",
      });
    }

    await AuditLog.create({
      userId: String(updatedUser._id),
      userRole: updatedUser.role,
      action: "PAYMENT_ORDER_CREDITED",
      ipAddress: req?.ip || "unknown",
      userAgent: req?.headers?.["user-agent"] || "Payment System",
      details: {
        gateway: "Cashfree",
        orderId: lockedPaidOrder.orderId,
        paymentId: lockedPaidOrder.paymentId,
        paymentMethod: lockedPaidOrder.paymentMethod,
        paymentGroup: lockedPaidOrder.paymentGroup,
        bankReference: lockedPaidOrder.bankReference,
        amount: lockedPaidOrder.amount,
        grossAmountINR: breakdown.grossAmountINR,
        serviceChargeINR: breakdown.serviceChargeINR,
        serviceTaxINR: breakdown.serviceTaxINR,
        gatewayFeePercent: breakdown.gatewayFeePercent,
        gatewayFeeINR: breakdown.gatewayFeeINR,
        netAmountINR: breakdown.netAmountINR,
        feeSource: resolvedFeeSource,
        feeReconciled: resolvedFeeReconciled,
        coinsCredited: lockedPaidOrder.coins,
        newBalance: updatedUser.coinBalance,
      },
    }).catch((err) => console.error("[AuditLog Error]:", err.message));
  }

  return { paymentOrder: lockedPaidOrder, updatedUser, breakdown, alreadyProcessed: false };
};

const releaseProcessingLock = async (orderDoc) => {
  if (!orderDoc?._id) return;
  await PaymentOrder.updateOne(
    { _id: orderDoc._id, status: "processing", coinsCredited: { $ne: true } },
    { $set: { status: "created", processingStartedAt: null } }
  ).catch(() => {});
};

const markProcessingOrderFailed = async (orderDoc, errorReason) => {
  if (!orderDoc?._id) return;
  await PaymentOrder.updateOne(
    { _id: orderDoc._id, status: "processing", coinsCredited: { $ne: true } },
    {
      $set: {
        status: "failed",
        processingStartedAt: null,
        errorReason: String(errorReason || "Payment failed").slice(0, 300),
      },
    }
  ).catch(() => {});
};

const buildDevSandboxOrder = (orderAmount) => ({
  order_id: `order_dev_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
  payment_session_id: `session_dev_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
  order_amount: orderAmount,
  order_currency: "INR",
  order_status: "ACTIVE",
  is_dev_sandbox: true,
});

export const createPaymentOrder = async (req, res, next) => {
  try {
    if (req.userRole && req.userRole !== "client" && req.userRole !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Only client accounts can purchase coin packages.",
      });
    }

    const rawPackId = req.body.packId ?? req.body.packageId;
    const packId =
      rawPackId !== undefined && rawPackId !== null ? String(rawPackId).trim() : "";

    const pkg = findRechargePackage(packId);
    if (!pkg) {
      return res.status(400).json({
        success: false,
        message: "Invalid coin package selected.",
      });
    }

    if (req.body.coins !== undefined && req.body.coins !== null) {
      const requestedCoins = Number(req.body.coins);
      if (!Number.isFinite(requestedCoins) || requestedCoins !== pkg.coins) {
        return res.status(400).json({
          success: false,
          message: "Invalid package coin count.",
        });
      }
    }

    if (req.body.amount !== undefined && req.body.amount !== null) {
      const requestedAmount = Number(req.body.amount);
      if (
        !Number.isFinite(requestedAmount) ||
        Math.abs(requestedAmount - pkg.priceINR) > 0.01
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid package amount.",
        });
      }
    }

    const parsedCoins = pkg.coins;
    const parsedAmount = pkg.priceINR;
    const canonicalPackId = String(pkg.id);

    const authId = resolveAuthenticatedClientId(req);
    const bodyUserId = req.body.userId ? String(req.body.userId).trim() : null;
    if (authId && bodyUserId && req.userRole !== "admin" && bodyUserId !== String(authId)) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_USER_MISMATCH",
        message: "Forbidden: Cannot create a payment order for another account.",
      });
    }
    const resolvedUserId = authId || (req.userRole === "admin" ? bodyUserId : null);

    const userDoc = await resolveUserDoc(resolvedUserId);
    if (!userDoc?._id) {
      return res.status(401).json({
        success: false,
        message: "Valid client account is required to create a payment order.",
      });
    }
    if (userDoc.isWalletFrozen) {
      return res.status(403).json({
        success: false,
        code: "WALLET_FROZEN",
        message: "Your wallet is currently frozen by moderation. Coin purchases are temporarily paused.",
      });
    }
    if (userDoc.isBanned || userDoc.isDeleted) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_RESTRICTED",
        message: "Account is restricted and cannot initiate coin purchases.",
      });
    }
    const storedUserId = String(userDoc._id);

    // Resolve and enforce a real 10-digit Indian mobile number for Cashfree PG (never send dummy "9999999999")
    const rawBodyPhone =
      req.body.customerPhone !== undefined
        ? req.body.customerPhone
        : req.body.phone;
    let validatedCustomerPhone = null;

    if (rawBodyPhone !== undefined && rawBodyPhone !== null && String(rawBodyPhone).trim() !== "") {
      validatedCustomerPhone = normalizeIndianMobileNumber(rawBodyPhone);
      if (!validatedCustomerPhone) {
        return res.status(400).json({
          success: false,
          code: "INVALID_PHONE",
          message: "Please enter a valid 10-digit Indian mobile number (starting with 6–9).",
        });
      }
      if (userDoc.phone !== validatedCustomerPhone) {
        await User.updateOne(
          { _id: userDoc._id },
          { $set: { phone: validatedCustomerPhone } }
        ).catch(() => {});
        userDoc.phone = validatedCustomerPhone;
      }
    } else {
      validatedCustomerPhone =
        normalizeIndianMobileNumber(userDoc.phone) ||
        normalizeIndianMobileNumber(req.user?.phone);
    }

    if (!validatedCustomerPhone) {
      return res.status(400).json({
        success: false,
        code: "PHONE_REQUIRED",
        message:
          "Please provide a valid 10-digit Indian mobile number before proceeding to Cashfree checkout.",
      });
    }

    let cfConfig;
    try {
      cfConfig = getCashfreeConfig();
    } catch (configErr) {
      console.error("[Payment Gateway Config Error]:", configErr?.message);
      return res.status(503).json({
        success: false,
        message: "Payment gateway is currently unavailable. Please try again later.",
      });
    }

    const orderAmount = Number(parsedAmount.toFixed(2));
    const generatedOrderId = `rs_ord_${Date.now()}_${crypto
      .randomBytes(4)
      .toString("hex")}`;

    const orderMeta = buildOrderMeta(cfConfig.environment);
    const orderPayload = {
      order_id: generatedOrderId,
      order_amount: orderAmount,
      order_currency: "INR",
      customer_details: resolveCustomerDetails(
        userDoc,
        storedUserId,
        req,
        validatedCustomerPhone
      ),
      ...(Object.keys(orderMeta).length > 0 ? { order_meta: orderMeta } : {}),
      order_note: `RoseSparke Coin Pack ${canonicalPackId} (${parsedCoins} coins)`.slice(0, 200),
      order_tags: {
        pack_id: canonicalPackId.slice(0, 50),
        coins: String(parsedCoins),
        user_id: storedUserId.slice(0, 50),
      },
    };

    let cfOrder;
    let isLiveGateway = false;

    if (cfConfig.isConfigured) {
      // NEVER silently fall back to mock dev sandbox orders when Cashfree is configured!
      try {
        cfOrder = await createCashfreeOrder(orderPayload, cfConfig);
        if (!cfOrder?.order_id || !cfOrder?.payment_session_id) {
          throw new Error("Cashfree did not return a valid order_id or payment_session_id.");
        }
        isLiveGateway = true;
      } catch (gatewayErr) {
        console.error("[Cashfree Gateway Error]:", gatewayErr?.message);
        return res.status(503).json({
          success: false,
          message:
            "Payment gateway is temporarily unavailable. Please try again shortly.",
        });
      }
    } else {
      if (cfConfig.isProductionMode || process.env.NODE_ENV === "production") {
        return res.status(503).json({
          success: false,
          message: "Payment gateway is currently unavailable.",
        });
      }
      console.warn(
        "[Cashfree Dev Sandbox]: Credentials not configured; using isolated dev sandbox order"
      );
      cfOrder = buildDevSandboxOrder(orderAmount);
      isLiveGateway = false;
    }

    const paymentOrder = await PaymentOrder.create({
      orderId: cfOrder.order_id,
      paymentSessionId: cfOrder.payment_session_id || null,
      gateway: "Cashfree",
      userId: storedUserId,
      packId: canonicalPackId,
      coins: parsedCoins,
      amount: orderAmount,
      currency: "INR",
      status: "created",
      paymentMethod: "Cashfree Checkout",
    });

    return res.json({
      success: true,
      orderId: cfOrder.order_id,
      paymentSessionId: cfOrder.payment_session_id || null,
      environment: cfConfig.cfMode,
      cfMode: cfConfig.cfMode,
      amountPaise: Math.round(orderAmount * 100),
      currency: "INR",
      isLiveGateway,
      order: cfOrder,
      paymentOrder,
    });
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

export const verifyPayment = async (req, res, next) => {
  try {
    if (req.userRole && req.userRole !== "client" && req.userRole !== "admin") {
      return res.status(403).json({
        success: false,
        isPaid: false,
        message: "Forbidden: Only client accounts can verify coin purchases.",
      });
    }

    const orderId = String(
      req.body.orderId || req.body.order_id || ""
    ).trim();
    const requestedPaymentId =
      req.body.paymentId || req.body.cf_payment_id || null;
    const requestedPaymentMethod = req.body.paymentMethod || null;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        isPaid: false,
        message: "Order ID is required.",
      });
    }

    const authId = resolveAuthenticatedClientId(req);

    // Ownership check BEFORE acquiring the processing lock (prevents lock-DoS by non-owners)
    const preOrder = await PaymentOrder.findOne({ orderId });
    if (!preOrder) {
      return res.status(404).json({
        success: false,
        isPaid: false,
        message: "Order not found.",
      });
    }
    if (!authId && req.userRole !== "admin") {
      return res.status(401).json({
        success: false,
        isPaid: false,
        message: "Authentication required to verify this payment order.",
      });
    }
    if (
      req.userRole !== "admin" &&
      (!preOrder.userId || String(preOrder.userId) !== String(authId))
    ) {
      return res.status(403).json({
        success: false,
        isPaid: false,
        message: "Unauthorized: Payment order belongs to another account.",
      });
    }

    if (preOrder.status === "paid" || preOrder.coinsCredited) {
      if (!preOrder.walletCredited || !preOrder.ledgerCredited) {
        await ensureOrderWalletAndLedgerCredited({
          orderDoc: preOrder,
          canonicalUserId: preOrder.userId || authId,
          grossAmountINR: preOrder.amount,
          gatewayFeeINR: preOrder.gatewayFeeINR || 0,
          netAmountINR: preOrder.netAmountINR || 0,
        }).catch(() => {});
      }
      const existingUser = await resolveUserDoc(authId || preOrder.userId);
      return res.json({
        success: true,
        isPaid: true,
        message: "Order has already been processed and credited.",
        coinsAdded: preOrder.coins,
        newBalance: existingUser?.coinBalance,
        order: preOrder,
        alreadyProcessed: true,
      });
    }

    // Atomically lock order status -> "processing" (also permits recovering a failed attempt if Cashfree now shows PAID)
    const paymentOrder = await acquireOrderProcessingLock(orderId, {
      allowFailedRecovery: !orderId.startsWith("order_dev_"),
    });

    if (!paymentOrder) {
      const existing = await PaymentOrder.findOne({ orderId });
      if (existing && (existing.status === "paid" || existing.coinsCredited)) {
        const existingUser = await resolveUserDoc(authId || existing.userId);
        return res.json({
          success: true,
          isPaid: true,
          message: "Order has already been processed and credited.",
          coinsAdded: existing.coins,
          newBalance: existingUser?.coinBalance,
          order: existing,
          alreadyProcessed: true,
        });
      }
      if (existing?.status === "processing") {
        return res.status(409).json({
          success: false,
          isPaid: false,
          status: "processing",
          message:
            "Payment verification is already in progress. Please wait a moment and check status.",
        });
      }
      return res.status(400).json({
        success: false,
        isPaid: false,
        status: existing?.status || "unknown",
        message: `Order cannot be processed in its current status: ${existing?.status || "unknown"}`,
      });
    }

    try {
      if (orderId.startsWith("order_dev_")) {
        if (isProductionEnv()) {
          await markProcessingOrderFailed(
            paymentOrder,
            "Dev sandbox orders are forbidden in production"
          );
          return res.status(400).json({
            success: false,
            isPaid: false,
            message: "Sandbox orders cannot be verified in production.",
          });
        }

        const { paymentOrder: paidOrder, updatedUser, alreadyProcessed } =
          await finalizeAndCreditOrder({
            paymentOrder,
            paymentId: requestedPaymentId || `cf_dev_pay_${Date.now()}`,
            paymentMethod: requestedPaymentMethod || "Cashfree Dev Sandbox",
            isDevSandbox: true,
            authId,
            fallbackUserId: paymentOrder.userId,
            req,
          });

        return res.json({
          success: true,
          isPaid: true,
          ...(alreadyProcessed ? { alreadyProcessed: true } : {}),
          message: "Payment successfully verified and coins credited.",
          coinsAdded: paidOrder.coins,
          newBalance: updatedUser?.coinBalance,
          order: paidOrder,
        });
      }

      let cfConfig;
      try {
        cfConfig = getCashfreeConfig();
      } catch (configErr) {
        console.error("[Cashfree Verify Config Error]:", configErr?.message);
        await releaseProcessingLock(paymentOrder);
        return res.status(503).json({
          success: false,
          isPaid: false,
          message: "Payment gateway is currently unavailable.",
        });
      }

      if (!cfConfig.isConfigured) {
        await releaseProcessingLock(paymentOrder);
        return res.status(503).json({
          success: false,
          isPaid: false,
          message: "Payment gateway is currently unavailable.",
        });
      }

      const cfCheck = await verifyCashfreeOrderStatus(orderId, cfConfig, paymentOrder.amount);

      if (!cfCheck.isPaid) {
        if (cfCheck.isFailed) {
          await markProcessingOrderFailed(
            paymentOrder,
            `Cashfree status: ${cfCheck.orderStatus}`
          );
          return res.status(400).json({
            success: false,
            isPaid: false,
            status: "failed",
            orderStatus: cfCheck.orderStatus,
            message: `Payment failed or expired (${cfCheck.orderStatus}).`,
          });
        }

        await releaseProcessingLock(paymentOrder);
        return res.status(400).json({
          success: false,
          isPaid: false,
          status: "created",
          orderStatus: cfCheck.orderStatus,
          message:
            "Payment has not been completed yet. Please finish payment or check status again.",
        });
      }

      if (hasPaidAmountMismatch(cfCheck, paymentOrder.amount)) {
        await markProcessingOrderFailed(paymentOrder, "Paid amount or currency mismatch");
        return res.status(400).json({
          success: false,
          isPaid: false,
          message: "Payment amount verification failed.",
        });
      }

      // Derive paymentMethod and paymentId strictly from Cashfree's response (never client req.body)
      const resolvedMethod = cfCheck.paymentGroup
        ? `Cashfree (${cfCheck.paymentGroup})`
        : "Cashfree Checkout";

      const { paymentOrder: paidOrder, updatedUser, alreadyProcessed } =
        await finalizeAndCreditOrder({
          paymentOrder,
          paymentId: cfCheck.cfPaymentId,
          paymentMethod: resolvedMethod,
          paymentGroup: cfCheck.paymentGroup,
          bankReference: cfCheck.bankReference,
          feeDetails: cfCheck.feeDetails,
          isDevSandbox: false,
          authId,
          fallbackUserId: paymentOrder.userId,
          req,
        });

      return res.json({
        success: true,
        isPaid: true,
        ...(alreadyProcessed ? { alreadyProcessed: true } : {}),
        message: "Payment successfully verified and coins credited.",
        coinsAdded: paidOrder.coins,
        newBalance: updatedUser?.coinBalance,
        order: paidOrder,
      });
    } catch (verifyErr) {
      if (!verifyErr?.coinsAlreadyCredited) {
        await releaseProcessingLock(paymentOrder);
      }

      if (
        verifyErr?.status ||
        verifyErr?.gatewayResponse ||
        verifyErr?.name === "TimeoutError" ||
        verifyErr?.cause
      ) {
        console.error("[Cashfree Verification Error]:", verifyErr?.message);
        return res.status(502).json({
          success: false,
          isPaid: false,
          message:
            "Unable to verify payment with Cashfree right now. Please try checking status shortly.",
        });
      }

      throw verifyErr;
    }
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

export const verifyPaymentSignature = verifyPayment;

export const checkOrderStatus = async (req, res, next) => {
  try {
    if (req.userRole && req.userRole !== "client" && req.userRole !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Only client accounts can inspect payment orders.",
      });
    }

    const orderId = String(req.params.orderId || "").trim();
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required.",
      });
    }

    let order = await PaymentOrder.findOne({ orderId });
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    const authId = resolveAuthenticatedClientId(req);
    if (!authId && req.userRole !== "admin") {
      return res.status(401).json({
        success: false,
        message: "Authentication required to check this payment order.",
      });
    }
    if (
      req.userRole !== "admin" &&
      (!order.userId || String(order.userId) !== String(authId))
    ) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized: Payment order belongs to another account.",
      });
    }

    let latestBalance;

    const isStaleProcessing =
      order.status === "processing" &&
      !order.coinsCredited &&
      !order.paymentId &&
      new Date(order.processingStartedAt || order.updatedAt).getTime() <
        Date.now() - STALE_PROCESSING_LOCK_MS;

    if (
      (order.status === "created" || order.status === "failed" || isStaleProcessing) &&
      !order.coinsCredited &&
      !order.orderId.startsWith("order_dev_")
    ) {
      let cfConfig = null;
      try {
        cfConfig = getCashfreeConfig();
      } catch {
        cfConfig = null;
      }

      if (cfConfig?.isConfigured) {
        try {
          const cfCheck = await verifyCashfreeOrderStatus(order.orderId, cfConfig, order.amount);

          if (cfCheck.isPaid) {
            const lockedOrder = await acquireOrderProcessingLock(order.orderId, {
              allowFailedRecovery: true,
            });

            if (lockedOrder) {
              try {
                if (hasPaidAmountMismatch(cfCheck, lockedOrder.amount)) {
                  await markProcessingOrderFailed(
                    lockedOrder,
                    "Paid amount or currency mismatch"
                  );
                  order = (await PaymentOrder.findOne({ orderId: order.orderId })) || lockedOrder;
                } else {
                  const resolvedMethod = cfCheck.paymentGroup
                    ? `Cashfree (${cfCheck.paymentGroup})`
                    : "Cashfree Checkout";
                  const { paymentOrder: creditedOrder, updatedUser } =
                    await finalizeAndCreditOrder({
                      paymentOrder: lockedOrder,
                      paymentId: cfCheck.cfPaymentId,
                      paymentMethod: resolvedMethod,
                      paymentGroup: cfCheck.paymentGroup,
                      bankReference: cfCheck.bankReference,
                      feeDetails: cfCheck.feeDetails,
                      isDevSandbox: false,
                      authId,
                      fallbackUserId: lockedOrder.userId,
                      req,
                    });
                  order = creditedOrder;
                  latestBalance = updatedUser?.coinBalance;
                }
              } catch (creditErr) {
                if (!creditErr?.coinsAlreadyCredited) {
                  await releaseProcessingLock(lockedOrder);
                }
                throw creditErr;
              }
            } else {
              order = (await PaymentOrder.findOne({ orderId: order.orderId })) || order;
            }
          } else if (cfCheck.isFailed) {
            await PaymentOrder.updateOne(
              { orderId: order.orderId, status: "created", coinsCredited: { $ne: true } },
              {
                $set: {
                  status: "failed",
                  errorReason: `Cashfree status: ${cfCheck.orderStatus}`,
                },
              }
            );
            order = (await PaymentOrder.findOne({ orderId: order.orderId })) || order;
          }
        } catch (syncErr) {
          console.warn(
            "[Cashfree Status Sync Warning]:",
            syncErr?.message || "Unable to sync order status"
          );
        }
      }
    } else if (
      order.status === "paid" &&
      !order.feeReconciled &&
      !order.orderId.startsWith("order_dev_")
    ) {
      try {
        const cfConfig = getCashfreeConfig();
        if (cfConfig?.isConfigured) {
          const settlementData = await fetchCashfreeOrderSettlements(order.orderId, cfConfig).catch(
            () => null
          );
          const feeDetails = extractCashfreeFeeDetails({
            settlementData,
            grossAmountINR: order.amount,
          });
          if (feeDetails.hasExactFee) {
            const rec = await applyExactSettlementFeeToOrder(order.orderId, feeDetails, { req });
            if (rec?.order) order = rec.order;
          }
        }
      } catch {
        // Non-fatal; will reconcile later
      }
    }

    if (order.status === "paid" && latestBalance === undefined) {
      const userDoc = await resolveUserDoc(authId || order.userId);
      latestBalance = userDoc?.coinBalance;
    }

    return res.json({
      success: true,
      isPaid: order.status === "paid",
      status: order.status,
      ...(order.status === "paid" ? { coinsAdded: order.coins } : {}),
      ...(typeof latestBalance === "number" ? { newBalance: latestBalance } : {}),
      order,
    });
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

export const verifyCashfreeWebhookSignature = (
  rawBody,
  timestamp,
  signature,
  secret
) => {
  if (
    typeof rawBody !== "string" ||
    !rawBody ||
    typeof timestamp !== "string" ||
    !timestamp ||
    typeof signature !== "string" ||
    !signature ||
    typeof secret !== "string" ||
    !secret
  ) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}${rawBody}`)
    .digest("base64");

  const expectedBuf = Buffer.from(expected, "utf8");
  const signatureBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== signatureBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, signatureBuf);
};

export const handleCashfreeWebhook = async (req, res, next) => {
  try {
    let cfConfig;
    try {
      cfConfig = getCashfreeConfig();
    } catch (configErr) {
      console.error("[Cashfree Webhook Config Error]:", configErr?.message);
      return res.status(503).json({
        success: false,
        message: "Payment gateway webhook is not configured.",
      });
    }

    if (!cfConfig.isConfigured || !cfConfig.clientSecret) {
      return res.status(503).json({
        success: false,
        message: "Cashfree webhook secret is not configured.",
      });
    }

    const timestamp = String(req.headers["x-webhook-timestamp"] || "").trim();
    const signature = String(req.headers["x-webhook-signature"] || "").trim();

    // Require exact captured rawBody bytes (never re-serialize parsed req.body!)
    if (typeof req.rawBody !== "string" || !req.rawBody) {
      return res.status(400).json({
        success: false,
        message: "Missing raw webhook body for signature verification.",
      });
    }

    // Reject stale/replayed timestamps outside ±5 min window (B-CRIT-09)
    if (!isWebhookTimestampFresh(timestamp)) {
      return res.status(401).json({
        success: false,
        message: "Webhook timestamp is missing or outside allowed freshness window.",
      });
    }

    if (
      !verifyCashfreeWebhookSignature(
        req.rawBody,
        timestamp,
        signature,
        cfConfig.clientSecret
      )
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid webhook signature.",
      });
    }

    const eventType = String(req.body?.type || "").trim().toUpperCase();
    const webhookData = req.body?.data || {};
    const orderData = webhookData.order || {};
    const paymentData = webhookData.payment || {};
    const settlementData = webhookData.settlement || null;
    const refundData = webhookData.refund || null;
    const disputeData = webhookData.dispute || null;

    const orderId = String(
      orderData.order_id ||
        settlementData?.order_id ||
        refundData?.order_id ||
        disputeData?.order_id ||
        ""
    ).trim();
    if (!orderId) {
      if (
        eventType.includes("TEST") ||
        req.body?.test === true ||
        Object.keys(webhookData || {}).length === 0
      ) {
        return res.json({
          success: true,
          test: true,
          message: "Cashfree webhook test ping acknowledged.",
        });
      }
      return res.status(400).json({
        success: false,
        message: "Webhook payload missing order_id.",
      });
    }

    // 1. Settlement Webhook: Reconcile Cashfree's exact service_charge + service_tax
    if (
      eventType === "SETTLEMENT_WEBHOOK" ||
      eventType === "SETTLEMENT_SUCCESS" ||
      eventType === "ORDER_SETTLED"
    ) {
      const existingOrder = await PaymentOrder.findOne({ orderId });
      if (!existingOrder) {
        return res.status(404).json({ success: false, message: "Order not found." });
      }
      const feeDetails = extractCashfreeFeeDetails({
        settlementData: settlementData || webhookData,
        webhookData,
        grossAmountINR: existingOrder.amount,
      });
      const rec = await applyExactSettlementFeeToOrder(orderId, feeDetails, { req });
      return res.json({
        success: true,
        orderId,
        reconciled: Boolean(rec.reconciled),
        alreadyReconciled: Boolean(rec.alreadyReconciled),
        feeDeltaINR: rec.feeDeltaINR || 0,
        netDeltaINR: rec.netDeltaINR || 0,
      });
    }

    // 2. Dispute / Chargeback Webhook: Record dispute status and alert Admin
    if (eventType.includes("DISPUTE") || disputeData) {
      const disputeStatus = String(
        disputeData?.dispute_status || eventType || "DISPUTE_CREATED"
      )
        .trim()
        .toUpperCase();
      const existingOrder = await PaymentOrder.findOneAndUpdate(
        { orderId },
        { $set: { disputeStatus } },
        { new: true }
      );
      if (existingOrder) {
        await AuditLog.create({
          userId: String(existingOrder.userId || "system"),
          userRole: "client",
          action: "PAYMENT_DISPUTE_RECEIVED",
          ipAddress: req?.ip || "unknown",
          userAgent: req?.headers?.["user-agent"] || "Cashfree Webhook",
          details: {
            orderId,
            disputeStatus,
            disputeId: disputeData?.dispute_id || null,
            disputeAmount: disputeData?.dispute_amount ?? existingOrder.amount,
            reason: disputeData?.reason_description || disputeData?.reason || null,
          },
        }).catch(() => {});

        const io = req?.app?.get?.("io");
        if (io) {
          io.to("admin").emit("admin:financial-alert", {
            type: "payment_dispute",
            orderId,
            disputeStatus,
            message: `Cashfree dispute (${disputeStatus}) received for order ${orderId}.`,
          });
        }
      }
      return res.json({ success: true, orderId, disputeStatus });
    }

    // 3. Refund Webhook: Requires paid order, supports multiple partial refunds via refund_id dedup,
    //    never refunds non-refundable Cashfree PG fees, and performs atomic CAS wallet clawback.
    if (
      eventType === "REFUND_STATUS_WEBHOOK" ||
      String(refundData?.refund_status || "").toUpperCase() === "SUCCESS"
    ) {
      const refundStatus = String(refundData?.refund_status || "SUCCESS").toUpperCase();
      const refundAmount = round2(Math.max(0, Number(refundData?.refund_amount) || 0));
      const refundId = String(
        refundData?.cf_refund_id ||
          refundData?.refund_id ||
          `ref_${orderId}_${refundAmount}`
      ).trim();

      const existingOrder = await PaymentOrder.findOne({ orderId });
      if (!existingOrder) {
        return res.status(404).json({ success: false, message: "Order not found." });
      }
      if (existingOrder.status !== "paid") {
        return res.json({
          success: true,
          ignored: true,
          reason: "order_not_paid",
          orderId,
        });
      }

      if (refundStatus === "SUCCESS" && refundAmount > 0) {
        const alreadyRefunded = round2(Math.max(0, Number(existingOrder.refundedAmountINR) || 0));
        const maxRemainingRefundable = round2(Math.max(0, existingOrder.amount - alreadyRefunded));
        const effectiveRefundAmount = round2(Math.min(refundAmount, maxRemainingRefundable));

        if (effectiveRefundAmount > 0) {
          const nextCumulativeRefunded = round2(alreadyRefunded + effectiveRefundAmount);
          const updatedOrder = await PaymentOrder.findOneAndUpdate(
            {
              _id: existingOrder._id,
              status: "paid",
              processedRefundIds: { $ne: refundId },
              refundedAmountINR: alreadyRefunded,
            },
            {
              $set: {
                refundedAmountINR: nextCumulativeRefunded,
                refundStatus: "SUCCESS",
              },
              $addToSet: {
                processedRefundIds: refundId,
              },
            },
            { new: true }
          );

          if (updatedOrder) {
            const proportion =
              existingOrder.amount > 0
                ? Math.min(1, effectiveRefundAmount / existingOrder.amount)
                : 1;
            const proportionalFee = round2((existingOrder.gatewayFeeINR || 0) * proportion);
            const refundedNet = round2(Math.max(0, effectiveRefundAmount - proportionalFee));

            // Cashfree PG fees are non-refundable, so refundedFeeINR stays 0 in PlatformLedger
            await recordRefundInLedger({
              refundedGrossINR: effectiveRefundAmount,
              refundedFeeINR: 0,
              refundedNetINR: refundedNet,
            });

            const coinsToClawBack = Math.round((existingOrder.coins || 0) * proportion);
            let recoveredNetINR = 0;
            let unrecoveredNetINR = refundedNet;

            if (
              existingOrder.userId &&
              mongoose.isValidObjectId(existingOrder.userId) &&
              coinsToClawBack > 0
            ) {
              const clawback = await clawbackUserWalletForRefund(
                existingOrder.userId,
                coinsToClawBack,
                refundedNet
              );
              recoveredNetINR = clawback.recoveredNetINR;
              unrecoveredNetINR = clawback.unrecoveredNetINR;
            }

            if (unrecoveredNetINR > 0) {
              await recordUnrecoveredRefundInLedger(unrecoveredNetINR);
              const io = req?.app?.get?.("io");
              if (io) {
                io.to("admin").emit("admin:financial-alert", {
                  type: "unrecovered_refund",
                  orderId,
                  unrecoveredNetINR,
                  message: `Refund on order ${orderId} exceeded user's unspent wallet by ₹${unrecoveredNetINR.toFixed(2)}.`,
                });
              }
            }

            await AuditLog.create({
              userId: String(existingOrder.userId || "system"),
              userRole: "client",
              action: "PAYMENT_REFUND_PROCESSED",
              ipAddress: req?.ip || "unknown",
              userAgent: req?.headers?.["user-agent"] || "Cashfree Webhook",
              details: {
                orderId,
                refundId,
                refundAmount: effectiveRefundAmount,
                cumulativeRefundedINR: nextCumulativeRefunded,
                proportionalFee,
                refundedNet,
                recoveredNetINR,
                unrecoveredNetINR,
                coinsToClawBack,
              },
            }).catch(() => {});
          }
        }
      }

      return res.json({
        success: true,
        orderId,
        refundStatus,
        refundAmount,
      });
    }

    const paymentStatus = String(paymentData.payment_status || "")
      .trim()
      .toUpperCase();
    const cfPaymentId = paymentData.cf_payment_id
      ? String(paymentData.cf_payment_id)
      : null;
    const paymentGroup = paymentData.payment_group
      ? String(paymentData.payment_group)
      : null;
    const bankReference = paymentData.bank_reference
      ? String(paymentData.bank_reference)
      : null;
    const paidAmount = paymentData.payment_amount ?? null;
    const orderAmount = orderData.order_amount ?? null;
    const paidCurrency =
      paymentData.payment_currency || orderData.order_currency || null;

    if (
      eventType === "PAYMENT_SUCCESS_WEBHOOK" ||
      paymentStatus === "SUCCESS"
    ) {
      // Allow recovering from "failed" (from an earlier failed attempt on the same order_id)
      const lockedOrder = await acquireOrderProcessingLock(orderId, {
        allowFailedRecovery: true,
      });

      if (!lockedOrder) {
        const existing = await PaymentOrder.findOne({ orderId });
        if (!existing) {
          return res.status(404).json({
            success: false,
            message: "Order not found.",
          });
        }
        if (existing.status === "paid" || existing.coinsCredited) {
          if (!existing.walletCredited || !existing.ledgerCredited) {
            await ensureOrderWalletAndLedgerCredited({
              orderDoc: existing,
              canonicalUserId: existing.userId,
              grossAmountINR: existing.amount,
              gatewayFeeINR: existing.gatewayFeeINR || 0,
              netAmountINR: existing.netAmountINR || 0,
            }).catch(() => {});
          }
          if (!existing.feeReconciled) {
            const whFee = extractCashfreeFeeDetails({
              settlementData,
              paymentData,
              webhookData,
              grossAmountINR: existing.amount,
            });
            if (whFee.hasExactFee) {
              await applyExactSettlementFeeToOrder(orderId, whFee, { req }).catch(() => {});
            }
          }
          return res.json({
            success: true,
            isPaid: true,
            alreadyProcessed: true,
            orderId,
          });
        }
        return res.status(202).json({
          success: true,
          status: existing.status,
          orderId,
        });
      }

      try {
        if (
          hasPaidAmountMismatch(
            { cfOrder: { order_amount: orderAmount }, paidAmount, paidCurrency },
            lockedOrder.amount
          )
        ) {
          await markProcessingOrderFailed(
            lockedOrder,
            "Webhook paid amount or currency mismatch"
          );
          return res.status(400).json({
            success: false,
            isPaid: false,
            message: "Webhook payment amount verification failed.",
          });
        }

        let feeDetails = extractCashfreeFeeDetails({
          settlementData,
          paymentData,
          webhookData,
          grossAmountINR: lockedOrder.amount,
        });

        if (!feeDetails.hasExactFee && !orderId.startsWith("order_dev_")) {
          const fetchedSettlement = await fetchCashfreeOrderSettlements(orderId, cfConfig).catch(
            () => null
          );
          if (fetchedSettlement) {
            feeDetails = extractCashfreeFeeDetails({
              settlementData: fetchedSettlement,
              paymentData,
              webhookData,
              grossAmountINR: lockedOrder.amount,
            });
          }
        }

        const resolvedMethod = paymentGroup
          ? `Cashfree (${paymentGroup})`
          : "Cashfree Webhook";

        const { paymentOrder: paidOrder, updatedUser } = await finalizeAndCreditOrder({
          paymentOrder: lockedOrder,
          paymentId: cfPaymentId,
          paymentMethod: resolvedMethod,
          paymentGroup,
          bankReference,
          feeDetails,
          isDevSandbox: false,
          authId: lockedOrder.userId,
          fallbackUserId: lockedOrder.userId,
          req,
        });

        return res.json({
          success: true,
          isPaid: true,
          orderId,
          coinsAdded: paidOrder.coins,
          newBalance: updatedUser?.coinBalance,
          feeReconciled: paidOrder.feeReconciled,
        });
      } catch (creditErr) {
        if (!creditErr?.coinsAlreadyCredited) {
          await releaseProcessingLock(lockedOrder);
        }
        throw creditErr;
      }
    }

    // Non-terminal dropped attempt: keep order status "created" so user retry stays active
    if (
      eventType === "PAYMENT_USER_DROPPED_WEBHOOK" ||
      paymentStatus === "USER_DROPPED"
    ) {
      await PaymentOrder.updateOne(
        { orderId, status: "created", coinsCredited: { $ne: true } },
        {
          $set: {
            lastAttemptError: `Cashfree webhook: ${eventType || paymentStatus}`,
          },
        }
      );
      return res.json({
        success: true,
        isPaid: false,
        status: "created",
        orderId,
      });
    }

    if (
      eventType === "PAYMENT_FAILED_WEBHOOK" ||
      paymentStatus === "FAILED"
    ) {
      await PaymentOrder.updateOne(
        { orderId, status: "created", coinsCredited: { $ne: true } },
        {
          $set: {
            status: "failed",
            errorReason: `Cashfree webhook: ${eventType || paymentStatus}`,
            lastAttemptError: `Cashfree webhook: ${eventType || paymentStatus}`,
          },
        }
      );
      return res.json({
        success: true,
        isPaid: false,
        status: "failed",
        orderId,
      });
    }

    return res.json({
      success: true,
      ignored: true,
      eventType,
    });
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

/**
 * Reusable Cashfree settlement fee reconciler for both Admin API and background cron worker.
 */
export const reconcilePendingOrderSettlementsInternal = async ({ limit = 50, req = null } = {}) => {
  let cfConfig;
  try {
    cfConfig = getCashfreeConfig();
  } catch (configErr) {
    return {
      ok: false,
      statusCode: 503,
      message: configErr.message,
      checkedCount: 0,
      reconciledCount: 0,
      pendingCount: 0,
    };
  }

  if (!cfConfig.isConfigured) {
    return {
      ok: false,
      statusCode: 503,
      message: "Cashfree API credentials are not configured.",
      checkedCount: 0,
      reconciledCount: 0,
      pendingCount: 0,
    };
  }

  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));
  const pendingOrders = await PaymentOrder.find({
    status: "paid",
    feeReconciled: { $ne: true },
    orderId: { $not: /^order_dev_/ },
  })
    .sort({ paidAt: -1 })
    .limit(safeLimit);

  let reconciledCount = 0;
  let totalFeeDeltaINR = 0;
  let totalNetDeltaINR = 0;
  let totalVarianceDeltaINR = 0;
  const details = [];

  for (const order of pendingOrders) {
    try {
      const settlementData = await fetchCashfreeOrderSettlements(order.orderId, cfConfig).catch(
        () => null
      );
      const feeDetails = extractCashfreeFeeDetails({
        settlementData,
        grossAmountINR: order.amount,
      });
      if (feeDetails.hasExactFee) {
        const rec = await applyExactSettlementFeeToOrder(order.orderId, feeDetails, { req });
        if (rec.reconciled) {
          reconciledCount += 1;
          totalFeeDeltaINR = round2(totalFeeDeltaINR + (rec.feeDeltaINR || 0));
          totalNetDeltaINR = round2(totalNetDeltaINR + (rec.netDeltaINR || 0));
          totalVarianceDeltaINR = round2(totalVarianceDeltaINR + (rec.varianceDeltaINR || 0));
          details.push({
            orderId: order.orderId,
            actualFeeINR: rec.order.gatewayFeeINR,
            actualNetINR: rec.order.netAmountINR,
            feeDeltaINR: rec.feeDeltaINR,
            netDeltaINR: rec.netDeltaINR,
            varianceDeltaINR: rec.varianceDeltaINR || 0,
          });
        }
      }
    } catch (err) {
      console.warn(`[Settlement Sync] Failed for ${order.orderId}:`, err?.message);
    }
  }

  const pendingCount = Math.max(0, pendingOrders.length - reconciledCount);

  return {
    ok: true,
    statusCode: 200,
    checkedCount: pendingOrders.length,
    reconciledCount,
    reconciled: reconciledCount,
    pendingCount,
    pending: pendingCount,
    totalFeeDeltaINR,
    totalNetDeltaINR,
    totalVarianceDeltaINR,
    details,
  };
};

/**
 * Admin on-demand sync: Fetches exact Cashfree settlement commissions for any paid orders
 * whose feeReconciled flag is still false.
 */
export const reconcilePendingOrderSettlements = async (req, res, next) => {
  try {
    const requestedLimit = Number(req.body?.limit ?? req.query?.limit ?? 50);
    const result = await reconcilePendingOrderSettlementsInternal({
      limit: requestedLimit,
      req,
    });
    if (!result.ok) {
      return res.status(result.statusCode || 503).json({
        success: false,
        message: result.message,
      });
    }

    return res.json({
      success: true,
      checkedCount: result.checkedCount,
      reconciledCount: result.reconciledCount,
      reconciled: result.reconciled,
      pendingCount: result.pendingCount,
      pending: result.pending,
      totalFeeDeltaINR: result.totalFeeDeltaINR,
      totalNetDeltaINR: result.totalNetDeltaINR,
      totalVarianceDeltaINR: result.totalVarianceDeltaINR,
      details: result.details,
    });
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

export const handleCashfreePayoutWebhook = async (req, res, next) => {
  try {
    const timestamp = String(req.headers["x-webhook-timestamp"] || "").trim();
    const signature = String(req.headers["x-webhook-signature"] || "").trim();

    if (typeof req.rawBody !== "string" || !req.rawBody) {
      return res.status(400).json({
        success: false,
        message: "Missing raw webhook body for signature verification.",
      });
    }

    const result = await processCashfreePayoutWebhook({
      rawBody: req.rawBody,
      timestamp,
      signature,
      body: req.body,
      io: req.app?.get?.("io"),
    });

    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

/**
 * Returns the logged-in client's recharge payment orders (Paid, Pending, Failed)
 * and coin spend call history, plus wallet summary totals.
 */
export const getPaymentHistory = async (req, res, next) => {
  try {
    const clientId = resolveAuthenticatedClientId(req);
    if (!clientId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to view wallet history.",
      });
    }

    const userDoc = await resolveUserDoc(clientId);
    if (!userDoc?._id) {
      return res.status(404).json({
        success: false,
        message: "Client account not found.",
      });
    }

    const canonicalUserId = String(userDoc._id);
    const [rawOrders, rawSpends] = await Promise.all([
      PaymentOrder.find({ userId: canonicalUserId })
        .sort({ createdAt: -1 })
        .limit(100)
        .select(
          "orderId packId coins amount currency status paymentMethod paymentGroup paymentId bankReference coinsCredited paidAt createdAt errorReason refundStatus refundedAmountINR"
        )
        .lean(),
      CallTransaction.find({
        callerId: canonicalUserId,
        coinsDeducted: { $gt: 0 },
      })
        .sort({ createdAt: -1 })
        .limit(100)
        .select(
          "callId hostId hostName callType durationSeconds billedSeconds billedMinutes coinsDeducted createdAt"
        )
        .lean(),
    ]);

    let totalRechargedINR = 0;
    let totalCoinsPurchased = 0;
    let paidOrdersCount = 0;
    let pendingOrdersCount = 0;
    let failedOrdersCount = 0;

    const orders = rawOrders.map((ord) => {
      const normalized = String(ord.status || "created").toLowerCase();
      let displayStatus = "Pending";
      if (normalized === "paid" || ord.coinsCredited) {
        displayStatus = "Paid";
        paidOrdersCount += 1;
        totalRechargedINR += Number(ord.amount) || 0;
        totalCoinsPurchased += Number(ord.coins) || 0;
      } else if (normalized === "failed") {
        displayStatus = "Failed";
        failedOrdersCount += 1;
      } else {
        displayStatus = "Pending";
        pendingOrdersCount += 1;
      }

      const pkg = findRechargePackage(ord.packId);
      return {
        orderId: ord.orderId,
        packId: ord.packId,
        packLabel: pkg?.label || `Pack ${ord.packId}`,
        coins: Number(ord.coins) || 0,
        amount: round2(Number(ord.amount) || 0),
        currency: ord.currency || "INR",
        status: ord.status || "created",
        displayStatus,
        paymentMethod: ord.paymentMethod || "Cashfree Checkout",
        paymentGroup: ord.paymentGroup || null,
        paymentId: ord.paymentId || null,
        bankReference: ord.bankReference || null,
        coinsCredited: Boolean(ord.coinsCredited),
        paidAt: ord.paidAt || null,
        createdAt: ord.createdAt || null,
        errorReason: ord.errorReason || null,
        refundStatus: ord.refundStatus || null,
        refundedAmountINR: round2(Number(ord.refundedAmountINR) || 0),
      };
    });

    let totalCoinsSpent = 0;
    const coinSpends = rawSpends.map((tx) => {
      const coinsSpent = Number(tx.coinsDeducted) || 0;
      totalCoinsSpent += coinsSpent;
      const durationSec = Number(tx.durationSeconds) || 0;
      const billedSec = Number(tx.billedSeconds) || durationSec;
      return {
        id: String(tx._id),
        callId: tx.callId || String(tx._id),
        hostId: String(tx.hostId || ""),
        hostName: tx.hostName || "Host",
        callType: tx.callType === "video" ? "video" : "audio",
        durationSeconds: durationSec,
        billedSeconds: billedSec,
        billedMinutes: Number(tx.billedMinutes) || 0,
        coinsDeducted: coinsSpent,
        createdAt: tx.createdAt || null,
      };
    });

    return res.json({
      success: true,
      orders,
      coinSpends,
      summary: {
        coinBalance: Number(userDoc.coinBalance) || 0,
        rewardCoinBalance: Number(userDoc.rewardCoinBalance) || 0,
        totalRechargedINR: round2(totalRechargedINR),
        totalCoinsPurchased,
        totalCoinsSpent,
        paidOrdersCount,
        pendingOrdersCount,
        failedOrdersCount,
      },
    });
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

export default {
  createPaymentOrder,
  verifyPayment,
  verifyPaymentSignature,
  checkOrderStatus,
  getPaymentHistory,
  verifyCashfreeWebhookSignature,
  handleCashfreeWebhook,
  handleCashfreePayoutWebhook,
  applyExactSettlementFeeToOrder,
  reconcilePendingOrderSettlementsInternal,
  reconcilePendingOrderSettlements,
};
