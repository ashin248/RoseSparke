import mongoose from "mongoose";
import { Reward } from "../models/Reward.js";
import { User } from "../models/User.js";
import {
  getMainLedger,
  reserveRewardFundINR,
  refundRewardFundINR,
} from "../models/PlatformLedger.js";
import { COIN_TO_INR_RATIO, round2 } from "../config/pricing.js";

export const getRewards = async (req, res, next) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const rewards = await Reward.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(100);

    const unscratchedCount = rewards.filter((r) => !r.isScratched).length;
    const totalWonCoins = rewards
      .filter((r) => r.isScratched && !r.isBetterLuck)
      .reduce((sum, r) => sum + (Number(r.coinsWon) || 0), 0);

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

    const { rewardId } = req.params;
    if (!mongoose.isValidObjectId(rewardId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid reward ID.",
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

      const freshUser = await User.findById(req.user._id).select("coinBalance").lean();
      return res.json({
        success: true,
        alreadyClaimed: true,
        reward: existing,
        coinsAdded: 0,
        newBalance: freshUser?.coinBalance ?? req.user.coinBalance ?? 0,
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
      updatedUser = await User.findByIdAndUpdate(
        req.user._id,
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

      if (!updatedUser) {
        await refundRewardFundINR(inrTransferred);
        return res.status(404).json({
          success: false,
          message: "User account not found.",
        });
      }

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
      updatedUser = await User.findById(req.user._id).select("coinBalance").lean();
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
