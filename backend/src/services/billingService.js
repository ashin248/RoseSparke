import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { Reward } from "../models/Reward.js";
import { getMainLedger, creditLedgerFromCall } from "../models/PlatformLedger.js";
import {
  COIN_TO_INR_RATIO,
  calculateCombinedCallSplit,
  round2,
} from "../config/pricing.js";

const MAX_CAS_RETRIES = 6;

/**
 * Atomically deducts coins and proportional Net INR from User wallet using optimistic
 * compare-and-swap retries to prevent concurrent balance race conditions & float dust.
 *
 * Tracks Paid vs Reward buckets cleanly:
 * - Reward coins (`rewardCoinBalance` / `rewardNetValueINR`) are consumed FIRST so
 *   call settlement applies the exact 3:2 split (60% Host / 40% Admin / 0% Rewards, NO loop).
 * - Paid coins (`coinBalance - rewardCoinBalance` / `walletNetValueINR - rewardNetValueINR`)
 *   are consumed next so call settlement applies the exact 70% Host / 25% Admin / 5% Rewards split.
 */
export async function deductUserCoinsAndNetValue(
  userId,
  coinsRequired,
  { allowPartial = false } = {}
) {
  const emptyFail = (extra = {}) => ({
    ok: false,
    notFound: false,
    insufficientBalance: false,
    coinsDeducted: 0,
    paidCoinsDeducted: 0,
    rewardCoinsDeducted: 0,
    netSpentINR: 0,
    paidNetSpentINR: 0,
    rewardNetSpentINR: 0,
    currentBalance: 0,
    remainingRewardCoins: 0,
    remainingNetINR: 0,
    remainingRewardNetINR: 0,
    ...extra,
  });

  if (!userId || !mongoose.isValidObjectId(userId)) {
    return emptyFail({ notFound: true });
  }

  const targetCoins = Math.max(0, Math.round(Number(coinsRequired) || 0));

  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
    const user = await User.findById(userId).select(
      "_id coinBalance walletNetValueINR rewardCoinBalance rewardNetValueINR isWalletFrozen isBanned isDeleted"
    );
    if (!user) {
      return emptyFail({ notFound: true });
    }

    const curCoins = Math.max(0, Number(user.coinBalance) || 0);
    const curTotalNet = round2(Math.max(0, Number(user.walletNetValueINR) || 0));
    const curRewardCoins = Math.min(curCoins, Math.max(0, Number(user.rewardCoinBalance) || 0));
    const curRewardNet = round2(
      Math.min(curTotalNet, Math.max(0, Number(user.rewardNetValueINR) || 0))
    );
    const curPaidCoins = Math.max(0, curCoins - curRewardCoins);
    const curPaidNet = round2(Math.max(0, curTotalNet - curRewardNet));

    if (user.isWalletFrozen || user.isBanned || user.isDeleted) {
      return emptyFail({
        blocked: true,
        reason: user.isWalletFrozen ? "wallet_frozen" : "account_restricted",
        currentBalance: curCoins,
        remainingRewardCoins: curRewardCoins,
        remainingNetINR: curTotalNet,
        remainingRewardNetINR: curRewardNet,
      });
    }

    if (!allowPartial && curCoins < targetCoins) {
      return emptyFail({
        insufficientBalance: true,
        currentBalance: curCoins,
        remainingRewardCoins: curRewardCoins,
        remainingNetINR: curTotalNet,
        remainingRewardNetINR: curRewardNet,
      });
    }

    const actualCoins = allowPartial ? Math.min(curCoins, targetCoins) : targetCoins;
    if (actualCoins <= 0) {
      return {
        ok: true,
        notFound: false,
        insufficientBalance: false,
        coinsDeducted: 0,
        paidCoinsDeducted: 0,
        rewardCoinsDeducted: 0,
        netSpentINR: 0,
        paidNetSpentINR: 0,
        rewardNetSpentINR: 0,
        currentBalance: curCoins,
        remainingRewardCoins: curRewardCoins,
        remainingNetINR: curTotalNet,
        remainingRewardNetINR: curRewardNet,
      };
    }

    // 1. Spend Reward Coins first (3:2 split: 60% Host / 40% Admin / 0% Rewards)
    const rewardCoinsDeducted = Math.min(actualCoins, curRewardCoins);
    let rewardNetSpentINR = 0;
    let nextRewardCoins = curRewardCoins;
    let nextRewardNet = curRewardNet;

    if (rewardCoinsDeducted > 0) {
      if (rewardCoinsDeducted >= curRewardCoins) {
        rewardNetSpentINR = curRewardNet;
        nextRewardCoins = 0;
        nextRewardNet = 0;
      } else {
        rewardNetSpentINR = Math.min(
          curRewardNet,
          round2((rewardCoinsDeducted / curRewardCoins) * curRewardNet)
        );
        nextRewardCoins = curRewardCoins - rewardCoinsDeducted;
        nextRewardNet = round2(Math.max(0, curRewardNet - rewardNetSpentINR));
      }
    }

    // 2. Spend Paid Coins next (70% Host / 25% Admin / 5% Rewards)
    const paidCoinsDeducted = actualCoins - rewardCoinsDeducted;
    let paidNetSpentINR = 0;
    let nextPaidNet = curPaidNet;

    if (paidCoinsDeducted > 0) {
      if (paidCoinsDeducted >= curPaidCoins) {
        paidNetSpentINR = curPaidNet;
        nextPaidNet = 0;
      } else {
        paidNetSpentINR = Math.min(
          curPaidNet,
          round2((paidCoinsDeducted / curPaidCoins) * curPaidNet)
        );
        nextPaidNet = round2(Math.max(0, curPaidNet - paidNetSpentINR));
      }
    }

    const nextCoins = Math.max(0, curCoins - actualCoins);
    if (nextCoins === 0) {
      nextRewardCoins = 0;
      nextRewardNet = 0;
      nextPaidNet = 0;
    }

    const netSpentINR = round2(paidNetSpentINR + rewardNetSpentINR);
    const nextTotalNet = round2(nextPaidNet + nextRewardNet);

    const buildNullableZeroCondition = (field, rawVal) =>
      rawVal === undefined || rawVal === null
        ? {
            $or: [
              { [field]: 0 },
              { [field]: { $exists: false } },
              { [field]: null },
            ],
          }
        : { [field]: rawVal };

    const casFilter = {
      $and: [
        { _id: user._id, coinBalance: user.coinBalance },
        buildNullableZeroCondition("walletNetValueINR", user.walletNetValueINR),
        buildNullableZeroCondition("rewardCoinBalance", user.rewardCoinBalance),
        buildNullableZeroCondition("rewardNetValueINR", user.rewardNetValueINR),
      ],
    };

    const updated = await User.findOneAndUpdate(
      casFilter,
      {
        $set: {
          coinBalance: nextCoins,
          walletNetValueINR: nextTotalNet,
          rewardCoinBalance: nextRewardCoins,
          rewardNetValueINR: nextRewardNet,
          lastActive: new Date(),
        },
      },
      { new: true }
    );

    if (updated) {
      return {
        ok: true,
        notFound: false,
        insufficientBalance: false,
        coinsDeducted: actualCoins,
        paidCoinsDeducted,
        rewardCoinsDeducted,
        netSpentINR,
        paidNetSpentINR,
        rewardNetSpentINR,
        currentBalance: updated.coinBalance,
        remainingRewardCoins: updated.rewardCoinBalance || 0,
        remainingNetINR: updated.walletNetValueINR || 0,
        remainingRewardNetINR: updated.rewardNetValueINR || 0,
      };
    }
  }

  throw new Error(
    `Failed to atomically deduct wallet balance for user ${userId} after ${MAX_CAS_RETRIES} retries.`
  );
}

/**
 * Generates at most one backend-authoritative Scratch Card reward per qualifying call,
 * strictly capped by PlatformLedger.rewardFundAvailableINR and call coin spend.
 */
export async function createCappedCallReward({
  userId,
  callId,
  hostName = "Host",
  billedMinutes = 1,
  billedSeconds = null,
  coinsDeducted = null,
}) {
  const effectiveSeconds =
    billedSeconds !== null && billedSeconds !== undefined
      ? Number(billedSeconds) || 0
      : Math.round((Number(billedMinutes) || 0) * 60);

  // Require at least 60 seconds (or 1 billed minute) to prevent short-call reward farming
  if (!userId || !mongoose.isValidObjectId(userId) || effectiveSeconds < 60) {
    return null;
  }

  const ledger = await getMainLedger();
  const availableINR = round2(Math.max(0, Number(ledger?.rewardFundAvailableINR) || 0));

  const minutes = Math.max(1, effectiveSeconds / 60);
  let candidates = [5, 8, 10];
  if (minutes >= 10) {
    candidates = [10, 15, 20];
  } else if (minutes >= 5) {
    candidates = [8, 10, 15];
  }

  const maxCoinsBySpend =
    coinsDeducted !== null && coinsDeducted !== undefined && Number(coinsDeducted) > 0
      ? Math.max(1, Math.floor(Number(coinsDeducted) * 0.25))
      : Infinity;

  let affordable = candidates.filter(
    (coins) =>
      coins <= maxCoinsBySpend && round2(coins * COIN_TO_INR_RATIO) <= availableINR
  );
  if (
    affordable.length === 0 &&
    5 <= maxCoinsBySpend &&
    round2(5 * COIN_TO_INR_RATIO) <= availableINR
  ) {
    affordable = [5];
  }

  let coinsWon = 0;
  let inrValue = 0;
  let isBetterLuck = true;

  if (affordable.length > 0) {
    coinsWon = affordable[Math.floor(Math.random() * affordable.length)];
    inrValue = Math.min(availableINR, round2(coinsWon * COIN_TO_INR_RATIO));
    isBetterLuck = false;
  }

  try {
    return await Reward.create({
      userId,
      callId: callId ? String(callId) : null,
      title: "Call Reward Card",
      subtitle: `Earned from call with ${hostName || "Host"}`,
      hostName: hostName || "Host",
      coinsWon,
      inrValue,
      isBetterLuck,
      isScratched: false,
      theme: "purple",
      type: "coins",
    });
  } catch (err) {
    if (err?.code === 11000) {
      return null;
    }
    throw err;
  }
}

/**
 * Atomically settles a call transaction exactly once using `isSettled: { $ne: true } -> true`.
 * Applies:
 * - Paid Net INR: 70% Host / 25% Admin / 5% Rewards
 * - Reward Net INR: 60% Host / 40% Admin / 0% Rewards (3:2 ratio, ZERO feedback loop)
 * Credits Host earnings, updates PlatformLedger, issues at most one capped Reward,
 * and emits `call:settled` via Socket.IO with exact server numbers.
 */
export async function settleCallAtomically({
  callId,
  callerUser = null,
  callerId = null,
  callerName = "Client",
  host = null,
  hostId = null,
  hostName = "Host",
  callType = "audio",
  durationSeconds = 0,
  billedSeconds = null,
  billedMinutes = null,
  billingMode = "per-second",
  coinsDeducted = 0,
  paidCoinsDeducted = null,
  rewardCoinsDeducted = null,
  netSpentINR = 0,
  paidNetSpentINR = null,
  rewardNetSpentINR = null,
  status = "completed",
  settledBy = "socket",
  io = null,
  emitCallerIds = [],
}) {
  const normalizedCallType = ["video", "videocall"].includes(
    String(callType || "").trim().toLowerCase()
  )
    ? "video"
    : "audio";

  const finalCoins = Math.max(0, Math.round(Number(coinsDeducted) || 0));
  const finalDuration = Math.max(0, Math.round(Number(durationSeconds) || 0));
  const finalBilledSeconds =
    billedSeconds !== null && billedSeconds !== undefined
      ? Math.max(0, Math.round(Number(billedSeconds) || 0))
      : finalDuration;
  const finalMinutes =
    billedMinutes !== null && billedMinutes !== undefined
      ? Math.max(0, Number(Number(billedMinutes).toFixed(2)) || 0)
      : Number((finalBilledSeconds / 60).toFixed(2));

  const hasExplicitBuckets =
    (paidNetSpentINR !== null && paidNetSpentINR !== undefined) ||
    (rewardNetSpentINR !== null && rewardNetSpentINR !== undefined);

  const effectivePaidNet = hasExplicitBuckets
    ? round2(Math.max(0, Number(paidNetSpentINR) || 0))
    : round2(Math.max(0, Number(netSpentINR) || 0));
  const effectiveRewardNet = hasExplicitBuckets
    ? round2(Math.max(0, Number(rewardNetSpentINR) || 0))
    : 0;

  const effectiveRewardCoins =
    rewardCoinsDeducted !== null && rewardCoinsDeducted !== undefined
      ? Math.max(0, Math.round(Number(rewardCoinsDeducted) || 0))
      : 0;
  const effectivePaidCoins =
    paidCoinsDeducted !== null && paidCoinsDeducted !== undefined
      ? Math.max(0, Math.round(Number(paidCoinsDeducted) || 0))
      : Math.max(0, finalCoins - effectiveRewardCoins);

  const split = calculateCombinedCallSplit({
    paidNetSpentINR: effectivePaidNet,
    rewardNetSpentINR: effectiveRewardNet,
  });

  const effectiveCoinRateINR =
    finalCoins > 0 ? Number((split.netSpentINR / finalCoins).toFixed(6)) : 0;

  const resolvedCallerId = callerUser?._id
    ? String(callerUser._id)
    : String(callerId || "client");
  const resolvedCallerName =
    callerUser?.nickname || callerUser?.name || callerName || "Client";
  const resolvedHostId = host?._id ? String(host._id) : String(hostId || "host");
  const resolvedHostName = host?.name || hostName || "Host";

  const now = new Date();
  const setFields = {
    callerId: resolvedCallerId,
    callerName: resolvedCallerName,
    hostId: resolvedHostId,
    hostName: resolvedHostName,
    callType: normalizedCallType,
    durationSeconds: finalDuration,
    billedSeconds: finalBilledSeconds,
    billedMinutes: finalMinutes,
    billingMode,
    coinsDeducted: finalCoins,
    paidCoinsDeducted: effectivePaidCoins,
    rewardCoinsDeducted: effectiveRewardCoins,
    paidNetBilledRupees: split.paidNetSpentINR,
    rewardNetBilledRupees: split.rewardNetSpentINR,
    netBilledRupees: split.netSpentINR,
    totalBilledRupees: split.netSpentINR,
    effectiveCoinRateINR,
    hostEarningsRupees: split.hostEarningsRupees,
    adminCommissionRupees: split.adminCommissionRupees,
    rewardsRupees: split.rewardsRupees,
    gatewayRupees: 0,
    status,
    isSettled: true,
    settledAt: now,
    settledBy,
    endTime: now,
    lastHeartbeat: now,
  };

  let settledTx = await CallTransaction.findOneAndUpdate(
    { callId, isSettled: { $ne: true } },
    { $set: setFields },
    { new: true }
  );

  if (!settledTx) {
    const existing = await CallTransaction.findOne({ callId });
    if (existing) {
      return {
        settled: false,
        alreadySettled: true,
        transaction: existing,
        split: {
          paidNetSpentINR: existing.paidNetBilledRupees ?? existing.netBilledRupees ?? 0,
          rewardNetSpentINR: existing.rewardNetBilledRupees ?? 0,
          netSpentINR: existing.netBilledRupees ?? existing.totalBilledRupees ?? 0,
          hostEarningsRupees: existing.hostEarningsRupees ?? 0,
          adminCommissionRupees: existing.adminCommissionRupees ?? 0,
          rewardsRupees: existing.rewardsRupees ?? 0,
          gatewayRupees: existing.gatewayRupees ?? 0,
        },
        reward: null,
      };
    }

    try {
      settledTx = await CallTransaction.create({
        callId,
        ...setFields,
        startTime: now,
      });
    } catch (createErr) {
      if (createErr?.code === 11000) {
        const raceDoc = await CallTransaction.findOne({ callId });
        return {
          settled: false,
          alreadySettled: true,
          transaction: raceDoc,
          split: {
            paidNetSpentINR: raceDoc?.paidNetBilledRupees ?? raceDoc?.netBilledRupees ?? 0,
            rewardNetSpentINR: raceDoc?.rewardNetBilledRupees ?? 0,
            netSpentINR: raceDoc?.netBilledRupees ?? raceDoc?.totalBilledRupees ?? 0,
            hostEarningsRupees: raceDoc?.hostEarningsRupees ?? 0,
            adminCommissionRupees: raceDoc?.adminCommissionRupees ?? 0,
            rewardsRupees: raceDoc?.rewardsRupees ?? 0,
            gatewayRupees: raceDoc?.gatewayRupees ?? 0,
          },
          reward: null,
        };
      }
      throw createErr;
    }
  }

  // Only reached when this execution won the atomic `isSettled` lock
  let hostWalletBalance = null;
  if (host?._id || mongoose.isValidObjectId(resolvedHostId)) {
    const targetHostId = host?._id || resolvedHostId;
    try {
      const updatedHost = await Host.findByIdAndUpdate(
        targetHostId,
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

      if (updatedHost) {
        hostWalletBalance = updatedHost.earningsPending;
      }

      if (io && updatedHost) {
        io.emit("host:status-changed", {
          userId: String(updatedHost._id),
          hostId: String(updatedHost._id),
          isBusy: false,
          online: updatedHost.online,
          isOnline: updatedHost.isOnline,
        });
      }
    } catch (hostErr) {
      console.error(`[Settle Call] Host credit error for ${resolvedHostId}:`, hostErr);
      throw hostErr;
    }
  }

  await creditLedgerFromCall({
    hostEarningsRupees: split.hostEarningsRupees,
    adminCommissionRupees: split.adminCommissionRupees,
    rewardsRupees: split.rewardsRupees,
  });

  let reward = null;
  // Issue reward card only for qualifying calls (>= 60 seconds talked) to prevent short-call reward farming
  if (finalBilledSeconds >= 60 && callerUser?._id && !settledTx.rewardIssued) {
    reward = await createCappedCallReward({
      userId: callerUser._id,
      callId,
      hostName: resolvedHostName,
      billedMinutes: finalMinutes,
      billedSeconds: finalBilledSeconds,
      coinsDeducted: finalCoins,
    }).catch((rwErr) => {
      console.error(`[Settle Call] Reward creation error for ${callId}:`, rwErr);
      return null;
    });

    await CallTransaction.updateOne(
      { _id: settledTx._id },
      { $set: { rewardIssued: true } }
    ).catch((err) => console.error("[Settle Call] rewardIssued flag error:", err.message));
    settledTx.rewardIssued = true;
  }

  let callerRemainingBalance = null;
  if (callerUser?._id) {
    const freshUser = await User.findById(callerUser._id).select("coinBalance").lean();
    callerRemainingBalance = freshUser?.coinBalance ?? callerUser.coinBalance ?? null;
  }

  if (io) {
    const settledPayload = {
      callId,
      durationSeconds: finalDuration,
      billedSeconds: finalBilledSeconds,
      billedMinutes: finalMinutes,
      billingMode,
      coinsDeducted: finalCoins,
      paidCoinsDeducted: effectivePaidCoins,
      rewardCoinsDeducted: effectiveRewardCoins,
      paidNetBilledRupees: split.paidNetSpentINR,
      rewardNetBilledRupees: split.rewardNetSpentINR,
      netBilledRupees: split.netSpentINR,
      hostEarningsRupees: split.hostEarningsRupees,
      adminCommissionRupees: split.adminCommissionRupees,
      rewardsRupees: split.rewardsRupees,
      callerRemainingBalance,
      hostWalletBalance,
      rewardCreated: Boolean(reward),
      reward,
    };

    const callerTargets = new Set(
      [resolvedCallerId, ...emitCallerIds].filter(Boolean).map((id) => String(id))
    );
    for (const targetId of callerTargets) {
      io.to(`user:${targetId}`).emit("call:settled", settledPayload);
    }
    if (resolvedHostId && resolvedHostId !== "host") {
      io.to(`user:${resolvedHostId}`).emit("call:settled", settledPayload);
    }
  }

  return {
    settled: true,
    alreadySettled: false,
    transaction: settledTx,
    split,
    reward,
    callerRemainingBalance,
    hostWalletBalance,
  };
}

export default {
  deductUserCoinsAndNetValue,
  createCappedCallReward,
  settleCallAtomically,
};
