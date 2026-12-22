import mongoose from "mongoose";

/**
 * Payout / Withdrawal Schema (Host & Admin)
 * Tracks instant Cashfree Payouts V2 transfers, destination accounts (masked bank or UPI),
 * admin-absorbed fees, review guardrails, atomic refund locks, and UTR reconciliation.
 */
const payoutSchema = new mongoose.Schema(
  {
    payoutId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    idempotencyKey: {
      type: String,
      default: undefined,
    },
    recipientType: {
      type: String,
      enum: ["host", "admin"],
      default: "host",
      index: true,
    },
    hostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Host",
      default: null,
      index: true,
    },
    adminId: {
      type: String,
      default: null,
      index: true,
    },
    hostName: {
      type: String,
      default: "Host",
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    payoutFeeINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    reservedFeeINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    feeRecordedInLedger: {
      type: Boolean,
      default: false,
    },
    paymentMethod: {
      type: String,
      default: "UPI",
    },
    transferMode: {
      type: String,
      enum: ["upi", "imps", "banktransfer"],
      default: "upi",
    },
    accountDetails: {
      upiId: { type: String, default: "" },
      gpayNumber: { type: String, default: "" },
      bankAccount: { type: String, default: "" },
      bankAccountLast4: { type: String, default: "" },
      ifsc: { type: String, default: "" },
      accountName: { type: String, default: "" },
    },
    status: {
      type: String,
      enum: ["pending", "processing", "completed", "failed", "reversed", "rejected"],
      default: "pending",
      index: true,
    },
    requiresAdminReview: {
      type: Boolean,
      default: false,
      index: true,
    },
    reviewReason: {
      type: String,
      default: null,
    },
    gateway: {
      type: String,
      default: "Cashfree Payouts",
    },
    transferId: {
      type: String,
      default: null,
      index: true,
    },
    cfTransferId: {
      type: String,
      default: null,
      index: true,
    },
    beneficiaryId: {
      type: String,
      default: null,
    },
    destinationHash: {
      type: String,
      default: "",
    },
    gatewayDispatchedAt: {
      type: Date,
      default: null,
    },
    utr: {
      type: String,
      default: null,
    },
    gatewayStatus: {
      type: String,
      default: null,
    },
    gatewayStatusCode: {
      type: String,
      default: null,
    },
    isDevSandbox: {
      type: Boolean,
      default: false,
    },
    failureReason: {
      type: String,
      default: null,
    },
    refundedAt: {
      type: Date,
      default: null,
    },
    initiatedAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      default: null,
    },
    adminNotes: {
      type: String,
      default: null,
    },
    processedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

payoutSchema.index({ hostId: 1, createdAt: -1 });
payoutSchema.index({ recipientType: 1, createdAt: -1 });
payoutSchema.index({ status: 1, createdAt: -1 });
payoutSchema.index(
  { hostId: 1 },
  {
    unique: true,
    partialFilterExpression: { recipientType: "host", status: "processing" },
    name: "uniq_host_active_processing_payout",
  }
);
payoutSchema.index(
  { recipientType: 1 },
  {
    unique: true,
    partialFilterExpression: { recipientType: "admin", status: "processing" },
    name: "uniq_admin_active_processing_payout",
  }
);
payoutSchema.index(
  { recipientType: 1, idempotencyKey: 1 },
  {
    unique: true,
    sparse: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uniq_payout_idempotency_key",
  }
);

export const Payout = mongoose.model("Payout", payoutSchema);
export default Payout;
