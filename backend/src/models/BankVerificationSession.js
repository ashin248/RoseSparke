import mongoose from "mongoose";

/**
 * BankVerificationSession Schema
 * Tracks Cashfree Verification Suite Reverse Penny Drop (UPI Intent) linking sessions per Host.
 * Strictly stores only masked bank account digits (never plaintext bank account numbers)
 * so ownership, idempotency, polling, and webhook callbacks remain secure and auditable.
 */
const bankVerificationSessionSchema = new mongoose.Schema(
  {
    hostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Host",
      required: true,
      index: true,
    },
    verificationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    refId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["created", "verified", "failed", "expired"],
      default: "created",
      index: true,
    },
    upiLink: {
      type: String,
      default: "",
    },
    gpayLink: {
      type: String,
      default: "",
    },
    phonepeLink: {
      type: String,
      default: "",
    },
    paytmLink: {
      type: String,
      default: "",
    },
    bhimLink: {
      type: String,
      default: "",
    },
    qrCode: {
      type: String,
      default: "",
    },
    validUpto: {
      type: Date,
      default: () => new Date(Date.now() + 10 * 60 * 1000),
    },
    verifiedDetails: {
      accountHolderName: { type: String, default: "" },
      upiId: { type: String, default: "" },
      bankAccountLast4: { type: String, default: "" },
      maskedBankAccount: { type: String, default: "" },
      ifsc: { type: String, default: "" },
      utr: { type: String, default: "" },
    },
    failureReason: {
      type: String,
      default: null,
    },
    isDevSandbox: {
      type: Boolean,
      default: false,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

bankVerificationSessionSchema.index({ hostId: 1, createdAt: -1 });

export const BankVerificationSession = mongoose.model(
  "BankVerificationSession",
  bankVerificationSessionSchema
);
export default BankVerificationSession;
