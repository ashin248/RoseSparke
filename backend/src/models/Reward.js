import mongoose from "mongoose";

const rewardSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    callId: {
      type: String,
      default: null,
      index: true,
    },
    title: {
      type: String,
      default: "Call Reward Card",
    },
    subtitle: {
      type: String,
      default: "Earned from call with host",
    },
    hostName: {
      type: String,
      default: "Host",
    },
    coinsWon: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    inrValue: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    isBetterLuck: {
      type: Boolean,
      default: false,
    },
    isScratched: {
      type: Boolean,
      default: false,
      index: true,
    },
    scratchedAt: {
      type: Date,
      default: null,
    },
    theme: {
      type: String,
      default: "purple",
    },
    type: {
      type: String,
      enum: ["coins", "gift"],
      default: "coins",
    },
  },
  {
    timestamps: true,
  }
);

// Guarantee max 1 scratch card per (userId, callId) when callId is a non-null string
rewardSchema.index(
  { userId: 1, callId: 1 },
  {
    unique: true,
    partialFilterExpression: { callId: { $type: "string" } },
  }
);

rewardSchema.virtual("id").get(function () {
  return this._id.toHexString();
});

rewardSchema.set("toJSON", { virtuals: true });
rewardSchema.set("toObject", { virtuals: true });

export const Reward = mongoose.model("Reward", rewardSchema);
export default Reward;
