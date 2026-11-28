import mongoose from "mongoose";
import { round2 } from "../config/pricing.js";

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

export const PlatformLedger = mongoose.model("PlatformLedger", platformLedgerSchema);

export function computeAdminWithdrawableINR(ledger) {
  const earned = Number(ledger?.totalAdminEarnedINR) || 0;
  const withdrawn = Number(ledger?.totalAdminWithdrawnINR) || 0;
  const pending = Number(ledger?.totalAdminPendingWithdrawINR) || 0;
  const payoutFees = Number(ledger?.totalPayoutFeesINR) || 0;
  return round2(Math.max(0, earned - withdrawn - pending - payoutFees));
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
 * Atomically reserves Admin withdrawable balance into totalAdminPendingWithdrawINR.
 * Returns null if insufficient withdrawable balance.
 */
export async function reserveAdminWithdrawalINR(amountINR) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  if (amt <= 0) return null;

  await getMainLedger();

  const withdrawableExpr = {
    $round: [
      {
        $subtract: [
          { $ifNull: ["$totalAdminEarnedINR", 0] },
          {
            $add: [
              { $ifNull: ["$totalAdminWithdrawnINR", 0] },
              { $ifNull: ["$totalAdminPendingWithdrawINR", 0] },
              { $ifNull: ["$totalPayoutFeesINR", 0] },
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
      $expr: { $gte: [withdrawableExpr, amt] },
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
        },
      },
    ],
    { new: true, updatePipeline: true }
  );
}

/**
 * Atomically settles a completed Admin withdrawal: moves amt from pending -> withdrawn
 * and records payoutFeeINR in totalPayoutFeesINR.
 */
export async function finalizeAdminWithdrawalINR(amountINR, payoutFeeINR = 0) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  const fee = round2(Math.max(0, Number(payoutFeeINR) || 0));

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
 * Atomically releases a failed/reversed/rejected Admin withdrawal reservation.
 */
export async function refundAdminWithdrawalINR(amountINR) {
  const amt = round2(Math.max(0, Number(amountINR) || 0));
  if (amt <= 0) return getMainLedger();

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
 * Atomically adds a payout transfer fee to PlatformLedger.totalPayoutFeesINR.
 */
export async function recordPayoutFeeInLedger(payoutFeeINR = 0) {
  const fee = round2(Math.max(0, Number(payoutFeeINR) || 0));
  if (fee <= 0) return getMainLedger();

  return PlatformLedger.findOneAndUpdate(
    { key: "main" },
    [
      {
        $set: {
          key: "main",
          totalPayoutFeesINR: {
            $round: [{ $add: [{ $ifNull: ["$totalPayoutFeesINR", 0] }, fee] }, 2],
          },
        },
      },
    ],
    { upsert: true, new: true, updatePipeline: true }
  );
}

export default PlatformLedger;
