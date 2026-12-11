import mongoose from "mongoose";

const paymentOrderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    paymentSessionId: {
      type: String,
      default: null,
    },
    gateway: {
      type: String,
      default: "Cashfree",
    },
    paymentId: {
      type: String,
      default: null,
      index: true,
    },
    signature: {
      type: String,
      default: null,
    },
    userId: {
      type: String,
      default: null,
      index: true,
    },
    packId: {
      type: String,
      required: true,
    },
    coins: {
      type: Number,
      required: true,
    },
    amount: {
      type: Number,
      required: true, // in INR
    },
    currency: {
      type: String,
      default: "INR",
    },
    gatewayFeePercent: {
      type: Number,
      default: 0,
    },
    serviceChargeINR: {
      type: Number,
      default: 0,
    },
    serviceTaxINR: {
      type: Number,
      default: 0,
    },
    gatewayFeeINR: {
      type: Number,
      default: 0,
    },
    netAmountINR: {
      type: Number,
      default: 0,
    },
    feeSource: {
      type: String,
      enum: [
        "cashfree_settlement_api",
        "cashfree_payment_api",
        "cashfree_webhook",
        "estimated_pending_settlement",
        "dev_sandbox",
      ],
      default: "estimated_pending_settlement",
    },
    feeReconciled: {
      type: Boolean,
      default: false,
      index: true,
    },
    feeReconciledAt: {
      type: Date,
      default: null,
    },
    coinsCredited: {
      type: Boolean,
      default: false,
      index: true,
    },
    walletCredited: {
      type: Boolean,
      default: false,
    },
    ledgerCredited: {
      type: Boolean,
      default: false,
    },
    coinsCreditedAt: {
      type: Date,
      default: null,
    },
    refundedAmountINR: {
      type: Number,
      default: 0,
    },
    processedRefundIds: {
      type: [String],
      default: [],
    },
    refundStatus: {
      type: String,
      default: null,
    },
    disputeStatus: {
      type: String,
      default: null,
    },
    lastAttemptError: {
      type: String,
      default: null,
    },
    bankReference: {
      type: String,
      default: null,
    },
    paymentGroup: {
      type: String,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    processingStartedAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ["created", "processing", "paid", "failed"],
      default: "created",
      index: true,
    },
    paymentMethod: {
      type: String,
      default: "Cashfree Checkout",
    },
    errorReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

paymentOrderSchema.index({ status: 1, createdAt: -1 });
paymentOrderSchema.index({ userId: 1, createdAt: -1 });

export const PaymentOrder = mongoose.model("PaymentOrder", paymentOrderSchema);
export default PaymentOrder;
