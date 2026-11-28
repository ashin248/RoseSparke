import mongoose from "mongoose";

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
      enum: ["verification", "login", "forgot-password"],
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
    failedAttempts: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

export const OtpVerification = mongoose.model(
  "OtpVerification",
  otpVerificationSchema
);
export default OtpVerification;
