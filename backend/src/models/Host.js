import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;

const shiftCallLogSchema = new mongoose.Schema(
  {
    callId: { type: String, required: true },
    callerName: { type: String, default: "Client" },
    callerId: { type: String, default: null },
    callType: { type: String, enum: ["audio", "video", "voice"], default: "audio" },
    durationSeconds: { type: Number, default: 0 },
    billedMinutes: { type: Number, default: 0 },
    coinsDeducted: { type: Number, default: 0 },
    hostEarnings: { type: Number, default: 0 }, // in INR
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const hostShiftSchema = new mongoose.Schema(
  {
    shiftId: { type: String, required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, default: null },
    durationMinutes: { type: Number, default: 0 },
    totalCalls: { type: Number, default: 0 },
    earnings: { type: Number, default: 0 },
    callLogs: [shiftCallLogSchema],
  },
  { _id: false }
);

const hostSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    pin: {
      type: String,
      required: true,
      select: false,
    },
    age: {
      type: Number,
      default: 23,
    },
    bio: {
      type: String,
      default: "Hey there! Let's connect and vibe together ✨",
    },
    avatar: {
      type: String,
      default: "/rosesparke.logoMain.png",
    },
    image: {
      type: String,
      default: "/rosesparke.logoMain.png",
    },
    images: {
      type: [String],
      default: [],
    },
    languages: {
      type: [String],
      default: ["English", "Hindi"],
      index: true,
    },
    interests: {
      type: [String],
      default: ["Music", "Chat", "Movies"],
    },
    servicePreference: {
      type: String,
      enum: ["Audio Call", "Video Call", "Both"],
      default: "Both",
    },
    serviceType: {
      type: String,
      enum: ["audio", "video", "both"],
      default: "both",
    },
    ratePerMinute: {
      type: Number,
      default: 90,
    },
    isOnline: {
      type: Boolean,
      default: false,
      index: true,
    },
    online: {
      type: Boolean,
      default: false,
    },
    isBusy: {
      type: Boolean,
      default: false,
    },
    currentCallWith: {
      type: String,
      default: null,
    },
    earningsTotal: {
      type: Number,
      default: 0,
    },
    earningsPending: {
      type: Number,
      default: 0,
    },
    upiId: {
      type: String,
      default: "",
    },
    preferredPayoutMethod: {
      type: String,
      enum: ["", "bank", "upi"],
      default: "",
    },
    bankDetails: {
      accountName: { type: String, default: "" },
      accountNumber: { type: String, default: "" },
      ifsc: { type: String, default: "" },
      bankName: { type: String, default: "" },
    },
    cashfreeBeneficiaryId: {
      type: String,
      default: "",
    },
    cashfreeBeneficiaryHash: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["active", "suspended", "pending", "deleted"],
      default: "active",
      index: true,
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
    shifts: [hostShiftSchema],
    invitedBy: {
      type: String,
      default: "admin",
    },
    blockedUserIds: {
      type: [String],
      default: [],
      select: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
    lastOnlineAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

// High-performance compound indexes for host directory and queries
hostSchema.index({ status: 1, isOnline: 1, isBusy: 1 });
hostSchema.index({ phone: 1, status: 1 });
hostSchema.index({ isDeleted: 1, status: 1, isOnline: 1 });

// Virtual for id mapped to _id
hostSchema.virtual("id").get(function () {
  return this._id.toHexString();
});

// Virtual aliases for frontend contract compatibility
hostSchema.virtual("walletBalance").get(function () {
  return this.earningsPending !== undefined ? this.earningsPending : this.earningsTotal || 0;
});
hostSchema.virtual("totalEarned").get(function () {
  return this.earningsTotal || 0;
});
hostSchema.virtual("gpayNumber").get(function () {
  return this.upiId || this.phone || "";
});
hostSchema.virtual("bankAccount").get(function () {
  return this.bankDetails?.accountNumber || "";
});
hostSchema.virtual("ifsc").get(function () {
  return this.bankDetails?.ifsc || "";
});

hostSchema.pre("save", async function () {
  if (this.isModified("pin") && typeof this.pin === "string") {
    const trimmed = this.pin.trim();
    if (trimmed && !BCRYPT_HASH_REGEX.test(trimmed)) {
      this.pin = await bcrypt.hash(trimmed, 10);
    }
  }
});

const stripPinTransform = (_doc, ret) => {
  delete ret.pin;
  delete ret.blockedUserIds;
  delete ret.tokenVersion;
  return ret;
};

hostSchema.set("toJSON", { virtuals: true, transform: stripPinTransform });
hostSchema.set("toObject", { virtuals: true, transform: stripPinTransform });

export const Host = mongoose.model("Host", hostSchema);
export default Host;
