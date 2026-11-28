import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { CallTransaction } from "../models/CallTransaction.js";
import { Reward } from "../models/Reward.js";
import { getMainLedger, creditLedgerFromCall } from "../models/PlatformLedger.js";
import {
  COIN_TO_INR_RATIO,
  calculateNetAmountSplit,
  round2,
} from "../config/pricing.js";

const MAX_CAS_RETRIES = 6;

/**
 * Atomically deducts coins and proportional Net INR from User.walletNetValueINR
 * using optimistic compare-and-swap retries to prevent concurrent balance race conditions
 * and floating-point dust.
 */
export async function deductUserCoinsAndNetValue(
  userId,
  coinsRequired,
  { allowPartial = false } = {}
) {
  if (!userId || !mongoose.isValidObjectId(userId)) {
    return {
      ok: false,
      notFound: true,
      insufficientBalance: false,
      coinsDeducted: 0,
      netSpentINR: 0,
      currentBalance: 0,
      remainingNetINR: 0,
    };
  }

  const targetCoins = Math.max(0, Number(coinsRequired) || 0);

  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
    const user = await User.findById(userId).select(
      "_id coinBalance walletNetValueINR isWalletFrozen isBanned isDeleted"
    );
    if (!user) {
      return {
        ok: false,
        notFound: true,
        insufficientBalance: false,
        coinsDeducted: 0,
        netSpentINR: 0,
        currentBalance: 0,
        remainingNetINR: 0,
      };
    }

    const curCoins = Math.max(0, Number(user.coinBalance) || 0);
    const curNet = round2(Math.max(0, Number(user.walletNetValueINR) || 0));

    if (user.isWalletFrozen || user.isBanned || user.isDeleted) {
      return {
        ok: false,
        notFound: false,
        insufficientBalance: false,
        blocked: true,
        reason: user.isWalletFrozen ? "wallet_frozen" : "account_restricted",
        coinsDeducted: 0,
        netSpentINR: 0,
        currentBalance: curCoins,
        remainingNetINR: curNet,
      };
    }

    if (!allowPartial && curCoins < targetCoins) {
      return {
        ok: false,
        insufficientBalance: true,
        coinsDeducted: 0,
        netSpentINR: 0,
        currentBalance: curCoins,
        remainingNetINR: curNet,
      };
    }

    const actualCoins = allowPartial ? Math.min(curCoins, targetCoins) : targetCoins;
    if (actualCoins <= 0) {
      return {
        ok: true,
        insufficientBalance: false,
        coinsDeducted: 0,
        netSpentINR: 0,
        currentBalance: curCoins,
        remainingNetINR: curNet,
      };
    }

    let netSpentINR = 0;
    let nextCoins = 0;
    let nextNet = 0;

    if (actualCoins >= curCoins) {
      netSpentINR = curNet;
      nextCoins = 0;
      nextNet = 0;
    } else {
      netSpentINR = Math.min(curNet, round2((actualCoins / curCoins) * curNet));
      nextCoins = curCoins - actualCoins;
      nextNet = round2(Math.max(0, curNet - netSpentINR));
    }

    const netCondition =
      user.walletNetValueINR === undefined || user.walletNetValueINR === null
        ? {
            $or: [
              { walletNetValueINR: 0 },
              { walletNetValueINR: { $exists: false } },
              { walletNetValueINR: null },
            ],
          }
        : { walletNetValueINR: user.walletNetValueINR };

    const updated = await User.findOneAndUpdate(
      {
        _id: user._id,
        coinBalance: user.coinBalance,
        ...netCondition,
      },
      {
        $set: {
          coinBalance: nextCoins,
          walletNetValueINR: nextNet,
          lastActive: new Date(),
        },
      },
      { new: true }
    );

    if (updated) {
      return {
        ok: true,
        insufficientBalance: false,
        coinsDeducted: actualCoins,
        netSpentINR,
        currentBalance: updated.coinBalance,
        remainingNetINR: updated.walletNetValueINR,
      };
    }
  }

  throw new Error(`Failed to atomically deduct wallet balance for user ${userId} after ${MAX_CAS_RETRIES} retries.`);
}

/**
 * Generates at most one backend-authoritative Scratch Card reward per call,
 * strictly capped by PlatformLedger.rewardFundAvailableINR.
 */
export async function createCappedCallReward({
  userId,
  callId,
  hostName = "Host",
  billedMinutes = 1,
}) {
  if (!userId || !mongoose.isValidObjectId(userId) || Number(billedMinutes) < 1) {
    return null;
  }

  const ledger = await getMainLedger();
  const availableINR = round2(Math.max(0, Number(ledger?.rewardFundAvailableINR) || 0));

  const minutes = Math.max(1, Number(billedMinutes) || 1);
  let candidates = [5, 8, 10];
  if (minutes >= 10) {
    candidates = [10, 15, 20];
  } else if (minutes >= 5) {
    candidates = [8, 10, 15];
  }

  let affordable = candidates.filter((coins) => round2(coins * COIN_TO_INR_RATIO) <= availableINR);
  if (affordable.length === 0 && round2(5 * COIN_TO_INR_RATIO) <= availableINR) {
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
 * Credits Host earnings, updates PlatformLedger, issues at most one capped Reward,
 * and emits `call:settled` via Socket.IO.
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
  billedMinutes = 0,
  coinsDeducted = 0,
  netSpentINR = 0,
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

  const finalCoins = Math.max(0, Number(coinsDeducted) || 0);
  const finalMinutes = Math.max(0, Number(billedMinutes) || 0);
  const finalDuration = Math.max(0, Number(durationSeconds) || 0);
  const split = calculateNetAmountSplit(netSpentINR);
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
    billedMinutes: finalMinutes,
    coinsDeducted: finalCoins,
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
  if (host?._id || mongoose.isValidObjectId(resolvedHostId)) {
    const targetHostId = host?._id || resolvedHostId;
    try {
      const updatedHost = await Host.findByIdAndUpdate(
        targetHostId,
        {
          $set: { isBusy: false, currentCallWith: null },
          $inc: {
            earningsTotal: split.hostEarningsRupees,
            earningsPending: split.hostEarningsRupees,
          },
        },
        { new: true }
      );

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
  if (finalMinutes >= 1 && callerUser?._id && !settledTx.rewardIssued) {
    reward = await createCappedCallReward({
      userId: callerUser._id,
      callId,
      hostName: resolvedHostName,
      billedMinutes: finalMinutes,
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
      billedMinutes: finalMinutes,
      coinsDeducted: finalCoins,
      netBilledRupees: split.netSpentINR,
      hostEarningsRupees: split.hostEarningsRupees,
      adminCommissionRupees: split.adminCommissionRupees,
      rewardsRupees: split.rewardsRupees,
      callerRemainingBalance,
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
  };
}

export default {
  deductUserCoinsAndNetValue,
  createCappedCallReward,
  settleCallAtomically,
};
