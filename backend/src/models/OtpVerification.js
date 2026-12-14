import crypto from "crypto";
import mongoose from "mongoose";
import { getJwtSecret } from "../utils/tokenGenerator.js";

const OTP_HASH_PREFIX = "hmac:";

export function hashOtpValue(email, purpose, otp) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPurpose = String(purpose || "verification").trim().toLowerCase();
  const cleanOtp = String(otp || "").trim();
  if (!cleanOtp) return "";
  if (cleanOtp.startsWith(OTP_HASH_PREFIX)) return cleanOtp;

  const secret = getJwtSecret();
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`otp:${cleanEmail}:${cleanPurpose}:${cleanOtp}`)
    .digest("hex");
  return `${OTP_HASH_PREFIX}${digest}`;
}

export function verifyOtpValue(storedOtp, email, purpose, candidateOtp) {
  const stored = String(storedOtp || "").trim();
  const candidate = String(candidateOtp || "").trim();
  if (!stored || !candidate) return false;

  const expected = stored.startsWith(OTP_HASH_PREFIX)
    ? hashOtpValue(email, purpose, candidate)
    : candidate;

  const a = Buffer.from(stored, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const otpVerificationSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    otp: {
      type: String,
      required: true,
    },
    purpose: {
      type: String,
      enum: ["verification", "login", "forgot-password", "host-pin-reset"],
      default: "verification",
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 }, // automatically expires at expiresAt via MongoDB TTL index
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    invalidatedAt: {
      type: Date,
      default: null,
    },
    failedAttempts: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

otpVerificationSchema.index({
  email: 1,
  purpose: 1,
  isVerified: 1,
  invalidatedAt: 1,
  createdAt: -1,
});

otpVerificationSchema.pre("save", function hashOtpBeforeSave() {
  if (this.isModified("otp") && typeof this.otp === "string" && !this.otp.startsWith(OTP_HASH_PREFIX)) {
    this.otp = hashOtpValue(this.email, this.purpose, this.otp);
  }
});

otpVerificationSchema.statics.hashOtp = hashOtpValue;
otpVerificationSchema.statics.verifyOtp = verifyOtpValue;

export const OtpVerification = mongoose.model(
  "OtpVerification",
  otpVerificationSchema
);
export default OtpVerification;
