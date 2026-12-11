import mongoose from "mongoose";
import { round2 } from "../config/pricing.js";
import { encryptBankAccount, getBankAccountLast4 } from "../utils/cryptoHelper.js";

const platformLedgerSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: "main",
    },
    rewardFundAvailableINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    rewardFundTotalAllocatedINR: {
      type: Number,
      default: 0,
    },
    rewardFundTotalClaimedINR: {
      type: Number,
      default: 0,
    },
    totalGrossDepositsINR: {
      type: Number,
      default: 0,
    },
    totalGatewayFeesINR: {
      type: Number,
      default: 0,
    },
    totalNetDepositsINR: {
      type: Number,
      default: 0,
    },
    totalAdminEarnedINR: {
      type: Number,
      default: 0,
    },
    totalHostEarnedINR: {
      type: Number,
      default: 0,
    },
    totalPayoutFeesINR: {
      type: Number,
      default: 0,
    },
    totalHostWithdrawnINR: {
      type: Number,
      default: 0,
    },
    totalAdminWithdrawnINR: {
      type: Number,
      default: 0,
    },
    totalAdminPendingWithdrawINR: {
      type: Number,
      default: 0,
    },
    totalAdminPendingFeeBufferINR: {
      type: Number,
      default: 0,
    },
    totalManualOfflineDepositsINR: {
      type: Number,
      default: 0,
    },
    settlementVarianceINR: {
      type: Number,
      default: 0,
    },
    unrecoveredRefundsINR: {
      type: Number,
      default: 0,
    },
    payoutLiquidityAlert: {
      active: { type: Boolean, default: false },
      message: { type: String, default: "" },
      payoutId: { type: String, default: null },
      amountINR: { type: Number, default: 0 },
      triggeredAt: { type: Date, default: null },
      updatedAt: { type: Date, default: null },
    },
    autoPayoutsPaused: {
      type: Boolean,
      default: false,
    },
    autoPayoutsPausedReason: {
      type: String,
      default: "",
    },
    autoPayoutsPausedAt: {
      type: Date,
      default: null,
    },
    adminPayoutAccount: {
      accountName: { type: String, default: "" },
      bankAccount: { type: String, default: "" },
      bankAccountLast4: { type: String, default: "" },
      ifsc: { type: String, default: "" },
      upiId: { type: String, default: "" },
      preferredMethod: { type: String, enum: ["bank", "upi"], default: "bank" },
      cashfreeBeneficiaryId: { type: String, default: "" },
      cashfreeBeneficiaryHash: { type: String, default: "" },
      updatedAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
  }
);

platformLedgerSchema.pre("save", function encryptAdminBankAccountBeforeSave() {
  if (
    this.adminPayoutAccount &&
    typeof this.adminPayoutAccount.bankAccount === "string"
  ) {
    const rawAcc = this.adminPayoutAccount.bankAccount.trim();
    if (rawAcc) {
      const last4 = getBankAccountLast4(rawAcc);
      if (last4) {
        this.adminPayoutAccount.bankAccountLast4 = last4;
      }
      this.adminPayoutAccount.bankAccount = encryptBankAccount(rawAcc);
    } else {
      this.adminPayoutAccount.bankAccount = "";
      this.adminPayoutAccount.bankAccountLast4 = "";
    }
  }
});

export const PlatformLedger = mongoose.model("PlatformLedger", platformLedgerSchema);

export function computeAdminWithdrawableINR(ledger) {
  const earned = Number(ledger?.totalAdminEarnedINR) || 0;
  const withdrawn = Number(ledger?.totalAdminWithdrawnINR) || 0;
  const pending = Number(ledger?.totalAdminPendingWithdrawINR) || 0;
  const pendingFeeBuffer = Number(ledger?.totalAdminPendingFeeBufferINR) || 0;
  const payoutFees = Number(ledger?.totalPayoutFeesINR) || 0;
  const settlementVariance = Number(ledger?.settlementVarianceINR) || 0;
  const unrecoveredRefunds = Number(ledger?.unrecoveredRefundsINR) || 0;
  return round2(
    Math.max(
      0,
      earned -
        withdrawn -
        pending -
        pendingFeeBuffer -
        payoutFees -
        settlementVariance -
        unrecoveredRefunds
    )
  );
}

export async function getMainLedger() {
  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    { $setOnInsert: { key: "main" } },
    { upsert: true, new: true }
  );
}

export async function creditLedgerFromPayment({
  grossAmountINR = 0,
  gatewayFeeINR = 0,
  netAmountINR = 0,
}) {
  const gross = round2(Math.max(0, Number(grossAmountINR) || 0));
  const fee = round2(Math.max(0, Number(gatewayFeeINR) || 0));
  const net = round2(Math.max(0, Number(netAmountINR) || 0));

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalGrossDepositsINR: {
            $round: [{ $add: [{ $ifNull: ["$totalGrossDepositsINR", 0] }, gross] }, 2],
          },
          totalGatewayFeesINR: {
            $round: [{ $add: [{ $ifNull: ["$totalGatewayFeesINR", 0] }, fee] }, 2],
          },
          totalNetDepositsINR: {
            $round: [{ $add: [{ $ifNull: ["$totalNetDepositsINR", 0] }, net] }, 2],
          },
          rewardFundAvailableINR: { $ifNull: ["$rewardFundAvailableINR", 0] },
          rewardFundTotalAllocatedINR: { $ifNull: ["$rewardFundTotalAllocatedINR", 0] },
          rewardFundTotalClaimedINR: { $ifNull: ["$rewardFundTotalClaimedINR", 0] },
          totalAdminEarnedINR: { $ifNull: ["$totalAdminEarnedINR", 0] },
          totalHostEarnedINR: { $ifNull: ["$totalHostEarnedINR", 0] },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

export async function creditLedgerFromCall({
  hostEarningsRupees = 0,
  adminCommissionRupees = 0,
  rewardsRupees = 0,
}) {
  const hostAmt = round2(Math.max(0, Number(hostEarningsRupees) || 0));
  const adminAmt = round2(Math.max(0, Number(adminCommissionRupees) || 0));
  const rewardsAmt = round2(Math.max(0, Number(rewardsRupees) || 0));

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalHostEarnedINR: {
            $round: [{ $add: [{ $ifNull: ["$totalHostEarnedINR", 0] }, hostAmt] }, 2],
          },
          totalAdminEarnedINR: {
            $round: [{ $add: [{ $ifNull: ["$totalAdminEarnedINR", 0] }, adminAmt] }, 2],
          },
          rewardFundAvailableINR: {
            $round: [{ $add: [{ $ifNull: ["$rewardFundAvailableINR", 0] }, rewardsAmt] }, 2],
          },
          rewardFundTotalAllocatedINR: {
            $round: [{ $add: [{ $ifNull: ["$rewardFundTotalAllocatedINR", 0] }, rewardsAmt] }, 2],
          },
          rewardFundTotalClaimedINR: { $ifNull: ["$rewardFundTotalClaimedINR", 0] },
          totalGrossDepositsINR: { $ifNull: ["$totalGrossDepositsINR", 0] },
          totalGatewayFeesINR: { $ifNull: ["$totalGatewayFeesINR", 0] },
          totalNetDepositsINR: { $ifNull: ["$totalNetDepositsINR", 0] },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

export async function reserveRewardFundINR(amountINR) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  if (amt <= 0) {
    return getMainLedger();
  }

  return PlatformLedger.findOneAndUpdate(
    { key: "main", rewardFundAvailableINR: { $gte: amt } },
    [
      {
        $set: {
          rewardFundAvailableINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$rewardFundAvailableINR", 0] }, amt] }, 2] },
            ],
          },
          rewardFundTotalClaimedINR: {
            $round: [{ $add: [{ $ifNull: ["$rewardFundTotalClaimedINR", 0] }, amt] }, 2],
          },
        },
      },
    ],
    { new: true, updatePipeline: true }
  );
}

export async function refundRewardFundINR(amountINR) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  if (amt <= 0) {
    return getMainLedger();
  }

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          rewardFundAvailableINR: {
            $round: [{ $add: [{ $ifNull: ["$rewardFundAvailableINR", 0] }, amt] }, 2],
          },
          rewardFundTotalClaimedINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$rewardFundTotalClaimedINR", 0] }, amt] }, 2] },
            ],
          },
          rewardFundTotalAllocatedINR: { $ifNull: ["$rewardFundTotalAllocatedINR", 0] },
          totalGrossDepositsINR: { $ifNull: ["$totalGrossDepositsINR", 0] },
          totalGatewayFeesINR: { $ifNull: ["$totalGatewayFeesINR", 0] },
          totalNetDepositsINR: { $ifNull: ["$totalNetDepositsINR", 0] },
          totalAdminEarnedINR: { $ifNull: ["$totalAdminEarnedINR", 0] },
          totalHostEarnedINR: { $ifNull: ["$totalHostEarnedINR", 0] },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Atomically adjusts gateway fees and net deposits when Cashfree Settlement API / Webhook
 * reconciles the exact commission against an initial checkout estimate.
 */
export async function adjustLedgerSettlementFeeDelta({
  feeDeltaINR = 0,
  netDeltaINR = 0,
} = {}) {
  const feeDelta = round2(Number(feeDeltaINR) || 0);
  const netDelta = round2(Number(netDeltaINR) || 0);
  if (feeDelta === 0 && netDelta === 0) {
    return getMainLedger();
  }

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalGatewayFeesINR: {
            $max: [
              0,
              { $round: [{ $add: [{ $ifNull: ["$totalGatewayFeesINR", 0] }, feeDelta] }, 2] },
            ],
          },
          totalNetDepositsINR: {
            $max: [
              0,
              { $round: [{ $add: [{ $ifNull: ["$totalNetDepositsINR", 0] }, netDelta] }, 2] },
            ],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Atomically reduces deposit totals when a Cashfree payment refund succeeds.
 */
export async function recordRefundInLedger({
  refundedGrossINR = 0,
  refundedFeeINR = 0,
  refundedNetINR = 0,
} = {}) {
  const gross = round2(Math.max(0, Number(refundedGrossINR) || 0));
  const fee = round2(Math.max(0, Number(refundedFeeINR) || 0));
  const net = round2(Math.max(0, Number(refundedNetINR) || 0));
  if (gross === 0 && fee === 0 && net === 0) {
    return getMainLedger();
  }

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalGrossDepositsINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$totalGrossDepositsINR", 0] }, gross] }, 2] },
            ],
          },
          totalGatewayFeesINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$totalGatewayFeesINR", 0] }, fee] }, 2] },
            ],
          },
          totalNetDepositsINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$totalNetDepositsINR", 0] }, net] }, 2] },
            ],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Atomically reserves Admin withdrawable balance into totalAdminPendingWithdrawINR
 * AND reserves the estimated Cashfree transfer fee buffer in totalAdminPendingFeeBufferINR
 * so concurrent withdrawals cannot drive Admin equity negative.
 * Returns null if insufficient withdrawable balance.
 */
export async function reserveAdminWithdrawalINR(amountINR, estimatedFeeINR = 0) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  const feeBuffer = round2(Math.max(0, Number(estimatedFeeINR) || 0));
  if (amt <= 0) return null;

  await getMainLedger();

  const requiredTotal = round2(amt + feeBuffer);

  const withdrawableExpr = {
    $round: [
      {
        $subtract: [
          { $ifNull: ["$totalAdminEarnedINR", 0] },
          {
            $add: [
              { $ifNull: ["$totalAdminWithdrawnINR", 0] },
              { $ifNull: ["$totalAdminPendingWithdrawINR", 0] },
              { $ifNull: ["$totalAdminPendingFeeBufferINR", 0] },
              { $ifNull: ["$totalPayoutFeesINR", 0] },
              { $ifNull: ["$settlementVarianceINR", 0] },
              { $ifNull: ["$unrecoveredRefundsINR", 0] },
            ],
          },
        ],
      },
      2,
    ],
  };

  return PlatformLedger.findOneAndUpdate(
    {
      key: "main",
      $expr: { $gte: [withdrawableExpr, requiredTotal] },
    },
    [
      {
        $set: {
          totalAdminPendingWithdrawINR: {
            $round: [
              { $add: [{ $ifNull: ["$totalAdminPendingWithdrawINR", 0] }, amt] },
              2,
            ],
          },
          totalAdminPendingFeeBufferINR: {
            $round: [
              { $add: [{ $ifNull: ["$totalAdminPendingFeeBufferINR", 0] }, feeBuffer] },
              2,
            ],
          },
        },
      },
    ],
    { new: true, updatePipeline: true }
  );
}

/**
 * Atomically settles a completed Admin withdrawal: moves amt from pending -> withdrawn,
 * releases the reserved fee buffer, and records actual payoutFeeINR in totalPayoutFeesINR.
 */
export async function finalizeAdminWithdrawalINR(
  amountINR,
  payoutFeeINR = 0,
  reservedFeeINR = null
) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  const fee = round2(Math.max(0, Number(payoutFeeINR) || 0));
  const feeRelease =
    reservedFeeINR !== null && reservedFeeINR !== undefined
      ? round2(Math.max(0, Number(reservedFeeINR) || 0))
      : fee;

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalAdminPendingWithdrawINR: {
            $max: [
              0,
              {
                $round: [
                  { $subtract: [{ $ifNull: ["$totalAdminPendingWithdrawINR", 0] }, amt] },
                  2,
                ],
              },
            ],
          },
          totalAdminPendingFeeBufferINR: {
            $max: [
              0,
              {
                $round: [
                  { $subtract: [{ $ifNull: ["$totalAdminPendingFeeBufferINR", 0] }, feeRelease] },
                  2,
                ],
              },
            ],
          },
          totalAdminWithdrawnINR: {
            $round: [{ $add: [{ $ifNull: ["$totalAdminWithdrawnINR", 0] }, amt] }, 2],
          },
          totalPayoutFeesINR: {
            $round: [{ $add: [{ $ifNull: ["$totalPayoutFeesINR", 0] }, fee] }, 2],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Atomically releases a failed/reversed/rejected Admin withdrawal reservation and its fee buffer.
 */
export async function refundAdminWithdrawalINR(amountINR, reservedFeeINR = 0) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  const feeRelease = round2(Math.max(0, Number(reservedFeeINR) || 0));
  if (amt <= 0 && feeRelease <= 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalAdminPendingWithdrawINR: {
            $max: [
              0,
              {
                $round: [
                  { $subtract: [{ $ifNull: ["$totalAdminPendingWithdrawINR", 0] }, amt] },
                  2,
                ],
              },
            ],
          },
          totalAdminPendingFeeBufferINR: {
            $max: [
              0,
              {
                $round: [
                  { $subtract: [{ $ifNull: ["$totalAdminPendingFeeBufferINR", 0] }, feeRelease] },
                  2,
                ],
              },
            ],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Atomically records a completed Host payout & its Admin-absorbed Cashfree fee in PlatformLedger.
 */
export async function recordHostPayoutCompletionInLedger(amountINR, payoutFeeINR = 0) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  const fee = round2(Math.max(0, Number(payoutFeeINR) || 0));

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalHostWithdrawnINR: {
            $round: [{ $add: [{ $ifNull: ["$totalHostWithdrawnINR", 0] }, amt] }, 2],
          },
          totalPayoutFeesINR: {
            $round: [{ $add: [{ $ifNull: ["$totalPayoutFeesINR", 0] }, fee] }, 2],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Records an admin-authorized offline/manual paid coin deposit so totalNetDepositsINR stays reconciled
 * with client wallet liabilities.
 */
export async function recordManualOfflineDepositInLedger(netAmountINR = 0) {
  const net = round2(Math.max(0, Number(netAmountINR) || 0));
  if (net <= 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalGrossDepositsINR: {
            $round: [{ $add: [{ $ifNull: ["$totalGrossDepositsINR", 0] }, net] }, 2],
          },
          totalNetDepositsINR: {
            $round: [{ $add: [{ $ifNull: ["$totalNetDepositsINR", 0] }, net] }, 2],
          },
          totalManualOfflineDepositsINR: {
            $round: [{ $add: [{ $ifNull: ["$totalManualOfflineDepositsINR", 0] }, net] }, 2],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Records post-spend Cashfree settlement fee variance (when actual fee differed from estimate
 * after user had already spent some or all coins) so ledger & bank stay reconciled.
 * Positive varianceDeltaINR = actual fee was higher than estimated (reduces Admin withdrawable).
 * Negative varianceDeltaINR = actual fee was lower than estimated (increases Admin withdrawable).
 */
export async function recordSettlementVarianceInLedger(varianceDeltaINR = 0) {
  const delta = round2(Number(varianceDeltaINR) || 0);
  if (delta === 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          settlementVarianceINR: {
            $round: [{ $add: [{ $ifNull: ["$settlementVarianceINR", 0] }, delta] }, 2],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Records unrecovered refund loss when a Cashfree refund succeeds after the user already spent coins.
 */
export async function recordUnrecoveredRefundInLedger(unrecoveredINR = 0) {
  const amt = round2(Math.max(0, Number(unrecoveredINR) || 0));
  if (amt <= 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          unrecoveredRefundsINR: {
            $round: [{ $add: [{ $ifNull: ["$unrecoveredRefundsINR", 0] }, amt] }, 2],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Reverses a previously completed Host payout in PlatformLedger when Cashfree sends TRANSFER_REVERSED.
 */
export async function reverseCompletedHostPayoutInLedger(amountINR = 0) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  if (amt <= 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalHostWithdrawnINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$totalHostWithdrawnINR", 0] }, amt] }, 2] },
            ],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Reverses a previously completed Admin withdrawal in PlatformLedger when Cashfree sends TRANSFER_REVERSED.
 */
export async function reverseCompletedAdminWithdrawalInLedger(amountINR = 0) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  if (amt <= 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalAdminWithdrawnINR: {
            $max: [
              0,
              { $round: [{ $subtract: [{ $ifNull: ["$totalAdminWithdrawnINR", 0] }, amt] }, 2] },
            ],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

/**
 * Updates or clears the Cashfree Payouts low-liquidity alert banner for Admin.
 */
export async function setPayoutLiquidityAlert({
  active = false,
  message = "",
  payoutId = null,
  amountINR = 0,
} = {}) {
  const now = new Date();
  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    {
      $set: {
        payoutLiquidityAlert: {
          active: Boolean(active),
          message: active ? String(message || "Cashfree Payouts wallet balance is low.").slice(0, 400) : "",
          payoutId: active && payoutId ? String(payoutId) : null,
          amountINR: active ? round2(Math.max(0, Number(amountINR) || 0)) : 0,
          triggeredAt: active ? now : null,
          updatedAt: now,
        },
      },
    },
    { upsert: true, new: true }
  );
}

export default PlatformLedger;
