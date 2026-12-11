import mongoose from "mongoose";

const ACTIVE_USER_CONSENT_ACTIONS = new Set([
  "USER_REGISTER",
  "USER_GOOGLE_REGISTER",
  "TERMS_ACCEPTED",
  "USER_DELETED",
  "ADMIN_DELETE_CLIENT",
]);

/**
 * Compliance & Audit Log Schema
 * Complies with Rule 3(1)(h) of Information Technology (Intermediary Guidelines) Rules, 2021.
 * Retains active users' registration/consent records indefinitely until account deletion
 * (and for 185+ days after cancellation), while retaining operational/access logs for 185+ days.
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
      default: "unknown",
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
    // MongoDB TTL index skips null values: registration/consent records stay retained until cancellation,
    // while operational logs retain for 185 days (> 180-day statutory floor).
    expiresAt: {
      type: Date,
      default: function defaultAuditExpiry() {
        if (ACTIVE_USER_CONSENT_ACTIONS.has(String(this.action || "").toUpperCase())) {
          return null;
        }
        return new Date(Date.now() + 185 * 24 * 60 * 60 * 1000);
      },
      index: { expires: 0 },
    },
  },
  {
    timestamps: true,
  }
);

auditLogSchema.index({ "details.targetUserId": 1, createdAt: -1 });
auditLogSchema.index({ "details.clientId": 1, createdAt: -1 });
auditLogSchema.index({ "details.reportedUserId": 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
export default AuditLog;
