import crypto from "crypto";
import mongoose from "mongoose";
import { Host } from "../models/Host.js";
import { Payout } from "../models/Payout.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  PlatformLedger,
  getMainLedger,
  computeAdminWithdrawableINR,
  reserveAdminWithdrawalINR,
  finalizeAdminWithdrawalINR,
  refundAdminWithdrawalINR,
  recordHostPayoutCompletionInLedger,
} from "../models/PlatformLedger.js";
import { round2 } from "../config/pricing.js";
import {
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
  estimateCashfreePayoutFeeINR,
  maskBankAccount,
  isValidIfsc,
  isValidBankAccount,
  isValidUpiVpa,
  getCashfreePayoutConfig,
  createCashfreeBeneficiary,
  createCashfreeTransfer,
  verifyCashfreePayoutWebhookSignature,
} from "../config/cashfreePayout.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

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

const sanitizePhone10 = (rawPhone) => {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "9999999999";
};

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
  const bankAccount = hasDbOverride
    ? String(dbAcc.bankAccount || "").trim()
    : String(dbAcc.bankAccount || "").trim() || envBank;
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
      bankAccountLast4: bankAccount ? bankAccount.slice(-4) : "",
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
      bankAccount: nextBank,
      ifsc: nextIfsc,
      upiId: nextUpi,
      preferredMethod: nextMethod,
      cashfreeBeneficiaryId: prevHash === nextHash ? current.cashfreeBeneficiaryId : "",
      cashfreeBeneficiaryHash: prevHash === nextHash ? current.cashfreeBeneficiaryHash : "",
      updatedAt: new Date(),
    };
  }

  if (payload.autoPayoutsPaused !== undefined) {
    const paused = Boolean(payload.autoPayoutsPaused);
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
 * Resolves and validates a Host's payout destination (Bank + IFSC or UPI VPA).
 * Never treats raw phone numbers as valid UPI VPAs.
 */
export function resolveHostPayoutDestination(
  host,
  { paymentMethod = "", accountDetails = null, upiId = "" } = {}
) {
  const hostBank = String(host?.bankDetails?.accountNumber || "").trim();
  const hostIfsc = String(host?.bankDetails?.ifsc || "")
    .trim()
    .toUpperCase();
  const hostAccountName = String(host?.bankDetails?.accountName || host?.name || "RoseSparke Host").trim();
  const hostUpi = String(host?.upiId || "").trim();

  const reqBank = String(accountDetails?.bankAccount || "").trim();
  const reqIfsc = String(accountDetails?.ifsc || "")
    .trim()
    .toUpperCase();
  const reqUpi = String(upiId || accountDetails?.upiId || accountDetails?.gpayNumber || "").trim();

  const bankAccount = hostBank || (reqBank.includes("•") ? "" : reqBank);
  const ifsc = hostIfsc || reqIfsc;
  const resolvedUpi = hostUpi || reqUpi;

  const methodHint = String(paymentMethod || "").toLowerCase();
  const wantsUpi = methodHint.includes("upi") || methodHint.includes("gpay");
  const wantsBank = methodHint.includes("bank") || methodHint.includes("imps");

  const hasBankFields = Boolean(bankAccount || ifsc);
  const hasUpiField = Boolean(resolvedUpi);

  let chosenType = null;
  if (wantsBank && hasBankFields) {
    chosenType = "bank";
  } else if (wantsUpi && hasUpiField) {
    chosenType = "upi";
  } else if (hasBankFields) {
    chosenType = "bank";
  } else if (hasUpiField) {
    chosenType = "upi";
  }

  if (!chosenType) {
    return {
      valid: false,
      message: "Please link a valid Bank Account + IFSC or UPI ID (e.g., name@upi) before withdrawing.",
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
    return {
      valid: true,
      transferMode: "imps",
      paymentMethodLabel: `Bank Account (${maskedBank})`,
      rawDestination: {
        mode: "imps",
        accountName: hostAccountName,
        bankAccount,
        ifsc,
        upiId: "",
        remarks: `RoseSparke Host Payout`,
      },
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

  return {
    valid: true,
    transferMode: "upi",
    paymentMethodLabel: `UPI (${resolvedUpi})`,
    rawDestination: {
      mode: "upi",
      accountName: hostAccountName,
      bankAccount: "",
      ifsc: "",
      upiId: resolvedUpi,
      remarks: `RoseSparke Host Payout`,
    },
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
        : estimateCashfreePayoutFeeINR(existing.amount)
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

  const lockedPayout = await Payout.findOneAndUpdate(
    {
      _id: payoutObjId,
      status: { $in: ["pending", "processing"] },
    },
    { $set: setPayload },
    { new: true }
  );

  if (!lockedPayout) {
    return { completed: false, alreadyProcessed: true, payout: existing };
  }

  let updatedLedger = null;
  if (lockedPayout.recipientType === "admin") {
    updatedLedger = await finalizeAdminWithdrawalINR(lockedPayout.amount, feeToRecord);
  } else {
    updatedLedger = await recordHostPayoutCompletionInLedger(lockedPayout.amount, feeToRecord);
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
 * Atomically transitions a pending/processing Payout to failed/reversed/rejected and refunds balance once.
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

  const lockedPayout = await Payout.findOneAndUpdate(
    {
      _id: payoutObjId,
      status: { $in: ["pending", "processing"] },
      refundedAt: null,
    },
    { $set: setPayload },
    { new: true }
  );

  if (!lockedPayout) {
    const current = await Payout.findById(payoutObjId);
    return { refunded: false, alreadyTerminal: true, payout: current };
  }

  let remainingBalance = null;
  let updatedLedger = null;

  if (lockedPayout.recipientType === "admin") {
    updatedLedger = await refundAdminWithdrawalINR(lockedPayout.amount);
    remainingBalance = computeAdminWithdrawableINR(updatedLedger);
  } else if (lockedPayout.hostId) {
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

  emitPayoutUpdated(io, lockedPayout, {
    refunded: true,
    ...(remainingBalance !== null ? { remainingBalance } : {}),
    ...(updatedLedger ? { adminWithdrawableINR: computeAdminWithdrawableINR(updatedLedger) } : {}),
  });

  return {
    refunded: true,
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

  const instrumentDetails =
    rawDestination.mode === "imps"
      ? {
          bank_account_number: rawDestination.bankAccount,
          bank_ifsc: rawDestination.ifsc,
        }
      : {
          vpa: rawDestination.upiId,
        };

  const beneficiaryPayload = {
    beneficiary_id: beneficiaryId,
    beneficiary_name: String(rawDestination.accountName || "RoseSparke Recipient").slice(0, 100),
    beneficiary_instrument_details: instrumentDetails,
    beneficiary_contact_details: {
      beneficiary_email: recipientContact.email || "payouts@rosesparke.com",
      beneficiary_phone: sanitizePhone10(recipientContact.phone),
      beneficiary_country_code: "+91",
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
    await onBeneficiarySaved({ beneficiaryId, beneficiaryHash: destHash }).catch(() => {});
  }

  return beneficiaryId;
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
  const cfConfig = getCashfreePayoutConfig();

  if (cfConfig.isDevSandbox) {
    if (cfConfig.isProductionMode || process.env.NODE_ENV === "production") {
      throw new Error("Dev sandbox payout simulation is strictly forbidden in production.");
    }
    const devUtr = `DEVUTR${Date.now().toString().slice(-8)}${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;
    const devCfTransferId = `cf_dev_tr_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const estimatedFee = estimateCashfreePayoutFeeINR(payout.amount);

    const completed = await completePayoutAtomically(payout._id, {
      utr: devUtr,
      cfTransferId: devCfTransferId,
      beneficiaryId: beneficiaryIdBase,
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
      ...(rawDestination.remarks
        ? { transfer_remarks: String(rawDestination.remarks).slice(0, 70) }
        : {}),
    };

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
      : estimateCashfreePayoutFeeINR(payout.amount);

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
      const refundRes = await refundPayoutAtomically(payout._id, {
        terminalStatus: gwStatus.toLowerCase(),
        reason: cfResp?.status_description || cfResp?.message || `Cashfree transfer ${gwStatus}`,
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
    const refundRes = await refundPayoutAtomically(payout._id, {
      terminalStatus: "failed",
      reason: gatewayErr?.message || "Cashfree Payouts transfer failed",
      gatewayStatus: "FAILED",
      gatewayStatusCode: gatewayErr?.status ? String(gatewayErr.status) : null,
      io,
    });

    return {
      ok: false,
      refunded: refundRes.refunded,
      error: gatewayErr?.message || "Cashfree Payouts transfer failed",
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
  accountDetails = null,
  upiId = "",
  io = null,
  req = null,
}) {
  const minAmount = getPayoutMinAmount();
  const rawAmt = Number(amount);
  if (!Number.isFinite(rawAmt) || !Number.isInteger(rawAmt) || rawAmt < minAmount) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Minimum withdrawal amount is ₹${minAmount} (whole rupees).`,
      },
    };
  }
  const withdrawAmt = rawAmt;

  if (!host || host.isDeleted || host.status !== "active") {
    return {
      statusCode: 403,
      body: {
        success: false,
        message: "Host account is inactive or unavailable for withdrawals.",
      },
    };
  }

  const dest = resolveHostPayoutDestination(host, {
    paymentMethod,
    accountDetails,
    upiId,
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
    return {
      statusCode: 503,
      body: {
        success: false,
        message: cfgErr.message,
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
    const currentAvail =
      host.earningsPending !== undefined ? host.earningsPending : host.earningsTotal || 0;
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
  const estimatedFee = estimateCashfreePayoutFeeINR(withdrawAmt);

  let payout;
  try {
    payout = await Payout.create({
      payoutId,
      recipientType: "host",
      hostId: host._id,
      hostName: host.name,
      amount: withdrawAmt,
      payoutFeeINR: estimatedFee,
      paymentMethod: dest.paymentMethodLabel,
      transferMode: dest.transferMode,
      accountDetails: dest.maskedAccountDetails,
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
    return {
      statusCode: 502,
      body: {
        success: false,
        refunded: Boolean(transferResult.refunded),
        message: `Payout transfer failed and ₹${withdrawAmt} was refunded to your balance: ${transferResult.error}`,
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
 * Initiates an Admin instant bank/UPI withdrawal from PlatformLedger withdrawable balance.
 */
export async function initiateAdminWithdrawal({
  amount,
  adminIdentity = "admin",
  io = null,
  req = null,
}) {
  const minAmount = getPayoutMinAmount();
  const rawAmt = Number(amount);
  if (!Number.isFinite(rawAmt) || !Number.isInteger(rawAmt) || rawAmt < minAmount) {
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Minimum withdrawal amount is ₹${minAmount} (whole rupees).`,
      },
    };
  }
  const withdrawAmt = rawAmt;

  try {
    getCashfreePayoutConfig();
  } catch (cfgErr) {
    return {
      statusCode: 503,
      body: {
        success: false,
        message: cfgErr.message,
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

  const estimatedFee = estimateCashfreePayoutFeeINR(withdrawAmt);
  const reservedLedger = await reserveAdminWithdrawalINR(withdrawAmt, estimatedFee);
  if (!reservedLedger) {
    const currentWithdrawable = computeAdminWithdrawableINR(ledger);
    const maxSafeAfterFee = round2(Math.max(0, currentWithdrawable - estimatedFee));
    return {
      statusCode: 400,
      body: {
        success: false,
        message: `Insufficient Admin withdrawable balance (including ₹${estimatedFee.toFixed(2)} Cashfree transfer fee). Available: ₹${currentWithdrawable.toFixed(2)} (max withdrawable: ₹${Math.floor(maxSafeAfterFee)}), requested: ₹${withdrawAmt}.`,
        adminWithdrawableINR: currentWithdrawable,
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
      recipientType: "admin",
      hostId: null,
      adminId: String(adminIdentity),
      hostName: dest.rawAccount.accountName || "RoseSparke Admin",
      amount: withdrawAmt,
      payoutFeeINR: estimatedFee,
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
    const refundedLedger = await refundAdminWithdrawalINR(withdrawAmt);
    if (createErr?.code === 11000) {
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
      phone: "9999999999",
      email: "admin-payouts@rosesparke.com",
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

  if (!transferResult.ok) {
    return {
      statusCode: 502,
      body: {
        success: false,
        refunded: Boolean(transferResult.refunded),
        message: `Admin bank transfer failed and ₹${withdrawAmt} was restored: ${transferResult.error}`,
        payout: transferResult.payout,
        adminWithdrawableINR: latestWithdrawable,
      },
    };
  }

  return {
    statusCode: 201,
    body: {
      success: true,
      message:
        transferResult.payout?.status === "completed"
          ? `₹${withdrawAmt} transferred to Admin bank account!`
          : `₹${withdrawAmt} Admin bank transfer initiated.`,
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

  const dest = resolveHostPayoutDestination(host, {
    paymentMethod: existing.paymentMethod,
    accountDetails: existing.accountDetails,
    upiId: existing.accountDetails?.upiId || existing.accountDetails?.gpayNumber || "",
  });
  if (!dest.valid) {
    return {
      statusCode: 400,
      body: { success: false, message: dest.message },
    };
  }

  let lockedPayout;
  try {
    lockedPayout = await Payout.findOneAndUpdate(
      { _id: existing._id, status: "pending" },
      {
        $set: {
          status: "processing",
          requiresAdminReview: false,
          initiatedAt: new Date(),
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

  const eventType = String(body?.type || body?.event || "")
    .trim()
    .toUpperCase();
  const transferData = body?.data?.transfer || body?.data || {};

  const transferId = String(
    transferData.transfer_id || body?.transfer_id || ""
  ).trim();
  const cfTransferId = transferData.cf_transfer_id
    ? String(transferData.cf_transfer_id)
    : null;

  if (!transferId && !cfTransferId) {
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

    const res = await completePayoutAtomically(payout._id, {
      utr,
      cfTransferId,
      gatewayStatus: gwStatus || "SUCCESS",
      gatewayStatusCode: statusCode,
      actualFeeINR,
      isDevSandbox: false,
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

    const res = await refundPayoutAtomically(payout._id, {
      terminalStatus,
      reason,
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
  initiateAdminWithdrawal,
  triggerPendingHostPayout,
  processCashfreePayoutWebhook,
};
