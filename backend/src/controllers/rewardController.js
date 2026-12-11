import mongoose from "mongoose";
import { Reward } from "../models/Reward.js";
import { User } from "../models/User.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  getMainLedger,
  reserveRewardFundINR,
  refundRewardFundINR,
} from "../models/PlatformLedger.js";
import { COIN_TO_INR_RATIO, round2 } from "../config/pricing.js";

const serializeRewardForClient = (rewardDoc) => {
  const obj = typeof rewardDoc?.toJSON === "function" ? rewardDoc.toJSON() : { ...rewardDoc };
  if (!obj.isScratched) {
    // Never reveal unscratched scratch-card outcomes in API JSON prior to claiming
    obj.coinsWon = null;
    obj.inrValue = null;
    obj.isBetterLuck = null;
  }
  return obj;
};

export const getRewards = async (req, res, next) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }
    if (req.userRole && req.userRole !== "client") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Rewards are available to client accounts only.",
      });
    }

    const [rewardsDocs, unscratchedCount, wonAgg] = await Promise.all([
      Reward.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100),
      Reward.countDocuments({ userId: req.user._id, isScratched: false }),
      Reward.aggregate([
        {
          $match: {
            userId: new mongoose.Types.ObjectId(String(req.user._id)),
            isScratched: true,
            isBetterLuck: { $ne: true },
          },
        },
        {
          $group: {
            _id: null,
            totalWonCoins: { $sum: { $ifNull: ["$coinsWon", 0] } },
          },
        },
      ]),
    ]);

    const rewards = rewardsDocs.map(serializeRewardForClient);
    const totalWonCoins = Number(wonAgg?.[0]?.totalWonCoins) || 0;

    return res.json({
      success: true,
      rewards,
      unscratchedCount,
      totalWonCoins,
    });
  } catch (error) {
    next(error);
  }
};

export const claimReward = async (req, res, next) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }
    if (req.userRole && req.userRole !== "client") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Rewards can only be claimed by client accounts.",
      });
    }

    const { rewardId } = req.params;
    if (!mongoose.isValidObjectId(rewardId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid reward ID.",
      });
    }

    // Verify fresh DB account status before touching reward state or PlatformLedger
    const callerAccount = await User.findById(req.user._id)
      .select("coinBalance isWalletFrozen isBanned isDeleted banReason")
      .lean();
    if (!callerAccount) {
      return res.status(404).json({
        success: false,
        message: "User account not found.",
      });
    }
    if (callerAccount.isBanned || callerAccount.isDeleted) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_SUSPENDED",
        message: "Account is suspended and cannot claim rewards.",
      });
    }
    if (callerAccount.isWalletFrozen) {
      return res.status(403).json({
        success: false,
        code: "WALLET_FROZEN",
        message: "Your wallet is currently frozen. Rewards cannot be claimed at this time.",
      });
    }

    const now = new Date();
    const claimed = await Reward.findOneAndUpdate(
      { _id: rewardId, userId: req.user._id, isScratched: false },
      { $set: { isScratched: true, scratchedAt: now } },
      { new: true }
    );

    if (!claimed) {
      const existing = await Reward.findOne({ _id: rewardId, userId: req.user._id });
      if (!existing) {
        return res.status(404).json({
          success: false,
          message: "Reward card not found.",
        });
      }

      return res.json({
        success: true,
        alreadyClaimed: true,
        reward: existing,
        coinsAdded: 0,
        newBalance: callerAccount.coinBalance ?? req.user.coinBalance ?? 0,
      });
    }

    let coinsAdded = 0;
    let inrTransferred = 0;
    let finalReward = claimed;

    if (!claimed.isBetterLuck && Number(claimed.coinsWon) > 0) {
      const targetINR = round2(
        Number(claimed.inrValue) > 0
          ? Number(claimed.inrValue)
          : Number(claimed.coinsWon) * COIN_TO_INR_RATIO
      );

      let reserved = targetINR > 0 ? await reserveRewardFundINR(targetINR) : null;

      if (reserved) {
        coinsAdded = Number(claimed.coinsWon);
        inrTransferred = targetINR;
      } else {
        // Fund was depleted concurrently; attempt to cap to remaining available fund
        const ledger = await getMainLedger();
        const availINR = round2(Math.max(0, Number(ledger?.rewardFundAvailableINR) || 0));
        const cappedCoins = Math.min(
          Number(claimed.coinsWon),
          Math.floor(availINR / COIN_TO_INR_RATIO)
        );
        const cappedINR = round2(cappedCoins * COIN_TO_INR_RATIO);

        if (cappedCoins >= 1 && cappedINR > 0 && cappedINR <= availINR) {
          reserved = await reserveRewardFundINR(cappedINR);
          if (reserved) {
            coinsAdded = cappedCoins;
            inrTransferred = cappedINR;
            finalReward = await Reward.findByIdAndUpdate(
              claimed._id,
              {
                $set: {
                  coinsWon: cappedCoins,
                  inrValue: cappedINR,
                  isBetterLuck: false,
                },
              },
              { new: true }
            );
          }
        }

        if (!reserved) {
          finalReward = await Reward.findByIdAndUpdate(
            claimed._id,
            {
              $set: {
                coinsWon: 0,
                inrValue: 0,
                isBetterLuck: true,
              },
            },
            { new: true }
          );
        }
      }
    }

    let updatedUser = null;
    if (coinsAdded > 0) {
      const safeInrTransferred = round2(Math.max(0, Number(inrTransferred) || 0));
      try {
        updatedUser = await User.findOneAndUpdate(
          {
            _id: req.user._id,
            isWalletFrozen: { $ne: true },
            isBanned: { $ne: true },
            isDeleted: { $ne: true },
          },
          [
            {
              $set: {
                coinBalance: { $add: [{ $ifNull: ["$coinBalance", 0] }, coinsAdded] },
                walletNetValueINR: {
                  $round: [
                    { $add: [{ $ifNull: ["$walletNetValueINR", 0] }, safeInrTransferred] },
                    2,
                  ],
                },
                rewardCoinBalance: {
                  $add: [{ $ifNull: ["$rewardCoinBalance", 0] }, coinsAdded],
                },
                rewardNetValueINR: {
                  $round: [
                    { $add: [{ $ifNull: ["$rewardNetValueINR", 0] }, safeInrTransferred] },
                    2,
                  ],
                },
                lastActive: new Date(),
              },
            },
          ],
          { new: true, updatePipeline: true }
        );
      } catch (creditErr) {
        // Roll back both PlatformLedger reward reservation AND scratch card state on DB error
        await refundRewardFundINR(safeInrTransferred).catch((e) =>
          console.error("[Reward Rollback Error] refundRewardFundINR:", e?.message)
        );
        await Reward.findByIdAndUpdate(claimed._id, {
          $set: { isScratched: false, scratchedAt: null },
        }).catch((e) =>
          console.error("[Reward Rollback Error] reset Reward:", e?.message)
        );
        throw creditErr;
      }

      if (!updatedUser) {
        await refundRewardFundINR(safeInrTransferred).catch(() => {});
        await Reward.findByIdAndUpdate(claimed._id, {
          $set: { isScratched: false, scratchedAt: null },
        }).catch(() => {});
        return res.status(403).json({
          success: false,
          message: "Wallet is unavailable or frozen; reward claim could not be completed.",
        });
      }

      await AuditLog.create({
        userId: String(updatedUser._id),
        userRole: "client",
        action: "REWARD_CLAIMED",
        ipAddress: req.ip || req.socket?.remoteAddress || "unknown",
        userAgent: req.headers?.["user-agent"] || "Unknown Device",
        details: {
          rewardId: String(finalReward._id),
          callId: finalReward.callId || null,
          coinsAdded,
          inrValue: safeInrTransferred,
          newBalance: updatedUser.coinBalance,
        },
      }).catch((err) => console.error("[AuditLog Error] reward claim:", err.message));

      const io = req.app?.get?.("io");
      if (io) {
        io.to(`user:${updatedUser._id}`).emit("wallet:balance-updated", {
          coinBalance: updatedUser.coinBalance,
          coinsAdded,
          rewardId: String(finalReward._id),
          source: "reward",
        });
      }
    } else {
      updatedUser = callerAccount;
    }

    return res.json({
      success: true,
      alreadyClaimed: false,
      reward: finalReward,
      coinsAdded,
      newBalance: updatedUser?.coinBalance ?? req.user.coinBalance ?? 0,
    });
  } catch (error) {
    next(error);
  }
};

export default {
  getRewards,
  claimReward,
};
