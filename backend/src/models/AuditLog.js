import mongoose from "mongoose";

/**
 * Compliance & Audit Log Schema
 * Complies with Rule 3(1)(h) of Information Technology (Intermediary Guidelines) Rules, 2021.
 * Retains user access, login, terms acceptance, and security incident audit logs for 180+ days.
 */
const auditLogSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    userRole: {
      type: String,
      enum: ["client", "host", "admin"],
      default: "client",
    },
    action: {
      type: String,
      required: true,
      index: true,
      // e.g. "USER_REGISTER", "USER_LOGIN", "TERMS_ACCEPTED", "CALL_TRANSACTION", "PAYMENT_ORDER", "USER_REPORTED", "STRIKE_APPLIED", "AUTO_BANNED"
    },
    ipAddress: {
      type: String,
      default: "127.0.0.1",
      index: true,
    },
    userAgent: {
      type: String,
      default: "Unknown Device",
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    // Retain for at least 180 days (15,552,000 seconds)
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
      index: { expires: 0 },
    },
  },
  {
    timestamps: true,
  }
);

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
export default AuditLog;
