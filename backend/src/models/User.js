import crypto from "crypto";
import mongoose from "mongoose";
import { DEFAULT_CLIENT_AVATAR, USER_CODE_REGEX } from "../utils/validationHelper.js";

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
    userCode: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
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
      index: true,
    },
    nicknameLower: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },
    avatar: {
      type: String,
      default: DEFAULT_CLIENT_AVATAR,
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
    // Isolated 0-INR promotional/free coin bucket (never dilutes paid INR-per-coin valuation)
    freeCoinBalance: {
      type: Number,
      default: 0,
      min: 0,
    },
    phone: {
      type: String,
      default: null,
      trim: true,
    },
    blockedHostIds: {
      type: [String],
      default: [],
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
      default: false,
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
      default: false,
    },
    termsAccepted: {
      type: Boolean,
      required: true,
      default: false,
    },
    termsAcceptedAt: {
      type: Date,
      default: null,
    },
    signupIpAddress: {
      type: String,
      default: null,
    },
    loginHistory: {
      type: [loginHistoryEntrySchema],
      default: [],
      select: false,
    },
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
userSchema.index(
  { nicknameLower: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isDeleted: false,
      nicknameLower: { $type: "string", $gt: "" },
    },
    name: "uniq_active_nickname_lower",
  }
);

/**
 * Generates a collision-checked random 6-digit User ID (RSU-XXXXXX) so total user count cannot be inferred.
 */
userSchema.statics.generateUniqueUserCode = async function generateUniqueUserCode(maxAttempts = 30) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = `RSU-${crypto.randomInt(100000, 1000000)}`;
    const exists = await this.exists({ userCode: candidate });
    if (!exists) {
      return candidate;
    }
  }
  throw new Error("Failed to generate a unique User ID after maximum attempts.");
};

userSchema.pre("validate", async function syncDerivedUserFields() {
  if (typeof this.nickname === "string" && this.nickname.trim()) {
    this.nickname = this.nickname.trim();
    this.nicknameLower = this.nickname.toLowerCase();
  }

  if (!this.userCode || !USER_CODE_REGEX.test(String(this.userCode).trim().toUpperCase())) {
    this.userCode = await this.constructor.generateUniqueUserCode();
  } else {
    this.userCode = String(this.userCode).trim().toUpperCase();
  }
});

// Virtual for id mapped to _id
userSchema.virtual("id").get(function () {
  return this._id.toHexString();
});

const stripPasswordTransform = (_doc, ret) => {
  delete ret.password;
  delete ret.tokenVersion;
  delete ret.nicknameLower;
  return ret;
};

userSchema.set("toJSON", { virtuals: true, transform: stripPasswordTransform });
userSchema.set("toObject", { virtuals: true, transform: stripPasswordTransform });

export const User = mongoose.model("User", userSchema);
export default User;
