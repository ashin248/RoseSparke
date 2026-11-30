import mongoose from "mongoose";

const loginHistoryEntrySchema = new mongoose.Schema(
  {
    ip: { type: String, default: "127.0.0.1" },
    timestamp: { type: Date, default: Date.now },
    userAgent: { type: String, default: "Browser" },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    password: {
      type: String,
      default: null,
      select: false, // excluded by default from queries
    },
    nickname: {
      type: String,
      required: true,
      trim: true,
      default: "RoseSparke Caller",
      index: true,
    },
    avatar: {
      type: String,
      default: "/rosesparke.logoMain.png",
    },
    role: {
      type: String,
      enum: ["client", "admin"],
      default: "client",
      index: true,
    },
    coinBalance: {
      type: Number,
      default: 0,
      min: 0,
    },
    walletNetValueINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    rewardCoinBalance: {
      type: Number,
      default: 0,
      min: 0,
    },
    rewardNetValueINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    phone: {
      type: String,
      default: null,
      trim: true,
    },
    isBanned: {
      type: Boolean,
      default: false,
      index: true,
    },
    banReason: {
      type: String,
      default: null,
    },
    strikeCount: {
      type: Number,
      default: 0,
    },
    isWalletFrozen: {
      type: Boolean,
      default: false,
      index: true,
    },
    frozenCoins: {
      type: Number,
      default: 0,
      min: 0,
    },
    authProvider: {
      type: String,
      enum: ["email", "browser-quick-connect", "google"],
      default: "email",
    },
    emailVerified: {
      type: Boolean,
      default: true,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
    lastActive: {
      type: Date,
      default: Date.now,
    },
    ipAddress: {
      type: String,
      default: null,
    },
    // Legal & Age Compliance (Section 79 IT Act & Intermediary Guidelines)
    is18PlusVerified: {
      type: Boolean,
      required: true,
      default: true,
    },
    termsAccepted: {
      type: Boolean,
      required: true,
      default: true,
    },
    termsAcceptedAt: {
      type: Date,
      default: Date.now,
    },
    signupIpAddress: {
      type: String,
      default: null,
    },
    loginHistory: [loginHistoryEntrySchema],
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ isDeleted: 1, role: 1, createdAt: -1 });

// Virtual for id mapped to _id
userSchema.virtual("id").get(function () {
  return this._id.toHexString();
});

const stripPasswordTransform = (_doc, ret) => {
  delete ret.password;
  delete ret.tokenVersion;
  return ret;
};

userSchema.set("toJSON", { virtuals: true, transform: stripPasswordTransform });
userSchema.set("toObject", { virtuals: true, transform: stripPasswordTransform });

export const User = mongoose.model("User", userSchema);
export default User;
