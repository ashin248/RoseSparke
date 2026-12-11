import mongoose from "mongoose";

const callTransactionSchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    callerId: {
      type: String,
      required: true,
      index: true,
    },
    callerName: {
      type: String,
      default: "Client",
    },
    hostId: {
      type: String,
      required: true,
      index: true,
    },
    hostName: {
      type: String,
      default: "Host",
    },
    callType: {
      type: String,
      enum: ["audio", "video", "voice"],
      required: true,
    },
    durationSeconds: {
      type: Number,
      required: true,
      default: 0,
    },
    billedSeconds: {
      type: Number,
      default: 0,
    },
    billedMinutes: {
      type: Number,
      required: true,
      default: 0,
    },
    billingMode: {
      type: String,
      enum: ["per-second", "per-minute"],
      default: "per-second",
    },
    coinsDeducted: {
      type: Number,
      required: true,
      default: 0,
    },
    paidCoinsDeducted: {
      type: Number,
      default: 0,
    },
    rewardCoinsDeducted: {
      type: Number,
      default: 0,
    },
    paidNetBilledRupees: {
      type: Number,
      default: 0,
    },
    rewardNetBilledRupees: {
      type: Number,
      default: 0,
    },
    totalBilledRupees: {
      type: Number,
      required: true,
      default: 0,
    },
    hostEarningsRupees: {
      type: Number,
      required: true,
      default: 0,
    },
    adminCommissionRupees: {
      type: Number,
      required: true,
      default: 0,
    },
    rewardsRupees: {
      type: Number,
      required: true,
      default: 0,
    },
    gatewayRupees: {
      type: Number,
      default: 0,
    },
    isSettled: {
      type: Boolean,
      default: false,
      index: true,
    },
    hostCredited: {
      type: Boolean,
      default: false,
    },
    ledgerCredited: {
      type: Boolean,
      default: false,
    },
    settledAt: {
      type: Date,
      default: null,
    },
    settledBy: {
      type: String,
      enum: ["socket", "rest", "recovery", null],
      default: null,
    },
    netBilledRupees: {
      type: Number,
      default: 0,
    },
    effectiveCoinRateINR: {
      type: Number,
      default: 0,
    },
    rewardIssued: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["in-progress", "completed", "missed", "rejected", "interrupted"],
      default: "completed",
    },
    serverInstanceId: {
      type: String,
      default: null,
      index: true,
    },
    lastHeartbeat: {
      type: Date,
      default: Date.now,
      index: true,
    },
    startTime: {
      type: Date,
      default: Date.now,
    },
    endTime: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// High-performance compound indexes for host earnings, caller history, and admin reporting
callTransactionSchema.index({ createdAt: -1 });
callTransactionSchema.index({ hostId: 1, createdAt: -1 });
callTransactionSchema.index({ callerId: 1, createdAt: -1 });
callTransactionSchema.index({ status: 1, createdAt: -1 });
callTransactionSchema.index({ status: 1, lastHeartbeat: 1 });
callTransactionSchema.index({ status: 1, serverInstanceId: 1 });
callTransactionSchema.index({ status: 1, isSettled: 1, createdAt: -1 });

callTransactionSchema.virtual("rewardFundRupees").get(function () {
  return this.rewardsRupees || 0;
});
callTransactionSchema.virtual("cashfreeFeeRupees").get(function () {
  return this.gatewayRupees || 0;
});

callTransactionSchema.set("toJSON", { virtuals: true });
callTransactionSchema.set("toObject", { virtuals: true });

export const CallTransaction = mongoose.model(
  "CallTransaction",
  callTransactionSchema
);
export default CallTransaction;
