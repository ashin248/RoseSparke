import crypto from "crypto";
import mongoose from "mongoose";
import { Host } from "../models/Host.js";
import { Payout } from "../models/Payout.js";
import { BankVerificationSession } from "../models/BankVerificationSession.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  PlatformLedger,
  getMainLedger,
  computeAdminWithdrawableINR,
  reserveAdminWithdrawalINR,
  finalizeAdminWithdrawalINR,
  refundAdminWithdrawalINR,
  recordHostPayoutCompletionInLedger,
  reverseCompletedHostPayoutInLedger,
  reverseCompletedAdminWithdrawalInLedger,
  setPayoutLiquidityAlert,
} from "../models/PlatformLedger.js";
import { round2 } from "../config/pricing.js";
import {
  getHostPayoutMinConfig,
  getPayoutDailyAutoLimit,
  getCashfreePayoutDefaultMode,
  estimateCashfreePayoutFeeINR,
  computeMaxAdminWithdrawableAfterFee,
  maskBankAccount,
  formatMaskedBankAccountX,
  isValidIfsc,
  isValidBankAccount,
  isValidUpiVpa,
  getCashfreePayoutConfig,
  getCashfreeVerificationConfig,
  createCashfreeBeneficiary,
  createCashfreeTransfer,
  getCashfreeTransferStatus,
  createCashfreeReversePennyDrop,
  getCashfreeReversePennyDropStatus,
  buildUpiIntentDeepLinks,
  isWebhookTimestampFresh,
  verifyCashfreePayoutWebhookSignature,
} from "../config/cashfreePayout.js";
import {
  encryptBankAccount,
  decryptBankAccount,
  getBankAccountLast4,
} from "../utils/cryptoHelper.js";
import {
  normalizeIndianMobileNumber,
  parseStrictBoolean,
} from "../utils/validationHelper.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const NOT_FOUND_REFUND_GRACE_MS = 5 * 60 * 1000;

const isCashfreeFundSourceError = (statusCode = "", reason = "") => {
  const code = String(statusCode || "").trim().toUpperCase();
  const msg = String(reason || "").trim().toLowerCase();
  return (
    code === "ERROR_SELECTING_FUND_SOURCE" ||
    code === "INVALID_PAYMENT_INSTRUMENT" ||
    code.includes("FUND_SOURCE") ||
    msg.includes("selecting fund source") ||
    msg.includes("account configuration")
  );
};

const formatCashfreeRejectionReason = (statusCode = "", rawReason = "") => {
  const cleanReason = String(rawReason || "").trim();
  if (isCashfreeFundSourceError(statusCode, cleanReason)) {
    const codeTag = String(statusCode || "ERROR_SELECTING_FUND_SOURCE").trim();
    return `Payout gateway account fund source is not configured or inactive for this transfer mode (${codeTag}). Amount has been safely refunded to wallet — Admin must verify Fund Sources in Cashfree Payouts Dashboard.`;
  }
  return cleanReason;
};

async function recordFundSourceAlertIfNeeded({
  payout,
  statusCode = null,
  reason = "",
  source = "Cashfree Payouts",
  io = null,
} = {}) {
  if (!payout || !isCashfreeFundSourceError(statusCode, reason)) return;
  const formattedMsg = formatCashfreeRejectionReason(statusCode, reason);
  await setPayoutLiquidityAlert({
    active: true,
    message: `Cashfree Payouts Fund Source Error on ₹${payout.amount} ${payout.recipientType} payout (${payout.payoutId}): ${formattedMsg}`,
    payoutId: payout.payoutId,
    amountINR: payout.amount,
  }).catch(() => {});

  io?.to("admin")?.emit("payout:liquidity-alert", {
    active: true,
    payoutId: payout.payoutId,
    recipientType: payout.recipientType,
    amount: payout.amount,
    code: String(statusCode || "ERROR_SELECTING_FUND_SOURCE"),
    message: formattedMsg,
    timestamp: new Date().toISOString(),
  });

  await AuditLog.create({
    userId: String(payout.hostId || payout.adminId || "system"),
    userRole: payout.recipientType === "admin" ? "admin" : "host",
    action: "PAYOUT_FUNDSOURCE_CONFIG_ERROR",
    ipAddress: "unknown",
    userAgent: source,
    details: {
      payoutId: payout.payoutId,
      transferId: payout.transferId,
      recipientType: payout.recipientType,
      transferMode: payout.transferMode || null,
      amount: payout.amount,
      gatewayStatusCode: statusCode || null,
      reason: formattedMsg,
    },
  }).catch(() => {});
}

const getMaxSinglePayoutINR = () => {
  const raw = Number(process.env.PAYOUT_MAX_SINGLE_AMOUNT_INR);
  return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : 500000;
};

/**
 * Strictly validates payout withdrawal amounts as safe positive whole integers within [minAmount, maxAmount].
 * Rejects booleans, arrays, objects, floats, NaN, and unsafe integers.
 */
const parseStrictPayoutAmount = (rawValue, minAmount) => {
  if (typeof rawValue === "boolean" || rawValue === null || rawValue === undefined) {
    return { valid: false, value: 0 };
  }
  if (typeof rawValue === "object") {
    return { valid: false, value: 0 };
  }
  if (typeof rawValue === "string" && !/^\s*\d+\s*$/.test(rawValue)) {
    return { valid: false, value: 0 };
  }
  const num = Number(rawValue);
  const maxAmount = getMaxSinglePayoutINR();
  if (!Number.isSafeInteger(num) || num < minAmount || num > maxAmount) {
    return { valid: false, value: 0, maxAmount };
  }
  return { valid: true, value: num, maxAmount };
};

export function getIstStartOfToday() {
  const shifted = new Date(Date.now() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
      0,
      0,
      0,
      0
    ) - IST_OFFSET_MS
  );
}

const sanitizeBeneficiaryId = (raw) =>
  String(raw || "")
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .slice(0, 48);

const computeDestinationHash = (dest) =>
  crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        mode: dest.mode || "",
        accountName: dest.accountName || "",
        bankAccount: dest.bankAccount || "",
        ifsc: dest.ifsc || "",
        upiId: dest.upiId || "",
      })
    )
    .digest("hex");

/**
 * Resolves Admin's payout account from PlatformLedger (or falls back to backend/.env).
 * Returns both raw (server-only) and masked (safe for frontend/API responses).
 */
export function getResolvedAdminPayoutAccount(ledgerDoc = null) {
  const dbAcc = ledgerDoc?.adminPayoutAccount || {};
  const hasDbOverride = Boolean(dbAcc.updatedAt);

  const envName = String(process.env.ADMIN_PAYOUT_ACCOUNT_NAME || "RoseSparke Admin").trim();
  const envBank = String(process.env.ADMIN_PAYOUT_BANK_ACCOUNT || "").trim();
  const envIfsc = String(process.env.ADMIN_PAYOUT_IFSC || "")
    .trim()
    .toUpperCase();
  const envUpi = String(process.env.ADMIN_PAYOUT_UPI_ID || "").trim();

  const accountName = String(dbAcc.accountName || "").trim() || envName || "RoseSparke Admin";
  const decryptedDbBank = decryptBankAccount(String(dbAcc.bankAccount || "").trim());
  const bankAccount = hasDbOverride
    ? decryptedDbBank
    : decryptedDbBank || envBank;
  const ifsc = hasDbOverride
    ? String(dbAcc.ifsc || "").trim().toUpperCase()
    : String(dbAcc.ifsc || "").trim().toUpperCase() || envIfsc;
  const upiId = hasDbOverride
    ? String(dbAcc.upiId || "").trim()
    : String(dbAcc.upiId || "").trim() || envUpi;

  const hasBank = Boolean(bankAccount && ifsc);
  const hasUpi = Boolean(upiId);
  let preferredMethod = dbAcc.preferredMethod === "upi" ? "upi" : "bank";
  if (preferredMethod === "upi" && !hasUpi && hasBank) preferredMethod = "bank";
  if (preferredMethod === "bank" && !hasBank && hasUpi) preferredMethod = "upi";

  return {
    raw: {
      accountName,
      bankAccount,
      ifsc,
      upiId,
      preferredMethod,
      cashfreeBeneficiaryId: String(dbAcc.cashfreeBeneficiaryId || "").trim(),
      cashfreeBeneficiaryHash: String(dbAcc.cashfreeBeneficiaryHash || "").trim(),
      updatedAt: dbAcc.updatedAt || null,
    },
    masked: {
      accountName,
      maskedBankAccount: maskBankAccount(bankAccount),
      bankAccountLast4: dbAcc.bankAccountLast4 || (bankAccount ? bankAccount.slice(-4) : ""),
      ifsc,
      upiId,
      preferredMethod,
      hasBankAccount: hasBank,
      hasUpiId: hasUpi,
      updatedAt: dbAcc.updatedAt || null,
    },
  };
}

/**
 * Updates Admin payout bank/UPI account or Auto-Payouts emergency pause state in PlatformLedger.
 */
export async function updateAdminPayoutSettings(payload = {}) {
  const ledger = await getMainLedger();
  const { raw: current } = getResolvedAdminPayoutAccount(ledger);

  const updates = {};
  const hasAccountChanges =
    payload.accountName !== undefined ||
    payload.bankAccount !== undefined ||
    payload.ifsc !== undefined ||
    payload.upiId !== undefined ||
    payload.preferredMethod !== undefined;

  if (hasAccountChanges) {
    const nextName =
      payload.accountName !== undefined
        ? String(payload.accountName || "").trim() || "RoseSparke Admin"
        : current.accountName;

    const rawIncomingBank =
      payload.bankAccount !== undefined ? String(payload.bankAccount || "").trim() : current.bankAccount;
    // If frontend submitted masked bullets, keep existing bank account unless explicitly cleared
    const nextBank = rawIncomingBank.includes("•") ? current.bankAccount : rawIncomingBank;

    const nextIfsc =
      payload.ifsc !== undefined
        ? String(payload.ifsc || "").trim().toUpperCase()
        : current.ifsc;

    const nextUpi =
      payload.upiId !== undefined ? String(payload.upiId || "").trim() : current.upiId;

    const nextMethod =
      payload.preferredMethod === "upi"
        ? "upi"
        : payload.preferredMethod === "bank"
        ? "bank"
        : current.preferredMethod || (nextBank ? "bank" : "upi");

    if (nextMethod === "bank") {
      if (!isValidBankAccount(nextBank)) {
        const err = new Error("Bank account number must be 9 to 18 digits.");
        err.statusCode = 400;
        throw err;
      }
      if (!isValidIfsc(nextIfsc)) {
        const err = new Error("Valid 11-character IFSC code is required (e.g., UBIN0567035).");
        err.statusCode = 400;
        throw err;
      }
    } else if (nextMethod === "upi") {
      if (!isValidUpiVpa(nextUpi)) {
        const err = new Error("Valid UPI ID is required (e.g., name@okaxis).");
        err.statusCode = 400;
        throw err;
      }
      if (nextBank && !isValidBankAccount(nextBank)) {
        const err = new Error("Bank account number must be 9 to 18 digits.");
        err.statusCode = 400;
        throw err;
      }
      if (nextIfsc && !isValidIfsc(nextIfsc)) {
        const err = new Error("Invalid IFSC code format.");
        err.statusCode = 400;
        throw err;
      }
    }

    const prevHash = computeDestinationHash({
      mode: current.preferredMethod,
      accountName: current.accountName,
      bankAccount: current.bankAccount,
      ifsc: current.ifsc,
      upiId: current.upiId,
    });
    const nextHash = computeDestinationHash({
      mode: nextMethod,
      accountName: nextName,
      bankAccount: nextBank,
      ifsc: nextIfsc,
      upiId: nextUpi,
    });

    updates.adminPayoutAccount = {
      accountName: nextName,
      bankAccount: nextBank ? encryptBankAccount(nextBank) : "",
      bankAccountLast4: nextBank ? getBankAccountLast4(nextBank) : "",
      ifsc: nextIfsc,
      upiId: nextUpi,
      preferredMethod: nextMethod,
      cashfreeBeneficiaryId: prevHash === nextHash ? current.cashfreeBeneficiaryId : "",
      cashfreeBeneficiaryHash: prevHash === nextHash ? current.cashfreeBeneficiaryHash : "",
      updatedAt: new Date(),
    };
  }

  if (payload.autoPayoutsPaused !== undefined) {
    const paused = parseStrictBoolean(payload.autoPayoutsPaused, false);
    updates.autoPayoutsPaused = paused;
    updates.autoPayoutsPausedReason = paused
      ? String(payload.autoPayoutsPausedReason || "Paused by Administrator").trim()
      : "";
    updates.autoPayoutsPausedAt = paused ? new Date() : null;
  }

  const updatedLedger = await PlatformLedger.findOneAndUpdate(
    { key: "main" },
    { $set: updates },
    { upsert: true, new: true }
  );

  const { masked } = getResolvedAdminPayoutAccount(updatedLedger);
  return {
    ledger: updatedLedger,
    adminPayoutAccount: masked,
    autoPayoutsPaused: Boolean(updatedLedger.autoPayoutsPaused),
    autoPayoutsPausedReason: updatedLedger.autoPayoutsPausedReason || "",
    autoPayoutsPausedAt: updatedLedger.autoPayoutsPausedAt || null,
  };
}

/**
 * Resolves and validates a Host's payout destination strictly from persisted MongoDB Host fields
 * (Bank + IFSC or UPI VPA). Never accepts unpersisted req.body destination injection,
 * never treats raw phone numbers as UPI VPAs, and properly parses UPI handles containing "bank" (e.g. @okhdfcbank).
 */
export function resolveHostPayoutDestination(
  host,
  { paymentMethod = "" } = {}
) {
  const bankAccount = decryptBankAccount(String(host?.bankDetails?.accountNumber || "").trim());
  const ifsc = String(host?.bankDetails?.ifsc || "")
    .trim()
    .toUpperCase();
  const hostAccountName = String(host?.bankDetails?.accountName || host?.name || "RoseSparke Host").trim();
  const resolvedUpi = String(host?.upiId || "").trim();

  const methodHint = String(paymentMethod || "").trim().toLowerCase();
  // Check UPI prefixes/enums FIRST so handles like "UPI: alice@okhdfcbank" are NEVER misrouted to IMPS
  const wantsUpi =
    methodHint === "upi" ||
    methodHint.startsWith("upi:") ||
    methodHint.startsWith("upi (") ||
    methodHint.startsWith("upi ") ||
    methodHint.startsWith("gpay");
  const wantsBank =
    !wantsUpi &&
    (methodHint === "bank" ||
      methodHint === "imps" ||
      methodHint.startsWith("bank") ||
      methodHint.startsWith("imps"));

  const hasBankFields = Boolean(bankAccount && ifsc);
  const hasUpiField = Boolean(resolvedUpi);
  const hostPref = String(host?.preferredPayoutMethod || "")
    .trim()
    .toLowerCase();

  let chosenType = null;
  if (wantsUpi && hasUpiField) {
    chosenType = "upi";
  } else if (wantsBank && hasBankFields) {
    chosenType = "bank";
  } else if (hostPref === "upi" && hasUpiField) {
    chosenType = "upi";
  } else if (hostPref === "bank" && hasBankFields) {
    chosenType = "bank";
  } else if (hasBankFields) {
    chosenType = "bank";
  } else if (hasUpiField) {
    chosenType = "upi";
  }

  if (!chosenType) {
    return {
      valid: false,
      message: "Please link a valid Bank Account + IFSC or UPI ID (e.g., name@upi) in your profile before withdrawing.",
    };
  }

  if (chosenType === "bank") {
    if (!isValidBankAccount(bankAccount)) {
      return {
        valid: false,
        message: "Invalid bank account number. Please save a valid 9-18 digit bank account number.",
      };
    }
    if (!isValidIfsc(ifsc)) {
      return {
        valid: false,
        message: "Invalid IFSC code. Please save a valid 11-character bank IFSC code.",
      };
    }
    const maskedBank = maskBankAccount(bankAccount);
    const rawDestination = {
      mode: "imps",
      accountName: hostAccountName,
      bankAccount,
      ifsc,
      upiId: "",
      remarks: "RoseSparke Host Payout",
    };
    return {
      valid: true,
      transferMode: "imps",
      paymentMethodLabel: `Bank Account (${maskedBank})`,
      destinationHash: computeDestinationHash(rawDestination),
      rawDestination,
      maskedAccountDetails: {
        upiId: "",
        gpayNumber: "",
        bankAccount: maskedBank,
        bankAccountLast4: bankAccount.slice(-4),
        ifsc,
        accountName: hostAccountName,
      },
    };
  }

  if (!isValidUpiVpa(resolvedUpi)) {
    return {
      valid: false,
      message: "Invalid UPI ID. Please link a valid UPI ID (e.g., username@okicici).",
    };
  }

  const rawDestination = {
    mode: "upi",
    accountName: hostAccountName,
    bankAccount: "",
    ifsc: "",
    upiId: resolvedUpi,
    remarks: "RoseSparke Host Payout",
  };
  return {
    valid: true,
    transferMode: "upi",
    paymentMethodLabel: `UPI (${resolvedUpi})`,
    destinationHash: computeDestinationHash(rawDestination),
    rawDestination,
    maskedAccountDetails: {
      upiId: resolvedUpi,
      gpayNumber: resolvedUpi,
      bankAccount: "",
      bankAccountLast4: "",
      ifsc: "",
      accountName: hostAccountName,
    },
  };
}

/**
 * Resolves and validates Admin's payout destination (Bank + IFSC or UPI VPA).
 */
export function resolveAdminPayoutDestination(ledgerDoc) {
  const { raw, masked } = getResolvedAdminPayoutAccount(ledgerDoc);
  const preferUpi = raw.preferredMethod === "upi" && Boolean(raw.upiId);

  if (!preferUpi && (raw.bankAccount || raw.ifsc)) {
    if (!isValidBankAccount(raw.bankAccount) || !isValidIfsc(raw.ifsc)) {
      return {
        valid: false,
        message: "Admin payout bank account or IFSC is invalid. Please update Admin payout settings.",
      };
    }
    return {
      valid: true,
      transferMode: "imps",
      paymentMethodLabel: `Bank Account (${masked.maskedBankAccount})`,
      rawAccount: raw,
      rawDestination: {
        mode: "imps",
        accountName: raw.accountName || "RoseSparke Admin",
        bankAccount: raw.bankAccount,
        ifsc: raw.ifsc,
        upiId: "",
        remarks: "RoseSparke Admin Withdrawal",
      },
      maskedAccountDetails: {
        upiId: "",
        gpayNumber: "",
        bankAccount: masked.maskedBankAccount,
        bankAccountLast4: masked.bankAccountLast4,
        ifsc: raw.ifsc,
        accountName: raw.accountName || "RoseSparke Admin",
      },
    };
  }

  if (raw.upiId) {
    if (!isValidUpiVpa(raw.upiId)) {
      return {
        valid: false,
        message: "Admin payout UPI ID is invalid. Please update Admin payout settings.",
      };
    }
    return {
      valid: true,
      transferMode: "upi",
      paymentMethodLabel: `UPI (${raw.upiId})`,
      rawAccount: raw,
      rawDestination: {
        mode: "upi",
        accountName: raw.accountName || "RoseSparke Admin",
        bankAccount: "",
        ifsc: "",
        upiId: raw.upiId,
        remarks: "RoseSparke Admin Withdrawal",
      },
      maskedAccountDetails: {
        upiId: raw.upiId,
        gpayNumber: raw.upiId,
        bankAccount: "",
        bankAccountLast4: "",
        ifsc: "",
        accountName: raw.accountName || "RoseSparke Admin",
      },
    };
  }

  return {
    valid: false,
    message: "No Admin payout bank account or UPI ID is configured.",
  };
}

export function emitPayoutUpdated(io, payout, extra = {}) {
  if (!io || !payout) return;
  const payload = {
    payout: typeof payout.toJSON === "function" ? payout.toJSON() : payout,
    payoutId: payout.payoutId,
    recipientType: payout.recipientType || "host",
    hostId: payout.hostId ? String(payout.hostId) : null,
    status: payout.status,
    amount: payout.amount,
    utr: payout.utr || null,
    ...extra,
  };
  if (payout.hostId) {
    io.to(`user:${payout.hostId}`).emit("payout:updated", payload);
  }
  io.to("admin").emit("payout:updated", payload);
}

/**
 * Atomically marks a pending/processing Payout as completed and updates PlatformLedger once.
 */
export async function completePayoutAtomically(
  payoutObjId,
  {
    utr = null,
    cfTransferId = null,
    beneficiaryId = null,
    gatewayStatus = "SUCCESS",
    gatewayStatusCode = null,
    actualFeeINR = null,
    isDevSandbox = false,
    adminNotes = undefined,
    allowedSourceStatuses: extraStatuses = null,
    io = null,
  } = {}
) {
  const existing = await Payout.findById(payoutObjId);
  if (!existing) return { completed: false, notFound: true };

  const feeToRecord = round2(
    Math.max(
      0,
      actualFeeINR !== null && actualFeeINR !== undefined && Number.isFinite(Number(actualFeeINR))
        ? Number(actualFeeINR)
        : existing.payoutFeeINR > 0
        ? existing.payoutFeeINR
        : estimateCashfreePayoutFeeINR(existing.amount, existing.transferMode || "imps")
    )
  );

  const setPayload = {
    status: "completed",
    processedAt: new Date(),
    requiresAdminReview: false,
    payoutFeeINR: feeToRecord,
    feeRecordedInLedger: true,
    gatewayStatus: gatewayStatus || "SUCCESS",
    isDevSandbox: Boolean(isDevSandbox || existing.isDevSandbox),
  };
  if (utr) setPayload.utr = String(utr);
  if (cfTransferId) setPayload.cfTransferId = String(cfTransferId);
  if (beneficiaryId) setPayload.beneficiaryId = String(beneficiaryId);
  if (gatewayStatusCode) setPayload.gatewayStatusCode = String(gatewayStatusCode);
  if (adminNotes !== undefined) setPayload.adminNotes = adminNotes;

  const allowedSourceStatuses = Array.isArray(extraStatuses) ? extraStatuses : ["pending", "processing"];
  const lockedPayout = await Payout.findOneAndUpdate(
    {
      _id: payoutObjId,
      status: { $in: allowedSourceStatuses },
    },
    { $set: setPayload },
    { new: true }
  );

  if (!lockedPayout) {
    return { completed: false, alreadyProcessed: true, payout: existing };
  }

  let updatedLedger = null;
  if (lockedPayout.recipientType === "admin") {
    updatedLedger = await finalizeAdminWithdrawalINR(
      lockedPayout.amount,
      feeToRecord,
      lockedPayout.reservedFeeINR ?? feeToRecord
    );
  } else {
    updatedLedger = await recordHostPayoutCompletionInLedger(lockedPayout.amount, feeToRecord);
  }

  // Only auto-clear low-liquidity alert if this completed payout covers or exceeds the alerted shortfall amount
  if (
    updatedLedger?.payoutLiquidityAlert?.active &&
    lockedPayout.amount >= (Number(updatedLedger.payoutLiquidityAlert.amountINR) || 0)
  ) {
    await setPayoutLiquidityAlert({ active: false }).catch(() => {});
  }

  let remainingBalance;
  if (lockedPayout.recipientType === "host" && lockedPayout.hostId) {
    const h = await Host.findById(lockedPayout.hostId).select("earningsPending").lean();
    remainingBalance = h?.earningsPending;
  } else if (updatedLedger) {
    remainingBalance = computeAdminWithdrawableINR(updatedLedger);
  }

  emitPayoutUpdated(io, lockedPayout, {
    refunded: false,
    ...(remainingBalance !== undefined ? { remainingBalance } : {}),
    ...(updatedLedger ? { adminWithdrawableINR: computeAdminWithdrawableINR(updatedLedger) } : {}),
  });

  return {
    completed: true,
    payout: lockedPayout,
    ledger: updatedLedger,
    remainingBalance,
  };
}

/**
 * Atomically transitions a Payout to failed/reversed/rejected and refunds balance once.
 * Supports post-completion bank reversals (TRANSFER_REVERSED) when terminalStatus === "reversed",
 * reversing PlatformLedger withdrawn totals and restoring Host/Admin balance atomically.
 */
export async function refundPayoutAtomically(
  payoutObjId,
  {
    terminalStatus = "failed",
    reason = "",
    gatewayStatus = null,
    gatewayStatusCode = null,
    adminNotes = undefined,
    io = null,
  } = {}
) {
  const allowedTerminal = ["failed", "reversed", "rejected"].includes(terminalStatus)
    ? terminalStatus
    : "failed";

  const allowedSourceStatuses =
    allowedTerminal === "reversed"
      ? ["pending", "processing", "completed"]
      : ["pending", "processing"];

  const now = new Date();
  const setPayload = {
    status: allowedTerminal,
    refundedAt: now,
    processedAt: now,
    requiresAdminReview: false,
    failureReason: reason ? String(reason).slice(0, 500) : null,
  };
  if (gatewayStatus) setPayload.gatewayStatus = String(gatewayStatus);
  if (gatewayStatusCode) setPayload.gatewayStatusCode = String(gatewayStatusCode);
  if (adminNotes !== undefined) setPayload.adminNotes = adminNotes;

  const prePayout = await Payout.findOneAndUpdate(
    {
      _id: payoutObjId,
      status: { $in: allowedSourceStatuses },
      refundedAt: null,
    },
    { $set: setPayload },
    { new: false }
  );

  if (!prePayout) {
    const current = await Payout.findById(payoutObjId);
    return { refunded: false, alreadyTerminal: true, payout: current };
  }

  const wasCompleted = prePayout.status === "completed";
  const lockedPayout = (await Payout.findById(payoutObjId)) || {
    ...prePayout.toObject(),
    ...setPayload,
  };

  let remainingBalance = null;
  let updatedLedger = null;

  if (lockedPayout.recipientType === "admin") {
    updatedLedger = wasCompleted
      ? await reverseCompletedAdminWithdrawalInLedger(lockedPayout.amount)
      : await refundAdminWithdrawalINR(
          lockedPayout.amount,
          lockedPayout.reservedFeeINR || 0
        );
    remainingBalance = computeAdminWithdrawableINR(updatedLedger);
  } else if (lockedPayout.hostId) {
    if (wasCompleted) {
      updatedLedger = await reverseCompletedHostPayoutInLedger(lockedPayout.amount);
    }
    const refundedHost = await Host.findOneAndUpdate(
      { _id: lockedPayout.hostId },
      [
        {
          $set: {
            earningsPending: {
              $round: [
                { $add: [{ $ifNull: ["$earningsPending", 0] }, lockedPayout.amount] },
                2,
              ],
            },
          },
        },
      ],
      { new: true, updatePipeline: true }
    );
    remainingBalance = refundedHost?.earningsPending ?? null;
  }

  if (wasCompleted) {
    await AuditLog.create({
      userId: String(lockedPayout.hostId || lockedPayout.adminId || "system"),
      userRole: lockedPayout.recipientType === "admin" ? "admin" : "host",
      action: "PAYOUT_POST_COMPLETION_REVERSED",
      ipAddress: "127.0.0.1",
      userAgent: "Cashfree Payout Webhook",
      details: {
        payoutId: lockedPayout.payoutId,
        transferId: lockedPayout.transferId,
        recipientType: lockedPayout.recipientType,
        amount: lockedPayout.amount,
        previousStatus: "completed",
        reason: lockedPayout.failureReason,
      },
    }).catch(() => {});

    io?.to("admin")?.emit("admin:financial-alert", {
      type: "payout_post_completion_reversed",
      payoutId: lockedPayout.payoutId,
      recipientType: lockedPayout.recipientType,
      amount: lockedPayout.amount,
      reason: lockedPayout.failureReason,
      timestamp: now.toISOString(),
    });
  }

  emitPayoutUpdated(io, lockedPayout, {
    refunded: true,
    wasCompletedReversal: wasCompleted,
    ...(remainingBalance !== null ? { remainingBalance } : {}),
    ...(updatedLedger ? { adminWithdrawableINR: computeAdminWithdrawableINR(updatedLedger) } : {}),
  });

  return {
    refunded: true,
    wasCompletedReversal: wasCompleted,
    payout: lockedPayout,
    remainingBalance,
    ledger: updatedLedger,
  };
}

async function ensureCashfreeBeneficiary({
  beneficiaryId,
  rawDestination,
  recipientContact = {},
  cachedBeneficiary = {},
  onBeneficiarySaved = null,
  cfConfig,
}) {
  const destHash = computeDestinationHash(rawDestination);
  if (
    cachedBeneficiary?.beneficiaryId &&
    cachedBeneficiary?.beneficiaryHash === destHash
  ) {
    return cachedBeneficiary.beneficiaryId;
  }

  // Destination-hashed beneficiary_id ensures updating Bank/UPI registers a fresh Cashfree
  // beneficiary instead of hitting 409 on an old beneficiary_id pointing to stale details.
  const versionedBeneficiaryId = `${sanitizeBeneficiaryId(beneficiaryId).slice(0, 39)}_${destHash.slice(0, 8)}`;

  const instrumentDetails =
    rawDestination.mode === "imps"
      ? {
          bank_account_number: rawDestination.bankAccount,
          bank_ifsc: rawDestination.ifsc,
        }
      : {
          vpa: rawDestination.upiId,
        };

  const validBeneficiaryPhone = normalizeIndianMobileNumber(recipientContact.phone);
  const beneficiaryPayload = {
    beneficiary_id: versionedBeneficiaryId,
    beneficiary_name: String(rawDestination.accountName || "RoseSparke Recipient").slice(0, 100),
    beneficiary_instrument_details: instrumentDetails,
    beneficiary_contact_details: {
      beneficiary_email: recipientContact.email || "payouts@rosesparke.com",
      ...(validBeneficiaryPhone
        ? {
            beneficiary_phone: validBeneficiaryPhone,
            beneficiary_country_code: "+91",
          }
        : {}),
    },
  };

  try {
    await createCashfreeBeneficiary(beneficiaryPayload, cfConfig);
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    const code = String(err?.code || "").toLowerCase();
    const isAlreadyExists =
      err?.status === 409 ||
      code.includes("already_exist") ||
      msg.includes("already exist");
    if (!isAlreadyExists) {
      throw err;
    }
  }

  if (typeof onBeneficiarySaved === "function") {
    await onBeneficiarySaved({
      beneficiaryId: versionedBeneficiaryId,
      beneficiaryHash: destHash,
    }).catch(() => {});
  }

  return versionedBeneficiaryId;
}

/**
 * Executes a Cashfree Payouts V2 transfer (or Dev Sandbox transfer outside production).
 * Always instructs Cashfree to transfer 100% of payout.amount (zero fee deducted from recipient).
 */
export async function dispatchCashfreeTransfer({
  payout,
  rawDestination,
  beneficiaryIdBase,
  recipientContact = {},
  cachedBeneficiary = {},
  onBeneficiarySaved = null,
  io = null,
}) {
  let cfConfig;
  try {
    cfConfig = getCashfreePayoutConfig();
  } catch (cfgErr) {
    const refundRes = await refundPayoutAtomically(payout._id, {
      terminalStatus: "failed",
      reason: cfgErr?.message || "Payout gateway configuration error",
      gatewayStatus: "CONFIG_ERROR",
      io,
    });
    return {
      ok: false,
      refunded: refundRes.refunded,
      error: "Payout service is temporarily unavailable.",
      payout: refundRes.payout,
      remainingBalance: refundRes.remainingBalance,
    };
  }

  if (cfConfig.isDevSandbox) {
    if (cfConfig.isProductionMode || process.env.NODE_ENV === "production") {
      throw new Error("Dev sandbox payout simulation is strictly forbidden in production.");
    }
    const devUtr = `DEVUTR${Date.now().toString().slice(-8)}${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;
    const devCfTransferId = `cf_dev_tr_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const transferMode = payout.transferMode || rawDestination.mode || "imps";
    const estimatedFee = estimateCashfreePayoutFeeINR(payout.amount, transferMode);
    const devDestHash = computeDestinationHash(rawDestination);
    const devBeneficiaryId = `${sanitizeBeneficiaryId(beneficiaryIdBase).slice(0, 39)}_${devDestHash.slice(0, 8)}`;

    const completed = await completePayoutAtomically(payout._id, {
      utr: devUtr,
      cfTransferId: devCfTransferId,
      beneficiaryId: devBeneficiaryId,
      gatewayStatus: "SUCCESS",
      gatewayStatusCode: "200",
      actualFeeINR: estimatedFee,
      isDevSandbox: true,
      io,
    });

    return {
      ok: true,
      isDevSandbox: true,
      pendingWebhook: false,
      payout: completed.payout,
      remainingBalance: completed.remainingBalance,
    };
  }

  let transferDispatchedToGateway = false;
  try {
    const registeredBeneficiaryId = await ensureCashfreeBeneficiary({
      beneficiaryId: beneficiaryIdBase,
      rawDestination,
      recipientContact,
      cachedBeneficiary,
      onBeneficiarySaved,
      cfConfig,
    });

    const transferId = payout.transferId || payout.payoutId;
    const transferPayload = {
      transfer_id: transferId,
      transfer_amount: Number(Number(payout.amount).toFixed(2)),
      transfer_currency: "INR",
      transfer_mode: payout.transferMode || rawDestination.mode || "upi",
      beneficiary_details: {
        beneficiary_id: registeredBeneficiaryId,
      },
      ...(cfConfig.fundsourceId ? { fundsource_id: cfConfig.fundsourceId } : {}),
      ...(rawDestination.remarks
        ? { transfer_remarks: String(rawDestination.remarks).slice(0, 70) }
        : {}),
    };

    await Payout.updateOne(
      { _id: payout._id },
      { $set: { beneficiaryId: registeredBeneficiaryId, gatewayDispatchedAt: new Date() } }
    ).catch(() => {});

    transferDispatchedToGateway = true;
    const cfResp = await createCashfreeTransfer(transferPayload, cfConfig);

    const gwStatus = String(cfResp?.status || "RECEIVED").trim().toUpperCase();
    const cfTransferId = cfResp?.cf_transfer_id ? String(cfResp.cf_transfer_id) : null;
    const utr = cfResp?.transfer_utr || cfResp?.utr || null;
    const statusCode = cfResp?.status_code ? String(cfResp.status_code) : null;

    const hasExactFee =
      cfResp?.transfer_service_charge !== undefined &&
      cfResp?.transfer_service_charge !== null;
    const resolvedFee = hasExactFee
      ? round2(
          (Number(cfResp.transfer_service_charge) || 0) +
            (Number(cfResp.transfer_service_tax) || 0)
        )
      : estimateCashfreePayoutFeeINR(
          payout.amount,
          payout.transferMode || rawDestination.mode || "imps"
        );

    if (gwStatus === "SUCCESS") {
      const completed = await completePayoutAtomically(payout._id, {
        utr,
        cfTransferId,
        beneficiaryId: registeredBeneficiaryId,
        gatewayStatus: gwStatus,
        gatewayStatusCode: statusCode,
        actualFeeINR: resolvedFee,
        isDevSandbox: false,
        io,
      });

      return {
        ok: true,
        isDevSandbox: false,
        pendingWebhook: false,
        payout: completed.payout,
        remainingBalance: completed.remainingBalance,
      };
    }

    if (gwStatus === "FAILED" || gwStatus === "REJECTED" || gwStatus === "REVERSED") {
      const formattedReason =
        formatCashfreeRejectionReason(
          statusCode,
          cfResp?.status_description || cfResp?.message || `Cashfree transfer ${gwStatus}`
        ) || `Cashfree transfer ${gwStatus}`;
      await recordFundSourceAlertIfNeeded({
        payout,
        statusCode,
        reason: formattedReason,
        source: "Cashfree Payouts Transfer",
        io,
      });
      const refundRes = await refundPayoutAtomically(payout._id, {
        terminalStatus: gwStatus.toLowerCase(),
        reason: formattedReason,
        gatewayStatus: gwStatus,
        gatewayStatusCode: statusCode,
        io,
      });

      return {
        ok: false,
        refunded: refundRes.refunded,
        error: refundRes.payout?.failureReason || `Transfer ${gwStatus}`,
        payout: refundRes.payout,
        remainingBalance: refundRes.remainingBalance,
      };
    }

    const processingPayout = await Payout.findByIdAndUpdate(
      payout._id,
      {
        $set: {
          cfTransferId,
          beneficiaryId: registeredBeneficiaryId,
          payoutFeeINR: resolvedFee,
          gatewayStatus: gwStatus,
          gatewayStatusCode: statusCode,
          ...(utr ? { utr: String(utr) } : {}),
        },
      },
      { new: true }
    );

    emitPayoutUpdated(io, processingPayout, { refunded: false });

    return {
      ok: true,
      isDevSandbox: false,
      pendingWebhook: true,
      payout: processingPayout,
    };
  } catch (gatewayErr) {
    const errMsg = String(gatewayErr?.message || "Cashfree Payouts transfer failed");
    const errCode = String(gatewayErr?.code || "").toLowerCase();
    const httpStatus = Number(gatewayErr?.status) || 0;
    const isLiquidityShortfall =
      errCode.includes("insufficient_balance") ||
      errCode.includes("insufficient_fund") ||
      /insufficient.*(balance|fund)/i.test(errMsg);

    if (isLiquidityShortfall) {
      await setPayoutLiquidityAlert({
        active: true,
        message: `Cashfree Payouts wallet has insufficient balance for ₹${payout.amount} ${payout.recipientType} payout (${payout.payoutId}): ${errMsg}`,
        payoutId: payout.payoutId,
        amountINR: payout.amount,
      }).catch(() => {});

      io?.to("admin")?.emit("payout:liquidity-alert", {
        active: true,
        payoutId: payout.payoutId,
        recipientType: payout.recipientType,
        amount: payout.amount,
        message: errMsg,
        timestamp: new Date().toISOString(),
      });

      await AuditLog.create({
        userId: String(payout.hostId || payout.adminId || "system"),
        userRole: payout.recipientType === "admin" ? "admin" : "host",
        action: "PAYOUT_WALLET_LOW_LIQUIDITY",
        ipAddress: "unknown",
        userAgent: "Cashfree Payouts",
        details: {
          payoutId: payout.payoutId,
          transferId: payout.transferId,
          recipientType: payout.recipientType,
          amount: payout.amount,
          errorCode: errCode || null,
          errorMessage: errMsg,
        },
      }).catch(() => {});
    }

    // CRITICAL SAFETY GUARDRAIL (B-CRIT-06):
    // Auto-refund ONLY if Cashfree deterministically rejected the request (4xx) OR
    // if the error occurred BEFORE POST /transfers was ever sent (e.g. beneficiary setup error).
    // On ambiguous transport/timeout/5xx errors AFTER POST /transfers was sent,
    // NEVER blind-refund (Cashfree may have executed the transfer!) — keep "processing" for webhook/reconciler!
    const isDeterministicRejection =
      !transferDispatchedToGateway || (httpStatus >= 400 && httpStatus < 500);

    if (!isDeterministicRejection) {
      console.error(
        `[Payout Safety] Ambiguous transport/5xx error after dispatching ${payout.payoutId} (${errMsg}). Keeping status='processing' for Cashfree reconciliation to prevent double transfer.`
      );
      const pendingReconcilePayout = await Payout.findByIdAndUpdate(
        payout._id,
        {
          $set: {
            gatewayStatus: "AMBIGUOUS_PENDING_RECONCILE",
            gatewayStatusCode: httpStatus ? String(httpStatus) : "TRANSPORT_ERROR",
          },
        },
        { new: true }
      );
      emitPayoutUpdated(io, pendingReconcilePayout || payout, { refunded: false });
      return {
        ok: true,
        isDevSandbox: false,
        pendingWebhook: true,
        ambiguousDispatch: true,
        payout: pendingReconcilePayout || payout,
      };
    }

    const refundRes = await refundPayoutAtomically(payout._id, {
      terminalStatus: "failed",
      reason: errMsg,
      gatewayStatus: "FAILED",
      gatewayStatusCode: httpStatus ? String(httpStatus) : null,
      io,
    });

    return {
      ok: false,
      refunded: refundRes.refunded,
      isLiquidityShortfall,
      error: errMsg,
      payout: refundRes.payout,
      remainingBalance: refundRes.remainingBalance,
    };
  }
}

/**
 * Initiates a Host self-withdrawal:
 * - Validates min ₹300, bank/UPI details, single active processing lock, daily auto cap, & pause toggle
 * - Atomically deducts Host.earningsPending with $round to 2 decimals
 * - Immediately executes Cashfree Payouts V2 transfer (or queues for Admin review if cap/paused)
 */
export async function initiateHostWithdrawal({
  host,
  amount,
  paymentMethod = "",
  io = null,
  req = null,
}) {
  const { enabled: minLimitEnabled, minAmount } = getHostPayoutMinConfig();
  const parsedAmt = parseStrictPayoutAmount(amount, minAmount);
  if (!parsedAmt.valid) {
    return {
      statusCode: 400,
      body: {
        success: false,
        payoutMinEnabled: minLimitEnabled,
        payoutMinAmount: minAmount,
        message: minLimitEnabled
          ? `Minimum withdrawal amount is ₹${minAmount}. Enter a whole rupee between ₹${minAmount} and ₹${parsedAmt.maxAmount || getMaxSinglePayoutINR()}.`
          : `Withdrawal amount must be a whole rupee of at least ₹1 (up to ₹${parsedAmt.maxAmount || getMaxSinglePayoutINR()}).`,
      },
    };
  }
  const withdrawAmt = parsedAmt.value;

  if (!host || host.isDeleted || host.status !== "active") {
    return {
      statusCode: 403,
      body: {
        success: false,
        message: "Host account is inactive or unavailable for withdrawals.",
      },
    };
  }

  // Strictly use persisted Host destination fields (never allow req.body destination injection)
  const dest = resolveHostPayoutDestination(host, {
    paymentMethod,
  });
  if (!dest.valid) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: dest.message,
      },
    };
  }

  // Validate payout gateway configuration upfront before deducting balance
  try {
    getCashfreePayoutConfig();
  } catch (cfgErr) {
    console.error("[Host Withdrawal Config Error]:", cfgErr?.message);
    return {
      statusCode: 503,
      body: {
        success: false,
        message: "Payout service is temporarily unavailable.",
      },
    };
  }

  // Enforce max 1 active processing payout per Host
  const activeProcessing = await Payout.findOne({
    recipientType: "host",
    hostId: host._id,
    status: "processing",
  }).lean();

  if (activeProcessing) {
    return {
      statusCode: 409,
      body: {
        success: false,
        message: "A payout transfer is already in progress. Please wait for it to finish.",
        activePayout: activeProcessing,
      },
    };
  }

  // Evaluate Safety Guardrails (Emergency Pause & Daily Auto Limit)
  const ledger = await getMainLedger();
  const dailyAutoLimit = getPayoutDailyAutoLimit();
  const startOfToday = getIstStartOfToday();

  const todayAutoAgg = await Payout.aggregate([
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
  ]);

  const todayWithdrawnINR = round2(Number(todayAutoAgg?.[0]?.totalToday) || 0);
  const autoPaused = Boolean(ledger?.autoPayoutsPaused);
  const exceedsDailyLimit =
    dailyAutoLimit >= 0 && round2(todayWithdrawnINR + withdrawAmt) > dailyAutoLimit;

  const requiresAdminReview = autoPaused || exceedsDailyLimit;
  const reviewReason = autoPaused
    ? ledger.autoPayoutsPausedReason || "Automatic payouts are currently paused by Administrator."
    : exceedsDailyLimit
    ? `Daily automatic payout cap (₹${dailyAutoLimit}) exceeded (today: ₹${todayWithdrawnINR}, requested: ₹${withdrawAmt}).`
    : null;

  // Atomic balance deduction with conditional check & $round to 2 decimals
  const updatedHost = await Host.findOneAndUpdate(
    { _id: host._id, earningsPending: { $gte: withdrawAmt } },
    [
      {
        $set: {
          earningsPending: {
            $max: [
              0,
              {
                $round: [
                  { $subtract: [{ $ifNull: ["$earningsPending", 0] }, withdrawAmt] },
                  2,
                ],
              },
            ],
          },
        },
      },
    ],
    { new: true, updatePipeline: true }
  );

  if (!updatedHost) {
    const freshHost = await Host.findById(host._id).select("earningsPending").lean().catch(() => null);
    const currentAvail =
      freshHost?.earningsPending !== undefined
        ? freshHost.earningsPending
        : host.earningsPending ?? 0;
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Insufficient pending earnings for withdrawal. Available: ₹${Number(currentAvail).toFixed(2)}, requested: ₹${withdrawAmt}.`,
      },
    };
  }

  const suffix = crypto.randomBytes(3).toString("hex");
  const payoutId = `payout_${Date.now()}_${suffix}`;
  const transferId = `rs_tr_${Date.now()}_${suffix}`;
  const estimatedFee = estimateCashfreePayoutFeeINR(withdrawAmt, dest.transferMode);

  let payout;
  try {
    payout = await Payout.create({
      payoutId,
      recipientType: "host",
      hostId: host._id,
      hostName: host.name,
      amount: withdrawAmt,
      payoutFeeINR: estimatedFee,
      reservedFeeINR: 0,
      paymentMethod: dest.paymentMethodLabel,
      transferMode: dest.transferMode,
      accountDetails: dest.maskedAccountDetails,
      destinationHash: dest.destinationHash || "",
      status: requiresAdminReview ? "pending" : "processing",
      requiresAdminReview,
      reviewReason,
      gateway: "Cashfree Payouts",
      transferId,
      initiatedAt: requiresAdminReview ? null : new Date(),
    });
  } catch (createErr) {
    // Refund atomically if partial unique index blocked a concurrent processing payout
    const refundedHost = await Host.findOneAndUpdate(
      { _id: host._id },
      [
        {
          $set: {
            earningsPending: {
              $round: [{ $add: [{ $ifNull: ["$earningsPending", 0] }, withdrawAmt] }, 2],
            },
          },
        },
      ],
      { new: true, updatePipeline: true }
    );
    if (createErr?.code === 11000) {
      return {
        statusCode: 409,
        body: {
          success: false,
          message: "Another payout transfer is already processing for your account.",
          remainingBalance: refundedHost?.earningsPending ?? updatedHost.earningsPending,
        },
      };
    }
    throw createErr;
  }

  if (requiresAdminReview) {
    emitPayoutUpdated(io, payout, {
      refunded: false,
      remainingBalance: updatedHost.earningsPending,
    });

    await AuditLog.create({
      userId: String(host._id),
      userRole: "host",
      action: "HOST_PAYOUT_QUEUED_REVIEW",
      ipAddress: req?.ip || "127.0.0.1",
      userAgent: req?.headers?.["user-agent"] || "RoseSparke Host",
      details: {
        payoutId: payout.payoutId,
        amount: withdrawAmt,
        reviewReason,
        remainingBalance: updatedHost.earningsPending,
      },
    }).catch(() => {});

    return {
      statusCode: 201,
      body: {
        success: true,
        requiresAdminReview: true,
        message: "Withdrawal queued for Admin review due to safety limits.",
        payout,
        remainingBalance: updatedHost.earningsPending,
      },
    };
  }

  const transferResult = await dispatchCashfreeTransfer({
    payout,
    rawDestination: dest.rawDestination,
    beneficiaryIdBase: sanitizeBeneficiaryId(`rs_host_${host._id}`),
    recipientContact: {
      phone: host.phone,
      email: "host-payouts@rosesparke.com",
    },
    cachedBeneficiary: {
      beneficiaryId: host.cashfreeBeneficiaryId,
      beneficiaryHash: host.cashfreeBeneficiaryHash,
    },
    onBeneficiarySaved: async ({ beneficiaryId, beneficiaryHash }) => {
      await Host.updateOne(
        { _id: host._id },
        {
          $set: {
            cashfreeBeneficiaryId: beneficiaryId,
            cashfreeBeneficiaryHash: beneficiaryHash,
          },
        }
      );
    },
    io,
  });

  await AuditLog.create({
    userId: String(host._id),
    userRole: "host",
    action: transferResult.ok
      ? "HOST_INSTANT_PAYOUT_INITIATED"
      : "HOST_INSTANT_PAYOUT_FAILED_REFUNDED",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "RoseSparke Host",
    details: {
      payoutId: payout.payoutId,
      transferId: payout.transferId,
      amount: withdrawAmt,
      payoutFeeINR: transferResult.payout?.payoutFeeINR ?? estimatedFee,
      status: transferResult.payout?.status,
      utr: transferResult.payout?.utr || null,
      refunded: Boolean(transferResult.refunded),
      error: transferResult.error || null,
    },
  }).catch(() => {});

  if (!transferResult.ok) {
    const hostErrorMessage = transferResult.isLiquidityShortfall
      ? `Instant bank transfer is temporarily delayed while our settlement pool refills. ₹${withdrawAmt} has been safely refunded to your balance — please try again shortly.`
      : `Payout transfer failed and ₹${withdrawAmt} was refunded to your balance: ${transferResult.error}`;

    return {
      statusCode: 502,
      body: {
        success: false,
        refunded: Boolean(transferResult.refunded),
        isLiquidityShortfall: Boolean(transferResult.isLiquidityShortfall),
        message: hostErrorMessage,
        payout: transferResult.payout,
        remainingBalance: transferResult.remainingBalance ?? updatedHost.earningsPending,
      },
    };
  }

  const finalBalance =
    transferResult.remainingBalance !== undefined
      ? transferResult.remainingBalance
      : updatedHost.earningsPending;

  return {
    statusCode: 201,
    body: {
      success: true,
      message:
        transferResult.payout?.status === "completed"
          ? `₹${withdrawAmt} transferred instantly!`
          : `₹${withdrawAmt} payout initiated and is being processed.`,
      payout: transferResult.payout,
      remainingBalance: finalBalance,
    },
  };
}

/**
 * Serializes a Host's verified payout account for frontend display.
 * Strictly masks bank account numbers (e.g. "XXXXXX4821") and never leaks plaintext digits.
 */
export function serializeHostVerifiedPayoutAccount(host) {
  const upiId = String(host?.upiId || "").trim();
  const rawBank = decryptBankAccount(String(host?.bankDetails?.accountNumber || "").trim());
  const bankLast4 = String(
    host?.bankDetails?.accountNumberLast4 || (rawBank ? getBankAccountLast4(rawBank) : "")
  )
    .replace(/\D/g, "")
    .slice(-4);
  const maskedBankAccount = bankLast4 ? formatMaskedBankAccountX(bankLast4) : "";
  const ifsc = String(host?.bankDetails?.ifsc || "").trim().toUpperCase();
  const accountHolderName = String(host?.bankDetails?.accountName || host?.name || "").trim();
  const hasBank = Boolean(bankLast4 && ifsc);
  const hasUpi = Boolean(upiId);
  const isLinked = hasUpi || hasBank;

  return {
    isLinked,
    verified: Boolean(host?.payoutVerified || isLinked),
    verifiedAt: host?.payoutVerifiedAt || null,
    accountHolderName,
    upiId,
    bankAccountLast4: bankLast4,
    maskedBankAccount,
    ifsc,
    preferredPayoutMethod: hasUpi ? "upi" : hasBank ? "bank" : "",
  };
}

/**
 * Endpoint 1 service: Creates a Cashfree Verification Suite Reverse Penny Drop (UPI Intent) session
 * so the Host can link their bank & UPI in 1 tap via GPay / PhonePe / Paytm (₹1 auto-refunded).
 */
export async function createHostBankLinkIntent({ host, req = null } = {}) {
  if (!host || host.isDeleted || host.status !== "active") {
    return {
      statusCode: 403,
      body: {
        success: false,
        message: "Host account is inactive or unavailable for bank linking.",
      },
    };
  }

  let cfVerifConfig;
  try {
    cfVerifConfig = getCashfreeVerificationConfig();
  } catch (cfgErr) {
    console.error("[Reverse Penny Drop Config Error]:", cfgErr?.message);
    return {
      statusCode: 503,
      body: {
        success: false,
        message: "Bank verification service is temporarily unavailable.",
      },
    };
  }

  const suffix = crypto.randomBytes(3).toString("hex");
  const verificationId = `rs_rpd_${String(host._id).slice(-8)}_${Date.now()}_${suffix}`.slice(0, 50);

  if (cfVerifConfig.isDevSandbox) {
    if (cfVerifConfig.isProductionMode || process.env.NODE_ENV === "production") {
      throw new Error("Dev sandbox Reverse Penny Drop simulation is strictly forbidden in production.");
    }
    const devRefId = `dev_rpd_${Date.now()}_${suffix}`;
    const upiParams = new URLSearchParams({
      pa: "rosesparke.verify@cashfree",
      pn: "RoseSparke Verification",
      am: "1.00",
      cu: "INR",
      tr: devRefId,
      tn: "RoseSparke Bank Verify (Auto Refunded)",
    }).toString();

    const links = {
      upiLink: `upi://pay?${upiParams}`,
      gpayLink: `gpay://upi/pay?${upiParams}`,
      phonepeLink: `phonepe://pay?${upiParams}`,
      paytmLink: `paytmmp://pay?${upiParams}`,
      bhimLink: `bhim://upi/pay?${upiParams}`,
      qrCode: "",
      validUpto: new Date(Date.now() + 10 * 60 * 1000),
    };

    const session = await BankVerificationSession.create({
      hostId: host._id,
      verificationId,
      refId: devRefId,
      status: "created",
      upiLink: links.upiLink,
      gpayLink: links.gpayLink,
      phonepeLink: links.phonepeLink,
      paytmLink: links.paytmLink,
      bhimLink: links.bhimLink,
      qrCode: links.qrCode,
      validUpto: links.validUpto,
      isDevSandbox: true,
    });

    await AuditLog.create({
      userId: String(host._id),
      userRole: "host",
      action: "HOST_BANK_LINK_INTENT_CREATED",
      ipAddress: req?.ip || "127.0.0.1",
      userAgent: req?.headers?.["user-agent"] || "RoseSparke Host",
      details: {
        refId: session.refId,
        verificationId: session.verificationId,
        isDevSandbox: true,
      },
    }).catch(() => {});

    return {
      statusCode: 201,
      body: {
        success: true,
        refId: session.refId,
        verificationId: session.verificationId,
        upiLink: session.upiLink,
        gpayLink: session.gpayLink,
        phonepeLink: session.phonepeLink,
        paytmLink: session.paytmLink,
        bhimLink: session.bhimLink,
        qrCode: session.qrCode || null,
        expiresAt: session.validUpto.toISOString(),
        isDevSandbox: true,
        message: "UPI verification intent created (Dev Sandbox).",
      },
    };
  }

  const clientBase = String(process.env.CLIENT_URL || "").trim().replace(/\/+$/, "");
  const redirectUrl = clientBase ? `${clientBase}/host/dashboard` : undefined;

  let cfResp;
  try {
    cfResp = await createCashfreeReversePennyDrop(
      {
        verification_id: verificationId,
        name: String(host.name || "RoseSparke Host").slice(0, 100),
        ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
      },
      cfVerifConfig
    );
  } catch (err) {
    console.error("[Cashfree Reverse Penny Drop Create Error]:", err?.message);
    return {
      statusCode: 502,
      body: {
        success: false,
        message: err?.message || "Failed to initialize UPI bank verification with Cashfree.",
      },
    };
  }

  const cfRefId = String(cfResp?.ref_id || cfResp?.reference_id || verificationId).trim();
  const links = buildUpiIntentDeepLinks(cfResp);

  if (!links.upiLink && !links.gpayLink && !links.phonepeLink) {
    return {
      statusCode: 502,
      body: {
        success: false,
        message: "Cashfree did not return a UPI intent link for bank verification.",
      },
    };
  }

  const session = await BankVerificationSession.create({
    hostId: host._id,
    verificationId,
    refId: cfRefId,
    status: "created",
    upiLink: links.upiLink,
    gpayLink: links.gpayLink,
    phonepeLink: links.phonepeLink,
    paytmLink: links.paytmLink,
    bhimLink: links.bhimLink,
    qrCode: links.qrCode,
    validUpto: links.validUpto,
    isDevSandbox: false,
  });

  await AuditLog.create({
    userId: String(host._id),
    userRole: "host",
    action: "HOST_BANK_LINK_INTENT_CREATED",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "RoseSparke Host",
    details: {
      refId: session.refId,
      verificationId: session.verificationId,
      isDevSandbox: false,
    },
  }).catch(() => {});

  return {
    statusCode: 201,
    body: {
      success: true,
      refId: session.refId,
      verificationId: session.verificationId,
      upiLink: session.upiLink,
      gpayLink: session.gpayLink,
      phonepeLink: session.phonepeLink,
      paytmLink: session.paytmLink,
      bhimLink: session.bhimLink,
      qrCode: session.qrCode || null,
      expiresAt: session.validUpto.toISOString(),
      isDevSandbox: false,
      message: "Open GPay / PhonePe to complete ₹1 auto-refunded verification.",
    },
  };
}

/**
 * Atomically persists verified Cashfree Reverse Penny Drop bank & UPI details onto Host,
 * encrypts bankAccountNumber at rest, clears stale Cashfree beneficiary cache, and emits Socket.IO update.
 */
export async function applyVerifiedReversePennyDropToHost({
  session,
  cfData = {},
  io = null,
  req = null,
} = {}) {
  if (!session?._id || !session?.hostId) {
    return { applied: false, message: "Verification session not found." };
  }

  const host = await Host.findById(session.hostId);
  if (!host) {
    return { applied: false, message: "Host account not found." };
  }

  const payload = cfData?.data && typeof cfData.data === "object" ? cfData.data : cfData || {};
  const rawUpi = String(payload.vpa || payload.upi || payload.upi_id || "").trim();
  const rawBankAcc = String(payload.bank_account || payload.account_number || "")
    .replace(/\D/g, "")
    .trim();
  const rawIfsc = String(payload.ifsc || "").trim().toUpperCase();
  const rawHolderName = String(
    payload.name_at_bank || payload.account_holder_name || payload.name || host.name || "Host"
  )
    .trim()
    .slice(0, 120);
  const rawUtr = String(payload.utr || "").trim().slice(0, 64);

  const validUpi = rawUpi && isValidUpiVpa(rawUpi) ? rawUpi : "";
  const validBank = rawBankAcc && isValidBankAccount(rawBankAcc) ? rawBankAcc : "";
  const validIfsc = rawIfsc && isValidIfsc(rawIfsc) ? rawIfsc : "";

  if (!validUpi && !(validBank && validIfsc)) {
    return {
      applied: false,
      message: "Cashfree verification response did not include a valid UPI ID or Bank Account.",
    };
  }

  const last4 = validBank ? validBank.slice(-4) : "";
  const maskedBankAccount = last4 ? formatMaskedBankAccountX(last4) : "";
  const verifiedAt = new Date();

  const claimedSession = await BankVerificationSession.findOneAndUpdate(
    { _id: session._id, status: "created" },
    {
      $set: {
        status: "verified",
        verifiedAt,
        failureReason: null,
        verifiedDetails: {
          accountHolderName: rawHolderName,
          upiId: validUpi,
          bankAccountLast4: last4,
          maskedBankAccount,
          ifsc: validIfsc,
          utr: rawUtr,
        },
      },
    },
    { new: true }
  );

  // If already claimed concurrently (e.g., webhook + polling race), return persisted account idempotently
  if (!claimedSession) {
    const latestHost = await Host.findById(session.hostId);
    return {
      applied: true,
      alreadyVerified: true,
      payoutAccount: serializeHostVerifiedPayoutAccount(latestHost || host),
    };
  }

  host.upiId = validUpi;
  host.bankDetails = {
    accountName: rawHolderName,
    accountNumber: validBank && validIfsc ? validBank : "",
    accountNumberLast4: validBank && validIfsc ? last4 : "",
    ifsc: validBank && validIfsc ? validIfsc : "",
    bankName: String(payload.bank_name || "").trim().slice(0, 120),
  };
  // Default to UPI for instant zero-friction payouts, with verified bank kept for automatic IMPS fallback
  host.preferredPayoutMethod = validUpi ? "upi" : "bank";
  host.payoutVerified = true;
  host.payoutVerifiedAt = verifiedAt;
  host.payoutVerificationRefId = session.refId;
  host.payoutVerificationId = session.verificationId;
  host.cashfreeBeneficiaryId = "";
  host.cashfreeBeneficiaryHash = "";
  await host.save();

  const payoutAccount = serializeHostVerifiedPayoutAccount(host);

  await AuditLog.create({
    userId: String(host._id),
    userRole: "host",
    action: "HOST_BANK_VERIFIED_RPD",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "Cashfree Reverse Penny Drop",
    details: {
      refId: session.refId,
      verificationId: session.verificationId,
      upiId: payoutAccount.upiId,
      maskedBankAccount: payoutAccount.maskedBankAccount,
      ifsc: payoutAccount.ifsc,
      accountHolderName: payoutAccount.accountHolderName,
      isDevSandbox: Boolean(session.isDevSandbox),
    },
  }).catch(() => {});

  io?.to(`user:${host._id}`)?.emit("payout:bank-linked", {
    hostId: String(host._id),
    refId: session.refId,
    verificationId: session.verificationId,
    verified: true,
    payoutAccount,
    timestamp: verifiedAt.toISOString(),
  });

  return {
    applied: true,
    alreadyVerified: false,
    session: claimedSession,
    payoutAccount,
  };
}

/**
 * Endpoint 2 service: Polls Cashfree Reverse Penny Drop verification status for a Host's refId.
 * Automatically persists verified details to Host profile upon SUCCESS.
 */
export async function checkHostBankLinkStatus({ host, refId, io = null, req = null } = {}) {
  const cleanRef = String(refId || "").trim();
  if (!cleanRef) {
    return {
      statusCode: 400,
      body: { success: false, message: "Verification reference ID is required." },
    };
  }

  const session = await BankVerificationSession.findOne({
    hostId: host._id,
    $or: [{ refId: cleanRef }, { verificationId: cleanRef }],
  });

  if (!session) {
    return {
      statusCode: 404,
      body: { success: false, message: "Verification session not found." },
    };
  }

  if (session.status === "verified") {
    const freshHost = await Host.findById(host._id);
    return {
      statusCode: 200,
      body: {
        success: true,
        status: "verified",
        verified: true,
        refId: session.refId,
        verificationId: session.verificationId,
        payoutAccount: serializeHostVerifiedPayoutAccount(freshHost || host),
        message: "Bank account verified and linked!",
      },
    };
  }

  if (session.status === "failed" || session.status === "expired") {
    return {
      statusCode: 200,
      body: {
        success: true,
        status: session.status,
        verified: false,
        refId: session.refId,
        verificationId: session.verificationId,
        failureReason: session.failureReason || `Verification ${session.status}.`,
      },
    };
  }

  // Dev Sandbox path (strictly non-production)
  if (session.isDevSandbox) {
    if (process.env.NODE_ENV === "production") {
      return {
        statusCode: 403,
        body: { success: false, message: "Sandbox verification is disabled in production." },
      };
    }

    const sim = String(req?.query?.simulate || "").trim().toLowerCase();
    if (sim === "success") {
      const phoneTail = String(host.phone || "4821").replace(/\D/g, "").slice(-4) || "4821";
      const safeHandle = String(host.name || "host")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 12) || "host";
      const applied = await applyVerifiedReversePennyDropToHost({
        session,
        cfData: {
          status: "SUCCESS",
          name_at_bank: host.name || "Verified Host",
          vpa: `${safeHandle}${phoneTail}@okaxis`,
          bank_account: `100000${phoneTail.padStart(4, "0")}`,
          ifsc: "UTIB0000100",
          utr: `DEV_RPD_${Date.now().toString().slice(-8)}`,
        },
        io,
        req,
      });

      return {
        statusCode: 200,
        body: {
          success: true,
          status: "verified",
          verified: true,
          isDevSandbox: true,
          refId: session.refId,
          verificationId: session.verificationId,
          payoutAccount: applied.payoutAccount,
          message: "Bank account verified and linked!",
        },
      };
    }

    if (sim === "fail") {
      session.status = "failed";
      session.failureReason = "UPI ₹1 verification was cancelled or failed.";
      await session.save();
      return {
        statusCode: 200,
        body: {
          success: true,
          status: "failed",
          verified: false,
          refId: session.refId,
          verificationId: session.verificationId,
          failureReason: session.failureReason,
        },
      };
    }

    if (session.validUpto && Date.now() > session.validUpto.getTime()) {
      session.status = "expired";
      session.failureReason = "Verification link expired. Please try again.";
      await session.save();
      return {
        statusCode: 200,
        body: {
          success: true,
          status: "expired",
          verified: false,
          refId: session.refId,
          verificationId: session.verificationId,
          failureReason: session.failureReason,
        },
      };
    }

    return {
      statusCode: 200,
      body: {
        success: true,
        status: "pending",
        verified: false,
        isDevSandbox: true,
        refId: session.refId,
        verificationId: session.verificationId,
        message: "Waiting for ₹1 UPI verification...",
      },
    };
  }

  let cfVerifConfig;
  try {
    cfVerifConfig = getCashfreeVerificationConfig();
  } catch (cfgErr) {
    return {
      statusCode: 503,
      body: { success: false, message: cfgErr.message },
    };
  }

  let cfResp;
  try {
    cfResp = await getCashfreeReversePennyDropStatus(
      { refId: session.refId, verificationId: session.verificationId },
      cfVerifConfig
    );
  } catch (pollErr) {
    console.warn(
      `[Cashfree Reverse Penny Drop Status Error] refId=${session.refId} status=${pollErr?.status || "unknown"} code=${pollErr?.code || "none"} message=${pollErr?.message || "unknown"}`
    );
    return {
      statusCode: 502,
      body: {
        success: false,
        gatewayStatusCode: pollErr?.status || null,
        gatewayErrorCode: pollErr?.code || null,
        message: pollErr?.message || "Unable to fetch verification status from Cashfree.",
      },
    };
  }

  const cfPayload = cfResp?.data && typeof cfResp.data === "object" ? cfResp.data : cfResp || {};
  const gwStatus = String(cfPayload.status || cfResp?.status || "").trim().toUpperCase();

  if (gwStatus === "SUCCESS" || gwStatus === "VERIFIED") {
    const applied = await applyVerifiedReversePennyDropToHost({
      session,
      cfData: cfPayload,
      io,
      req,
    });
    if (!applied.applied) {
      return {
        statusCode: 502,
        body: { success: false, message: applied.message || "Failed to save verified account." },
      };
    }
    return {
      statusCode: 200,
      body: {
        success: true,
        status: "verified",
        verified: true,
        refId: session.refId,
        verificationId: session.verificationId,
        payoutAccount: applied.payoutAccount,
        message: "Bank account verified and linked!",
      },
    };
  }

  if (gwStatus === "FAILURE" || gwStatus === "FAILED" || gwStatus === "REJECTED") {
    const reason =
      cfPayload.message ||
      cfPayload.reason ||
      cfResp?.message ||
      "UPI ₹1 verification failed. Please try again.";
    await BankVerificationSession.updateOne(
      { _id: session._id, status: "created" },
      { $set: { status: "failed", failureReason: String(reason).slice(0, 300) } }
    );
    return {
      statusCode: 200,
      body: {
        success: true,
        status: "failed",
        verified: false,
        refId: session.refId,
        verificationId: session.verificationId,
        failureReason: reason,
      },
    };
  }

  if (
    gwStatus === "EXPIRED" ||
    (session.validUpto && Date.now() > session.validUpto.getTime())
  ) {
    const reason = "Verification link expired. Please start a fresh verification.";
    await BankVerificationSession.updateOne(
      { _id: session._id, status: "created" },
      { $set: { status: "expired", failureReason: reason } }
    );
    return {
      statusCode: 200,
      body: {
        success: true,
        status: "expired",
        verified: false,
        refId: session.refId,
        verificationId: session.verificationId,
        failureReason: reason,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      status: "pending",
      verified: false,
      refId: session.refId,
      verificationId: session.verificationId,
      gatewayStatus: gwStatus || "CREATED",
      message: "Waiting for ₹1 UPI verification...",
    },
  };
}

/**
 * Endpoint 2 Webhook: Verifies and processes signed Cashfree Verification Suite Reverse Penny Drop webhooks.
 */
export async function processCashfreeVerificationWebhook({
  rawBody,
  timestamp,
  signature,
  body,
  io = null,
  req = null,
} = {}) {
  let cfVerifConfig;
  try {
    cfVerifConfig = getCashfreeVerificationConfig();
  } catch (cfgErr) {
    return {
      statusCode: 503,
      body: { success: false, message: cfgErr.message },
    };
  }

  const secret = cfVerifConfig.webhookSecret || cfVerifConfig.clientSecret;
  if (!cfVerifConfig.isConfigured || !secret) {
    return {
      statusCode: 503,
      body: {
        success: false,
        message: "Cashfree Verification webhook secret is not configured.",
      },
    };
  }

  const eventType = String(body?.event_type || body?.type || body?.event || "")
    .trim()
    .toUpperCase();
  const data = body?.data && typeof body.data === "object" ? body.data : body || {};
  const refId = String(data.ref_id || data.reference_id || body?.ref_id || "").trim();
  const verificationId = String(
    data.verification_id || body?.verification_id || ""
  ).trim();
  const hasActionableFields = Boolean(
    refId ||
      verificationId ||
      data.bank_account ||
      data.account_number ||
      data.vpa ||
      data.upi ||
      data.upi_id ||
      data.ifsc
  );

  // Cashfree Dashboard "Test & Add URL" sends a non-mutating connectivity probe
  // (e.g., unsigned LOW_BALANCE_ALERT, empty body, {}, { type: "WEBHOOK", data: { test_object: ... } },
  // or TEST event) without live HMAC signature headers. Acknowledge safely with zero DB mutations,
  // alerts, or emails, while strictly requiring valid HMAC-SHA256 + fresh timestamp for every real event.
  const isUnsignedLowBalanceProbe =
    !timestamp &&
    !signature &&
    (eventType === "LOW_BALANCE_ALERT" || eventType.includes("LOW_BALANCE"));
  const isDashboardTestProbe =
    !hasActionableFields &&
    !eventType.startsWith("RPD_") &&
    (isUnsignedLowBalanceProbe ||
      !rawBody ||
      rawBody.trim() === "{}" ||
      eventType === "WEBHOOK" ||
      eventType.includes("TEST") ||
      body?.test === true ||
      Boolean(data?.test_object) ||
      Object.keys(data || {}).length === 0);

  if (isDashboardTestProbe) {
    const topKeys = body && typeof body === "object" ? Object.keys(body).slice(0, 20) : [];
    const dataKeys =
      body?.data && typeof body.data === "object" ? Object.keys(body.data).slice(0, 20) : [];
    console.info(
      `[Cashfree Verification Webhook] Acknowledged non-mutating test probe (event=${eventType || "none"}, keys=[${topKeys.join(",")}], dataKeys=[${dataKeys.join(",")}])`
    );
    return {
      statusCode: 200,
      body: {
        success: true,
        test: true,
        message: "Cashfree verification webhook test ping acknowledged.",
      },
    };
  }

  if (typeof rawBody !== "string" || !rawBody) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: "Missing raw webhook body for signature verification.",
      },
    };
  }

  if (!isWebhookTimestampFresh(timestamp)) {
    console.warn(
      `[Cashfree Verification Webhook] Rejected 401: missing/stale x-webhook-timestamp (event=${eventType || "unknown"}, hasTimestamp=${Boolean(timestamp)}, hasSignature=${Boolean(signature)})`
    );
    return {
      statusCode: 401,
      body: {
        success: false,
        message: "Verification webhook timestamp is missing or outside allowed freshness window.",
      },
    };
  }

  if (!verifyCashfreePayoutWebhookSignature(rawBody, timestamp, signature, secret)) {
    console.warn(
      `[Cashfree Verification Webhook] Rejected 401: HMAC signature mismatch (event=${eventType || "unknown"}, hasSignature=${Boolean(signature)})`
    );
    return {
      statusCode: 401,
      body: { success: false, message: "Invalid verification webhook signature." },
    };
  }

  if (!refId && !verificationId) {
    return {
      statusCode: 400,
      body: { success: false, message: "Verification webhook missing ref_id and verification_id." },
    };
  }

  const orLookup = [];
  if (refId) orLookup.push({ refId });
  if (verificationId) orLookup.push({ verificationId });

  const session = await BankVerificationSession.findOne({ $or: orLookup });
  if (!session) {
    return {
      statusCode: 404,
      body: { success: false, message: "Bank verification session not found." },
    };
  }

  const gwStatus = String(data.status || body?.status || "").trim().toUpperCase();
  const isSuccess =
    eventType === "RPD_BANK_ACCOUNT_VERIFICATION_SUCCESS" ||
    eventType.includes("VERIFICATION_SUCCESS") ||
    gwStatus === "SUCCESS" ||
    gwStatus === "VERIFIED";
  const isFailure =
    eventType === "RPD_BANK_ACCOUNT_VERIFICATION_FAILURE" ||
    eventType.includes("FAILURE") ||
    gwStatus === "FAILURE" ||
    gwStatus === "FAILED" ||
    gwStatus === "REJECTED";
  const isExpired =
    eventType === "RPD_BANK_ACCOUNT_VERIFICATION_EXPIRED" ||
    eventType.includes("EXPIRED") ||
    gwStatus === "EXPIRED";

  if (isSuccess) {
    const applied = await applyVerifiedReversePennyDropToHost({
      session,
      cfData: data,
      io,
      req,
    });
    if (!applied.applied) {
      return {
        statusCode: 422,
        body: { success: false, message: applied.message || "Invalid verified account payload." },
      };
    }
    return {
      statusCode: 200,
      body: {
        success: true,
        status: "verified",
        alreadyProcessed: Boolean(applied.alreadyVerified),
        refId: session.refId,
        verificationId: session.verificationId,
        payoutAccount: applied.payoutAccount,
      },
    };
  }

  if (isFailure || isExpired) {
    const nextStatus = isExpired ? "expired" : "failed";
    const reason =
      data.message ||
      data.reason ||
      body?.message ||
      (isExpired ? "Verification link expired." : "UPI verification failed.");
    await BankVerificationSession.updateOne(
      { _id: session._id, status: "created" },
      { $set: { status: nextStatus, failureReason: String(reason).slice(0, 300) } }
    );
    io?.to(`user:${session.hostId}`)?.emit("payout:bank-link-failed", {
      hostId: String(session.hostId),
      refId: session.refId,
      verificationId: session.verificationId,
      status: nextStatus,
      reason,
    });
    return {
      statusCode: 200,
      body: {
        success: true,
        status: nextStatus,
        refId: session.refId,
        verificationId: session.verificationId,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      ignored: true,
      eventType,
      status: session.status,
    },
  };
}

/**
 * Endpoint 3 service: 1-Click Instant Full-Balance Withdrawal.
 * Withdraws the host's entire available whole-rupee balance via UPI (default) using Cashfree Payouts V2,
 * respecting PAYOUT_MIN_AMOUNT & PAYOUT_DAILY_AUTO_LIMIT_INR.
 * Automatically falls back to IMPS on the verified bank account ONLY if UPI deterministically fails.
 */
export async function initiateHostWithdrawAll({ host, io = null, req = null } = {}) {
  if (!host?._id) {
    return {
      statusCode: 404,
      body: { success: false, message: "Host account not found." },
    };
  }

  const freshHost = await Host.findById(host._id);
  if (!freshHost || freshHost.isDeleted || freshHost.status !== "active") {
    return {
      statusCode: 403,
      body: {
        success: false,
        message: "Host account is inactive or unavailable for withdrawals.",
      },
    };
  }

  const { enabled: minLimitEnabled, minAmount } = getHostPayoutMinConfig();
  const maxSingle = getMaxSinglePayoutINR();
  const availableBalance = round2(Math.max(0, Number(freshHost.earningsPending) || 0));
  const fullWithdrawableAmt = Math.min(Math.floor(availableBalance), maxSingle);

  if (fullWithdrawableAmt < minAmount) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: minLimitEnabled
          ? `Minimum withdrawal amount is ₹${minAmount}. Your available balance is ₹${availableBalance.toFixed(2)}.`
          : `You need at least ₹1 in available balance to withdraw. Your available balance is ₹${availableBalance.toFixed(2)}.`,
        payoutMinEnabled: minLimitEnabled,
        payoutMinAmount: minAmount,
        availableBalance,
      },
    };
  }

  const cleanUpi = String(freshHost.upiId || "").trim();
  const hasValidUpi = Boolean(cleanUpi && isValidUpiVpa(cleanUpi));
  const decryptedBank = decryptBankAccount(
    String(freshHost.bankDetails?.accountNumber || "").trim()
  ).trim();
  const cleanIfsc = String(freshHost.bankDetails?.ifsc || "").trim().toUpperCase();
  const hasValidBank = Boolean(isValidBankAccount(decryptedBank) && isValidIfsc(cleanIfsc));

  if (!hasValidUpi && !hasValidBank) {
    return {
      statusCode: 400,
      body: {
        success: false,
        code: "BANK_NOT_LINKED",
        message: "Please link your bank via GPay / PhonePe before withdrawing.",
      },
    };
  }

  // Use configured default transfer mode (UPI by default, or IMPS if CASHFREE_PAYOUT_DEFAULT_MODE=imps)
  const preferredDefaultMode = getCashfreePayoutDefaultMode();
  const primaryMethod =
    preferredDefaultMode === "imps"
      ? hasValidBank
        ? "bank"
        : "upi"
      : hasValidUpi
      ? "upi"
      : "bank";
  const primaryRes = await initiateHostWithdrawal({
    host: freshHost,
    amount: fullWithdrawableAmt,
    paymentMethod: primaryMethod,
    io,
    req,
  });

  // Automatic IMPS fallback ONLY if UPI deterministically failed (not liquidity shortfall) and was safely refunded
  const shouldFallbackToImps =
    primaryMethod === "upi" &&
    hasValidBank &&
    primaryRes.statusCode === 502 &&
    primaryRes.body?.refunded === true &&
    primaryRes.body?.isLiquidityShortfall !== true;

  if (!shouldFallbackToImps) {
    return {
      statusCode: primaryRes.statusCode,
      body: {
        ...primaryRes.body,
        transferMode: primaryRes.body?.payout?.transferMode || (primaryMethod === "upi" ? "upi" : "imps"),
        fallbackUsed: false,
      },
    };
  }

  const primaryFailureReason =
    primaryRes.body?.payout?.failureReason ||
    primaryRes.body?.message ||
    "UPI transfer failed";

  const hostAfterRefund = (await Host.findById(freshHost._id)) || freshHost;
  const fallbackRes = await initiateHostWithdrawal({
    host: hostAfterRefund,
    amount: fullWithdrawableAmt,
    paymentMethod: "bank",
    io,
    req,
  });

  await AuditLog.create({
    userId: String(freshHost._id),
    userRole: "host",
    action: fallbackRes.body?.success
      ? "HOST_PAYOUT_IMPS_FALLBACK_SUCCESS"
      : "HOST_PAYOUT_IMPS_FALLBACK_FAILED",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "RoseSparke Host",
    details: {
      amount: fullWithdrawableAmt,
      primaryPayoutId: primaryRes.body?.payout?.payoutId || null,
      primaryFailureReason,
      fallbackPayoutId: fallbackRes.body?.payout?.payoutId || null,
      fallbackStatus: fallbackRes.body?.payout?.status || null,
      fallbackUtr: fallbackRes.body?.payout?.utr || null,
    },
  }).catch(() => {});

  if (fallbackRes.body?.success) {
    return {
      statusCode: fallbackRes.statusCode,
      body: {
        ...fallbackRes.body,
        transferMode: "imps",
        fallbackUsed: true,
        fallbackMode: "imps",
        primaryFailureReason,
        message:
          fallbackRes.body?.payout?.status === "completed"
            ? `₹${fullWithdrawableAmt} transferred instantly via IMPS backup!`
            : `UPI was unavailable — ₹${fullWithdrawableAmt} transfer initiated via IMPS backup.`,
      },
    };
  }

  return {
    statusCode: fallbackRes.statusCode,
    body: {
      ...fallbackRes.body,
      transferMode: "imps",
      fallbackUsed: true,
      fallbackMode: "imps",
      primaryFailureReason,
    },
  };
}

/**
 * Initiates an Admin instant bank/UPI withdrawal from PlatformLedger withdrawable balance.
 */
export async function initiateAdminWithdrawal({
  amount,
  adminIdentity = "admin",
  idempotencyKey = null,
  io = null,
  req = null,
}) {
  const rawIdempotencyKey =
    typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
  const cleanIdempotencyKey =
    rawIdempotencyKey.length >= 8 && rawIdempotencyKey.length <= 128
      ? rawIdempotencyKey
      : "";

  if (cleanIdempotencyKey) {
    const existingIdempotent = await Payout.findOne({
      recipientType: "admin",
      idempotencyKey: cleanIdempotencyKey,
    }).lean();
    if (existingIdempotent) {
      const currentLedger = await getMainLedger();
      const replayStatus = String(existingIdempotent.status || "").toLowerCase();
      const isFailure = ["failed", "rejected", "reversed"].includes(replayStatus);
      return {
        statusCode: isFailure ? 502 : 200,
        body: {
          success: !isFailure,
          idempotentReplay: true,
          message:
            replayStatus === "completed"
              ? `₹${existingIdempotent.amount} already transferred.`
              : replayStatus === "processing"
              ? `₹${existingIdempotent.amount} Admin transfer is already processing.`
              : existingIdempotent.failureReason ||
                `Previous withdrawal request (${existingIdempotent.payoutId}) failed.`,
          payout: existingIdempotent,
          adminWithdrawableINR: computeAdminWithdrawableINR(currentLedger),
        },
      };
    }
  }

  const minAmount = 1;
  const parsedAmt = parseStrictPayoutAmount(amount, minAmount);
  if (!parsedAmt.valid) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Withdrawal amount must be a whole rupee between ₹${minAmount} and ₹${parsedAmt.maxAmount || getMaxSinglePayoutINR()}.`,
      },
    };
  }
  const withdrawAmt = parsedAmt.value;

  try {
    getCashfreePayoutConfig();
  } catch (cfgErr) {
    console.error("[Admin Withdrawal Config Error]:", cfgErr?.message);
    return {
      statusCode: 503,
      body: {
        success: false,
        message: "Payout service is temporarily unavailable.",
      },
    };
  }

  const ledger = await getMainLedger();
  const dest = resolveAdminPayoutDestination(ledger);
  if (!dest.valid) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: dest.message,
      },
    };
  }

  const activeProcessing = await Payout.findOne({
    recipientType: "admin",
    status: "processing",
  }).lean();

  if (activeProcessing) {
    return {
      statusCode: 409,
      body: {
        success: false,
        message: "An Admin withdrawal is already in progress. Please wait for it to finish.",
        activePayout: activeProcessing,
      },
    };
  }

  const estimatedFee = estimateCashfreePayoutFeeINR(withdrawAmt, dest.transferMode);
  const reservedLedger = await reserveAdminWithdrawalINR(withdrawAmt, estimatedFee);
  if (!reservedLedger) {
    const currentWithdrawable = computeAdminWithdrawableINR(ledger);
    const maxSafeAfterFee = computeMaxAdminWithdrawableAfterFee(
      currentWithdrawable,
      dest.transferMode
    );
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Insufficient Admin withdrawable balance (including ₹${estimatedFee.toFixed(2)} Cashfree ${dest.transferMode.toUpperCase()} transfer fee). Available: ₹${currentWithdrawable.toFixed(2)} (max withdrawable: ₹${maxSafeAfterFee}), requested: ₹${withdrawAmt}.`,
        adminWithdrawableINR: currentWithdrawable,
        maxSafeAdminWithdrawINR: maxSafeAfterFee,
        estimatedFeeINR: estimatedFee,
      },
    };
  }

  const suffix = crypto.randomBytes(3).toString("hex");
  const payoutId = `payout_adm_${Date.now()}_${suffix}`;
  const transferId = `rs_adm_tr_${Date.now()}_${suffix}`;

  let payout;
  try {
    payout = await Payout.create({
      payoutId,
      ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
      recipientType: "admin",
      hostId: null,
      adminId: String(adminIdentity),
      hostName: dest.rawAccount.accountName || "RoseSparke Admin",
      amount: withdrawAmt,
      payoutFeeINR: estimatedFee,
      reservedFeeINR: estimatedFee,
      paymentMethod: dest.paymentMethodLabel,
      transferMode: dest.transferMode,
      accountDetails: dest.maskedAccountDetails,
      status: "processing",
      requiresAdminReview: false,
      gateway: "Cashfree Payouts",
      transferId,
      initiatedAt: new Date(),
    });
  } catch (createErr) {
    const refundedLedger = await refundAdminWithdrawalINR(withdrawAmt, estimatedFee);
    if (createErr?.code === 11000) {
      if (cleanIdempotencyKey) {
        const existingIdempotent = await Payout.findOne({
          recipientType: "admin",
          idempotencyKey: cleanIdempotencyKey,
        }).lean();
        if (existingIdempotent) {
          const replayStatus = String(existingIdempotent.status || "").toLowerCase();
          const isFailure = ["failed", "rejected", "reversed"].includes(replayStatus);
          return {
            statusCode: isFailure ? 502 : 200,
            body: {
              success: !isFailure,
              idempotentReplay: true,
              message:
                replayStatus === "completed"
                  ? `₹${existingIdempotent.amount} already transferred.`
                  : replayStatus === "processing"
                  ? `₹${existingIdempotent.amount} Admin transfer is already processing.`
                  : existingIdempotent.failureReason ||
                    `Previous withdrawal request (${existingIdempotent.payoutId}) failed.`,
              payout: existingIdempotent,
              adminWithdrawableINR: computeAdminWithdrawableINR(refundedLedger),
            },
          };
        }
      }
      return {
        statusCode: 409,
        body: {
          success: false,
          message: "Another Admin withdrawal is already processing.",
          adminWithdrawableINR: computeAdminWithdrawableINR(refundedLedger),
        },
      };
    }
    throw createErr;
  }

  const transferResult = await dispatchCashfreeTransfer({
    payout,
    rawDestination: dest.rawDestination,
    beneficiaryIdBase: "rs_admin_main",
    recipientContact: {
      phone: normalizeIndianMobileNumber(process.env.ADMIN_PAYOUT_PHONE) || "",
      email: String(process.env.ADMIN_PAYOUT_EMAIL || "admin-payouts@rosesparke.com").trim(),
    },
    cachedBeneficiary: {
      beneficiaryId: dest.rawAccount.cashfreeBeneficiaryId,
      beneficiaryHash: dest.rawAccount.cashfreeBeneficiaryHash,
    },
    onBeneficiarySaved: async ({ beneficiaryId, beneficiaryHash }) => {
      await PlatformLedger.updateOne(
        { key: "main" },
        {
          $set: {
            "adminPayoutAccount.cashfreeBeneficiaryId": beneficiaryId,
            "adminPayoutAccount.cashfreeBeneficiaryHash": beneficiaryHash,
          },
        }
      );
    },
    io,
  });

  const latestLedger = await getMainLedger();
  const latestWithdrawable = computeAdminWithdrawableINR(latestLedger);

  await AuditLog.create({
    userId: String(adminIdentity),
    userRole: "admin",
    action: transferResult.ok
      ? "ADMIN_INSTANT_WITHDRAW_INITIATED"
      : "ADMIN_INSTANT_WITHDRAW_FAILED_REFUNDED",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "Admin Portal",
    details: {
      payoutId: payout.payoutId,
      transferId: payout.transferId,
      amount: withdrawAmt,
      status: transferResult.payout?.status,
      utr: transferResult.payout?.utr || null,
      refunded: Boolean(transferResult.refunded),
      error: transferResult.error || null,
    },
  }).catch(() => {});

  const transferLabel = dest.transferMode === "upi" ? "Admin UPI transfer" : "Admin bank transfer";
  const destLabel = dest.transferMode === "upi" ? "Admin UPI ID" : "Admin bank account";

  if (!transferResult.ok) {
    return {
      statusCode: 502,
      body: {
        success: false,
        refunded: Boolean(transferResult.refunded),
        message: `${transferLabel} failed and ₹${withdrawAmt} was restored: ${transferResult.error}`,
        payout: transferResult.payout,
        adminWithdrawableINR: latestWithdrawable,
      },
    };
  }

  if (transferResult.ok && transferResult.payout?.status === "processing") {
    emitPayoutUpdated(io, transferResult.payout, {
      refunded: false,
      adminWithdrawableINR: latestWithdrawable,
    });
  }

  return {
    statusCode: 201,
    body: {
      success: true,
      message:
        transferResult.payout?.status === "completed"
          ? `₹${withdrawAmt} transferred to ${destLabel}!`
          : `₹${withdrawAmt} ${transferLabel} initiated.`,
      payout: transferResult.payout,
      adminWithdrawableINR: latestWithdrawable,
    },
  };
}

/**
 * Triggers a Cashfree Payouts V2 transfer for a pending Host payout queued for Admin review.
 */
export async function triggerPendingHostPayout({
  payoutId,
  adminIdentity = "admin",
  adminNotes = undefined,
  io = null,
  req = null,
}) {
  try {
    getCashfreePayoutConfig();
  } catch (cfgErr) {
    return {
      statusCode: 503,
      body: { success: false, message: cfgErr.message },
    };
  }

  const lookupFilter = mongoose.isValidObjectId(payoutId)
    ? { $or: [{ payoutId }, { _id: payoutId }] }
    : { payoutId };

  const existing = await Payout.findOne(lookupFilter);
  if (!existing) {
    return {
      statusCode: 404,
      body: { success: false, message: "Payout record not found." },
    };
  }

  if (existing.recipientType !== "host") {
    return {
      statusCode: 400,
      body: { success: false, message: "Only pending Host payouts can be triggered here." },
    };
  }

  if (existing.status !== "pending") {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Payout cannot be triggered from status '${existing.status}'.`,
      },
    };
  }

  const host = await Host.findById(existing.hostId);
  if (!host) {
    return {
      statusCode: 404,
      body: { success: false, message: "Host account not found for this payout." },
    };
  }
  if (host.isDeleted || host.status !== "active") {
    return {
      statusCode: 403,
      body: {
        success: false,
        message: "Cannot trigger payout for a suspended or deleted host account. Reject & refund instead.",
      },
    };
  }

  const dest = resolveHostPayoutDestination(host, {
    paymentMethod: existing.paymentMethod,
  });
  if (!dest.valid) {
    return {
      statusCode: 400,
      body: { success: false, message: dest.message },
    };
  }

  // Keep Payout record's displayed destination/mode/fee synchronized with the host's live verified account
  const refreshedFee = estimateCashfreePayoutFeeINR(existing.amount, dest.transferMode);

  let lockedPayout;
  try {
    lockedPayout = await Payout.findOneAndUpdate(
      { _id: existing._id, status: "pending" },
      {
        $set: {
          status: "processing",
          requiresAdminReview: false,
          initiatedAt: new Date(),
          paymentMethod: dest.paymentMethodLabel,
          transferMode: dest.transferMode,
          payoutFeeINR: refreshedFee,
          accountDetails: dest.maskedAccountDetails,
          destinationHash: dest.destinationHash || "",
          ...(adminNotes !== undefined ? { adminNotes } : {}),
          ...(existing.transferId
            ? {}
            : { transferId: `rs_tr_${Date.now()}_${crypto.randomBytes(3).toString("hex")}` }),
        },
      },
      { new: true }
    );
  } catch (lockErr) {
    if (lockErr?.code === 11000) {
      return {
        statusCode: 409,
        body: {
          success: false,
          message: "Another payout is already processing for this Host.",
        },
      };
    }
    throw lockErr;
  }

  if (!lockedPayout) {
    return {
      statusCode: 409,
      body: {
        success: false,
        message: "Payout was already triggered or modified by another request.",
      },
    };
  }

  const transferResult = await dispatchCashfreeTransfer({
    payout: lockedPayout,
    rawDestination: dest.rawDestination,
    beneficiaryIdBase: sanitizeBeneficiaryId(`rs_host_${host._id}`),
    recipientContact: {
      phone: host.phone,
      email: "host-payouts@rosesparke.com",
    },
    cachedBeneficiary: {
      beneficiaryId: host.cashfreeBeneficiaryId,
      beneficiaryHash: host.cashfreeBeneficiaryHash,
    },
    onBeneficiarySaved: async ({ beneficiaryId, beneficiaryHash }) => {
      await Host.updateOne(
        { _id: host._id },
        {
          $set: {
            cashfreeBeneficiaryId: beneficiaryId,
            cashfreeBeneficiaryHash: beneficiaryHash,
          },
        }
      );
    },
    io,
  });

  await AuditLog.create({
    userId: String(adminIdentity),
    userRole: "admin",
    action: transferResult.ok
      ? "ADMIN_TRIGGERED_HOST_PAYOUT"
      : "ADMIN_TRIGGERED_HOST_PAYOUT_FAILED",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "Admin Portal",
    details: {
      payoutId: lockedPayout.payoutId,
      hostId: String(host._id),
      amount: lockedPayout.amount,
      status: transferResult.payout?.status,
      utr: transferResult.payout?.utr || null,
      refunded: Boolean(transferResult.refunded),
    },
  }).catch(() => {});

  if (!transferResult.ok) {
    return {
      statusCode: 502,
      body: {
        success: false,
        refunded: Boolean(transferResult.refunded),
        message: `Transfer failed and ₹${lockedPayout.amount} was refunded to Host: ${transferResult.error}`,
        payout: transferResult.payout,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      message:
        transferResult.payout?.status === "completed"
          ? `Payout ₹${lockedPayout.amount} completed and transferred.`
          : `Payout ₹${lockedPayout.amount} initiated.`,
      payout: transferResult.payout,
    },
  };
}

/**
 * Retries a previously failed Host or Admin payout by creating a fresh Cashfree transfer_id
 * and atomically re-debiting the refunded balance (since failed payouts already restored funds).
 */
export async function retryFailedPayout({
  payoutId,
  adminIdentity = "admin",
  adminNotes = undefined,
  io = null,
  req = null,
}) {
  try {
    getCashfreePayoutConfig();
  } catch (cfgErr) {
    return {
      statusCode: 503,
      body: { success: false, message: cfgErr.message },
    };
  }

  const lookupFilter = mongoose.isValidObjectId(payoutId)
    ? { $or: [{ payoutId }, { _id: payoutId }] }
    : { payoutId };

  const existing = await Payout.findOne(lookupFilter);
  if (!existing) {
    return {
      statusCode: 404,
      body: { success: false, message: "Payout record not found." },
    };
  }

  if (existing.status !== "failed") {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Only 'failed' payouts can be retried (current status: '${existing.status}').`,
      },
    };
  }

  // Admin failed payout retry delegates to initiateAdminWithdrawal (atomic balance + fee reserve)
  if (existing.recipientType === "admin") {
    const adminRes = await initiateAdminWithdrawal({
      amount: existing.amount,
      adminIdentity,
      io,
      req,
    });
    if (adminRes.body?.payout?.payoutId) {
      await Payout.updateOne(
        { _id: existing._id },
        {
          $set: {
            adminNotes: `${existing.adminNotes ? `${existing.adminNotes} | ` : ""}Retried as ${adminRes.body.payout.payoutId} by ${adminIdentity}`,
          },
        }
      ).catch(() => {});
    }
    return adminRes;
  }

  const host = await Host.findById(existing.hostId);
  if (!host) {
    return {
      statusCode: 404,
      body: { success: false, message: "Host account not found for this payout." },
    };
  }
  if (host.isDeleted || host.status !== "active") {
    return {
      statusCode: 403,
      body: {
        success: false,
        message: "Cannot retry payout for a suspended or deleted host account.",
      },
    };
  }

  const dest = resolveHostPayoutDestination(host, {
    paymentMethod: existing.paymentMethod,
  });
  if (!dest.valid) {
    return {
      statusCode: 400,
      body: { success: false, message: dest.message },
    };
  }

  const activeProcessing = await Payout.findOne({
    recipientType: "host",
    hostId: host._id,
    status: "processing",
  }).lean();
  if (activeProcessing) {
    return {
      statusCode: 409,
      body: {
        success: false,
        message: "Another payout is already processing for this Host.",
      },
    };
  }

  const retryAmt = round2(Number(existing.amount) || 0);
  if (retryAmt < 1) {
    return {
      statusCode: 400,
      body: { success: false, message: "Invalid failed payout amount to retry." },
    };
  }

  // Re-debit Host.earningsPending atomically because the failed attempt already refunded the host wallet
  const updatedHost = await Host.findOneAndUpdate(
    { _id: host._id, earningsPending: { $gte: retryAmt } },
    [
      {
        $set: {
          earningsPending: {
            $max: [
              0,
              {
                $round: [
                  { $subtract: [{ $ifNull: ["$earningsPending", 0] }, retryAmt] },
                  2,
                ],
              },
            ],
          },
        },
      },
    ],
    { new: true, updatePipeline: true }
  );

  if (!updatedHost) {
    const freshHost = await Host.findById(host._id).select("earningsPending").lean().catch(() => null);
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Host wallet balance (₹${Number(freshHost?.earningsPending ?? 0).toFixed(2)}) is less than ₹${retryAmt}. Host may have already re-withdrawn the refunded funds.`,
      },
    };
  }

  const suffix = crypto.randomBytes(3).toString("hex");
  const newPayoutId = `payout_${Date.now()}_${suffix}`;
  const newTransferId = `rs_tr_${Date.now()}_${suffix}`;
  const estimatedFee = estimateCashfreePayoutFeeINR(retryAmt, dest.transferMode);
  const noteText =
    String(adminNotes || "").trim() || `Admin retry of failed payout ${existing.payoutId}`;

  let newPayout;
  try {
    newPayout = await Payout.create({
      payoutId: newPayoutId,
      transferId: newTransferId,
      recipientType: "host",
      hostId: host._id,
      hostName: host.name,
      amount: retryAmt,
      payoutFeeINR: estimatedFee,
      paymentMethod: dest.paymentMethodLabel,
      transferMode: dest.transferMode,
      accountDetails: dest.maskedAccountDetails,
      destinationHash: dest.destinationHash || "",
      status: "processing",
      requiresAdminReview: false,
      initiatedAt: new Date(),
      adminNotes: noteText.slice(0, 400),
    });
  } catch (createErr) {
    // Roll back balance if payout record creation failed
    await Host.findByIdAndUpdate(
      host._id,
      [
        {
          $set: {
            earningsPending: {
              $round: [{ $add: [{ $ifNull: ["$earningsPending", 0] }, retryAmt] }, 2],
            },
          },
        },
      ],
      { updatePipeline: true }
    ).catch(() => {});
    throw createErr;
  }

  const transferResult = await dispatchCashfreeTransfer({
    payout: newPayout,
    rawDestination: dest.rawDestination,
    beneficiaryIdBase: sanitizeBeneficiaryId(`rs_host_${host._id}`),
    recipientContact: {
      phone: host.phone,
      email: "host-payouts@rosesparke.com",
    },
    cachedBeneficiary: {
      beneficiaryId: host.cashfreeBeneficiaryId,
      beneficiaryHash: host.cashfreeBeneficiaryHash,
    },
    onBeneficiarySaved: async ({ beneficiaryId, beneficiaryHash }) => {
      await Host.updateOne(
        { _id: host._id },
        {
          $set: {
            cashfreeBeneficiaryId: beneficiaryId,
            cashfreeBeneficiaryHash: beneficiaryHash,
          },
        }
      );
    },
    io,
  });

  await Payout.updateOne(
    { _id: existing._id },
    {
      $set: {
        adminNotes: `${existing.adminNotes ? `${existing.adminNotes} | ` : ""}Retried as ${newPayoutId} (${transferResult.payout?.status || "failed"})`,
      },
    }
  ).catch(() => {});

  await AuditLog.create({
    userId: String(adminIdentity),
    userRole: "admin",
    action: transferResult.ok
      ? "ADMIN_RETRIED_HOST_PAYOUT"
      : "ADMIN_RETRIED_HOST_PAYOUT_FAILED",
    ipAddress: req?.ip || "127.0.0.1",
    userAgent: req?.headers?.["user-agent"] || "Admin Portal",
    details: {
      originalPayoutId: existing.payoutId,
      retryPayoutId: newPayoutId,
      hostId: String(host._id),
      amount: retryAmt,
      status: transferResult.payout?.status,
      utr: transferResult.payout?.utr || null,
      refunded: Boolean(transferResult.refunded),
    },
  }).catch(() => {});

  if (!transferResult.ok) {
    return {
      statusCode: 502,
      body: {
        success: false,
        refunded: Boolean(transferResult.refunded),
        message: `Retry transfer failed and ₹${retryAmt} was restored to Host: ${transferResult.error}`,
        payout: transferResult.payout,
      },
    };
  }

  return {
    statusCode: 201,
    body: {
      success: true,
      message:
        transferResult.payout?.status === "completed"
          ? `Retry payout ₹${retryAmt} completed and transferred (${newPayoutId}).`
          : `Retry payout ₹${retryAmt} initiated (${newPayoutId}).`,
      payout: transferResult.payout,
    },
  };
}

/**
 * Verifies and processes signed Cashfree Payouts V2 webhooks.
 */
export async function processCashfreePayoutWebhook({
  rawBody,
  timestamp,
  signature,
  body,
  io = null,
}) {
  let cfConfig;
  try {
    cfConfig = getCashfreePayoutConfig();
  } catch (cfgErr) {
    return {
      statusCode: 503,
      body: { success: false, message: cfgErr.message },
    };
  }

  if (!cfConfig.isConfigured || !cfConfig.clientSecret) {
    return {
      statusCode: 503,
      body: {
        success: false,
        message: "Cashfree Payouts webhook secret is not configured.",
      },
    };
  }

  const eventType = String(body?.type || body?.event || "")
    .trim()
    .toUpperCase();
  const transferData = body?.data?.transfer || body?.data || {};
  const probeTransferId = String(
    transferData.transfer_id || body?.transfer_id || ""
  ).trim();
  const probeCfTransferId = transferData.cf_transfer_id
    ? String(transferData.cf_transfer_id)
    : null;
  const isUnsignedPayoutLowBalanceProbe =
    !timestamp &&
    !signature &&
    (eventType === "LOW_BALANCE_ALERT" || eventType.includes("LOW_BALANCE"));
  const isPayoutTestProbe =
    !probeTransferId &&
    !probeCfTransferId &&
    !eventType.startsWith("TRANSFER_") &&
    (isUnsignedPayoutLowBalanceProbe ||
      (!eventType.includes("LOW_BALANCE") &&
        (!rawBody ||
          rawBody.trim() === "{}" ||
          eventType === "WEBHOOK" ||
          eventType.includes("TEST") ||
          body?.test === true ||
          Boolean(body?.data?.test_object) ||
          Object.keys(transferData || {}).length === 0)));

  if (isPayoutTestProbe) {
    const topKeys = body && typeof body === "object" ? Object.keys(body).slice(0, 20) : [];
    const dataKeys =
      body?.data && typeof body.data === "object" ? Object.keys(body.data).slice(0, 20) : [];
    console.info(
      `[Cashfree Payout Webhook] Acknowledged non-mutating test probe (event=${eventType || "none"}, keys=[${topKeys.join(",")}], dataKeys=[${dataKeys.join(",")}])`
    );
    return {
      statusCode: 200,
      body: {
        success: true,
        test: true,
        message: "Cashfree payout webhook test ping acknowledged.",
      },
    };
  }

  if (typeof rawBody !== "string" || !rawBody) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: "Missing raw webhook body for signature verification.",
      },
    };
  }

  if (!isWebhookTimestampFresh(timestamp)) {
    return {
      statusCode: 401,
      body: {
        success: false,
        message: "Payout webhook timestamp is missing or outside allowed freshness window.",
      },
    };
  }

  if (
    !verifyCashfreePayoutWebhookSignature(
      rawBody,
      timestamp,
      signature,
      cfConfig.clientSecret
    )
  ) {
    return {
      statusCode: 401,
      body: { success: false, message: "Invalid payout webhook signature." },
    };
  }

  // Handle Cashfree LOW_BALANCE_ALERT events cleanly (these do not include a transfer_id)
  if (eventType === "LOW_BALANCE_ALERT" || eventType.includes("LOW_BALANCE")) {
    const alertMsg =
      String(
        body?.data?.alert_message ||
          body?.data?.message ||
          body?.message ||
          "Cashfree Payouts wallet balance is below configured threshold."
      ).slice(0, 400);
    await setPayoutLiquidityAlert({
      active: true,
      message: alertMsg,
      amountINR: Number(body?.data?.current_balance) || 0,
    }).catch(() => {});

    io?.to("admin")?.emit("payout:liquidity-alert", {
      active: true,
      message: alertMsg,
      currentBalance: body?.data?.current_balance ?? null,
      timestamp: new Date().toISOString(),
    });

    await AuditLog.create({
      userId: "system",
      userRole: "admin",
      action: "PAYOUT_WALLET_LOW_LIQUIDITY",
      ipAddress: "unknown",
      userAgent: "Cashfree Payout Webhook",
      details: { eventType, message: alertMsg, data: body?.data || {} },
    }).catch(() => {});

    return {
      statusCode: 200,
      body: { success: true, eventType, acknowledged: true },
    };
  }

  const transferId = String(
    transferData.transfer_id || body?.transfer_id || ""
  ).trim();
  const cfTransferId = transferData.cf_transfer_id
    ? String(transferData.cf_transfer_id)
    : null;

  if (!transferId && !cfTransferId) {
    const isTestPing =
      eventType.includes("TEST") ||
      body?.test === true ||
      !body?.data ||
      Object.keys(transferData || {}).length === 0;
    if (isTestPing) {
      return {
        statusCode: 200,
        body: {
          success: true,
          test: true,
          message: "Cashfree payout webhook test ping acknowledged.",
        },
      };
    }
    return {
      statusCode: 400,
      body: { success: false, message: "Payout webhook missing transfer_id." },
    };
  }

  const orLookup = [];
  if (transferId) {
    orLookup.push({ transferId }, { payoutId: transferId });
  }
  if (cfTransferId) {
    orLookup.push({ cfTransferId });
  }

  const payout = await Payout.findOne({ $or: orLookup });
  if (!payout) {
    return {
      statusCode: 404,
      body: { success: false, message: "Payout transfer not found." },
    };
  }

  // Verify transfer_amount when provided by Cashfree
  if (
    transferData.transfer_amount !== undefined &&
    transferData.transfer_amount !== null &&
    transferData.transfer_amount !== ""
  ) {
    const whAmount = Number(transferData.transfer_amount);
    if (!Number.isFinite(whAmount) || Math.abs(whAmount - payout.amount) > 0.01) {
      return {
        statusCode: 400,
        body: {
          success: false,
          message: "Payout webhook transfer_amount does not match recorded payout amount.",
        },
      };
    }
  }

  const gwStatus = String(
    transferData.status || body?.status || ""
  )
    .trim()
    .toUpperCase();
  const utr = transferData.transfer_utr || transferData.utr || null;
  const statusCode = transferData.status_code ? String(transferData.status_code) : null;
  const reason =
    transferData.status_description ||
    transferData.reason ||
    body?.reason ||
    `Webhook event: ${eventType || gwStatus}`;

  const isSuccessEvent =
    eventType === "TRANSFER_SUCCESS" ||
    eventType === "TRANSFER_ACKNOWLEDGED_SUCCESS" ||
    gwStatus === "SUCCESS";

  const isFailureEvent =
    eventType === "TRANSFER_FAILED" ||
    eventType === "TRANSFER_REVERSED" ||
    eventType === "TRANSFER_REJECTED" ||
    gwStatus === "FAILED" ||
    gwStatus === "REVERSED" ||
    gwStatus === "REJECTED";

  if (isSuccessEvent) {
    const hasExactFee =
      transferData.transfer_service_charge !== undefined &&
      transferData.transfer_service_charge !== null;
    const actualFeeINR = hasExactFee
      ? round2(
          (Number(transferData.transfer_service_charge) || 0) +
            (Number(transferData.transfer_service_tax) || 0)
        )
      : null;

    // Restrict webhook completion strictly to 'processing' payouts (never settle un-dispatched 'pending' payouts)
    const res = await completePayoutAtomically(payout._id, {
      utr,
      cfTransferId,
      gatewayStatus: gwStatus || "SUCCESS",
      gatewayStatusCode: statusCode,
      actualFeeINR,
      isDevSandbox: false,
      allowedSourceStatuses: ["processing"],
      io,
    });

    return {
      statusCode: 200,
      body: {
        success: true,
        alreadyProcessed: Boolean(res.alreadyProcessed),
        status: res.payout?.status || "completed",
        payoutId: payout.payoutId,
        transferId: payout.transferId,
      },
    };
  }

  if (isFailureEvent) {
    const terminalStatus =
      eventType.includes("REVERSED") || gwStatus === "REVERSED"
        ? "reversed"
        : eventType.includes("REJECTED") || gwStatus === "REJECTED"
        ? "rejected"
        : "failed";

    const formattedReason =
      formatCashfreeRejectionReason(statusCode, reason) ||
      `Webhook event: ${eventType || gwStatus}`;

    await recordFundSourceAlertIfNeeded({
      payout,
      statusCode,
      reason: formattedReason,
      source: "Cashfree Payout Webhook",
      io,
    });

    const res = await refundPayoutAtomically(payout._id, {
      terminalStatus,
      reason: formattedReason,
      gatewayStatus: gwStatus || terminalStatus.toUpperCase(),
      gatewayStatusCode: statusCode,
      io,
    });

    return {
      statusCode: 200,
      body: {
        success: true,
        refunded: Boolean(res.refunded),
        alreadyProcessed: Boolean(res.alreadyTerminal),
        status: res.payout?.status || terminalStatus,
        payoutId: payout.payoutId,
        transferId: payout.transferId,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      ignored: true,
      eventType,
      status: payout.status,
    },
  };
}

/**
 * Queries Cashfree Payouts V2 directly for a single stuck "processing" payout
 * and atomically settles (SUCCESS) or refunds (FAILED/REJECTED/REVERSED) it.
 */
export async function syncSinglePayoutStatusWithCashfree(
  payoutIdOrDoc,
  { io = null } = {}
) {
  let payout = null;
  if (payoutIdOrDoc && typeof payoutIdOrDoc === "object" && payoutIdOrDoc._id) {
    payout = await Payout.findById(payoutIdOrDoc._id);
  } else if (payoutIdOrDoc) {
    const rawId = String(payoutIdOrDoc).trim();
    const lookupFilter = mongoose.isValidObjectId(rawId)
      ? { $or: [{ payoutId: rawId }, { transferId: rawId }, { _id: rawId }] }
      : { $or: [{ payoutId: rawId }, { transferId: rawId }] };
    payout = await Payout.findOne(lookupFilter);
  }

  if (!payout) {
    return {
      synced: false,
      statusCode: 404,
      message: "Payout record not found.",
    };
  }

  if (["completed", "failed", "rejected", "reversed"].includes(payout.status)) {
    return {
      synced: false,
      alreadyTerminal: true,
      statusCode: 200,
      status: payout.status,
      message: `Payout is already in terminal status '${payout.status}'.`,
      payout,
    };
  }

  if (payout.status !== "processing") {
    return {
      synced: false,
      statusCode: 400,
      status: payout.status,
      message: `Only 'processing' payouts can be synced with Cashfree (current: '${payout.status}').`,
      payout,
    };
  }

  if (payout.isDevSandbox) {
    return {
      synced: false,
      statusCode: 200,
      status: payout.status,
      message: "Dev sandbox payout does not require live Cashfree status sync.",
      payout,
    };
  }

  let cfConfig;
  try {
    cfConfig = getCashfreePayoutConfig();
  } catch (cfgErr) {
    return {
      synced: false,
      statusCode: 503,
      message: cfgErr.message,
      payout,
    };
  }

  if (!cfConfig.isConfigured) {
    return {
      synced: false,
      statusCode: 503,
      message: "Cashfree Payouts credentials are not configured.",
      payout,
    };
  }

  const lookupTransferId = payout.transferId || payout.payoutId;
  let cfResp;
  try {
    cfResp = await getCashfreeTransferStatus(lookupTransferId, cfConfig);
  } catch (pollErr) {
    const pollStatus = Number(pollErr?.status) || 0;
    const pollCode = String(pollErr?.code || "").toLowerCase();
    const isTransferNotFound =
      pollStatus === 404 ||
      pollCode.includes("transfer_not_found") ||
      pollCode.includes("transfer_id_not_found");

    // Break permanent processing deadlock when Cashfree explicitly confirms transfer never existed after 5-min grace period
    const startedAtMs = new Date(
      payout.gatewayDispatchedAt || payout.initiatedAt || payout.createdAt || 0
    ).getTime();
    if (isTransferNotFound && Date.now() - startedAtMs >= NOT_FOUND_REFUND_GRACE_MS) {
      const res = await refundPayoutAtomically(payout._id, {
        terminalStatus: "failed",
        reason: "Cashfree confirmed transfer not found (404) after reconciliation grace window.",
        gatewayStatus: "NOT_FOUND",
        gatewayStatusCode: "404",
        io,
      });
      return {
        synced: true,
        transitioned: Boolean(res.refunded),
        refunded: Boolean(res.refunded),
        statusCode: 200,
        status: res.payout?.status || "failed",
        gatewayStatus: "NOT_FOUND",
        message: `Payout ${payout.payoutId} was not found at Cashfree after 5m grace period and has been safely refunded.`,
        payout: res.payout,
        remainingBalance: res.remainingBalance,
      };
    }

    throw pollErr;
  }

  const gwStatus = String(cfResp?.status || "").trim().toUpperCase();
  const cfTransferId = cfResp?.cf_transfer_id
    ? String(cfResp.cf_transfer_id)
    : payout.cfTransferId || null;
  const utr = cfResp?.transfer_utr || cfResp?.utr || payout.utr || null;
  const statusCode = cfResp?.status_code ? String(cfResp.status_code) : null;

  const hasExactFee =
    cfResp?.transfer_service_charge !== undefined &&
    cfResp?.transfer_service_charge !== null;
  const actualFeeINR = hasExactFee
    ? round2(
        (Number(cfResp.transfer_service_charge) || 0) +
          (Number(cfResp.transfer_service_tax) || 0)
      )
    : null;

  if (gwStatus === "SUCCESS") {
    const res = await completePayoutAtomically(payout._id, {
      utr,
      cfTransferId,
      gatewayStatus: gwStatus,
      gatewayStatusCode: statusCode,
      actualFeeINR,
      isDevSandbox: false,
      io,
    });
    return {
      synced: true,
      transitioned: Boolean(res.completed),
      statusCode: 200,
      status: res.payout?.status || "completed",
      gatewayStatus: gwStatus,
      message: `Payout ${payout.payoutId} confirmed COMPLETED by Cashfree.`,
      payout: res.payout,
    };
  }

  if (gwStatus === "FAILED" || gwStatus === "REJECTED" || gwStatus === "REVERSED") {
    const terminalStatus = gwStatus.toLowerCase();
    const formattedReason =
      formatCashfreeRejectionReason(
        statusCode,
        cfResp?.status_description ||
          cfResp?.message ||
          `Cashfree status poll returned ${gwStatus}`
      ) || `Cashfree status poll returned ${gwStatus}`;

    await recordFundSourceAlertIfNeeded({
      payout,
      statusCode,
      reason: formattedReason,
      source: "Cashfree Payout Status Sync",
      io,
    });

    const res = await refundPayoutAtomically(payout._id, {
      terminalStatus,
      reason: formattedReason,
      gatewayStatus: gwStatus,
      gatewayStatusCode: statusCode,
      io,
    });
    return {
      synced: true,
      transitioned: Boolean(res.refunded),
      refunded: Boolean(res.refunded),
      statusCode: 200,
      status: res.payout?.status || terminalStatus,
      gatewayStatus: gwStatus,
      message: `Payout ${payout.payoutId} confirmed ${gwStatus} by Cashfree and refunded.`,
      payout: res.payout,
      remainingBalance: res.remainingBalance,
    };
  }

  const updated = await Payout.findByIdAndUpdate(
    payout._id,
    {
      $set: {
        ...(cfTransferId ? { cfTransferId } : {}),
        ...(utr ? { utr: String(utr) } : {}),
        ...(gwStatus ? { gatewayStatus: gwStatus } : {}),
        ...(statusCode ? { gatewayStatusCode: statusCode } : {}),
      },
    },
    { new: true }
  );

  return {
    synced: true,
    transitioned: false,
    statusCode: 200,
    status: updated?.status || payout.status,
    gatewayStatus: gwStatus || "PENDING",
    message: `Payout ${payout.payoutId} is still ${gwStatus || "PENDING"} at Cashfree.`,
    payout: updated || payout,
  };
}

/**
 * Reconciles stuck "processing" payouts older than `minAgeMs` against Cashfree Payouts V2.
 * Safe to run periodically from a background worker or on-demand from Admin UI.
 */
export async function reconcileStuckProcessingPayouts({
  minAgeMs = 2 * 60 * 1000,
  limit = 30,
  io = null,
} = {}) {
  let cfConfig;
  try {
    cfConfig = getCashfreePayoutConfig();
  } catch {
    return {
      skipped: true,
      reason: "cashfree_payouts_not_configured",
      checked: 0,
      completed: 0,
      refunded: 0,
      stillProcessing: 0,
      errors: 0,
    };
  }

  if (!cfConfig.isConfigured) {
    return {
      skipped: true,
      reason: "cashfree_payouts_not_configured",
      checked: 0,
      completed: 0,
      refunded: 0,
      stillProcessing: 0,
      errors: 0,
    };
  }

  const safeAgeMs = Math.max(0, Number(minAgeMs) || 0);
  const cutoff = new Date(Date.now() - safeAgeMs);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));

  const stuckPayouts = await Payout.find({
    status: "processing",
    isDevSandbox: { $ne: true },
    $or: [
      { initiatedAt: { $lte: cutoff } },
      { initiatedAt: null, createdAt: { $lte: cutoff } },
    ],
  })
    .sort({ initiatedAt: 1, createdAt: 1 })
    .limit(safeLimit);

  let completed = 0;
  let refunded = 0;
  let stillProcessing = 0;
  let errors = 0;

  for (const p of stuckPayouts) {
    try {
      const res = await syncSinglePayoutStatusWithCashfree(p, { io });
      if (res.status === "completed" && res.transitioned) {
        completed++;
      } else if (res.refunded) {
        refunded++;
      } else {
        stillProcessing++;
      }
    } catch (err) {
      errors++;
      console.error(
        `[PayoutReconcile] Failed syncing payout ${p.payoutId}:`,
        err?.message || err
      );
    }
  }

  return {
    skipped: false,
    checked: stuckPayouts.length,
    completed,
    refunded,
    stillProcessing,
    errors,
  };
}

export default {
  getIstStartOfToday,
  getResolvedAdminPayoutAccount,
  updateAdminPayoutSettings,
  resolveHostPayoutDestination,
  resolveAdminPayoutDestination,
  emitPayoutUpdated,
  completePayoutAtomically,
  refundPayoutAtomically,
  dispatchCashfreeTransfer,
  initiateHostWithdrawal,
  initiateHostWithdrawAll,
  serializeHostVerifiedPayoutAccount,
  createHostBankLinkIntent,
  applyVerifiedReversePennyDropToHost,
  checkHostBankLinkStatus,
  processCashfreeVerificationWebhook,
  initiateAdminWithdrawal,
  triggerPendingHostPayout,
  retryFailedPayout,
  processCashfreePayoutWebhook,
  syncSinglePayoutStatusWithCashfree,
  reconcileStuckProcessingPayouts,
};
