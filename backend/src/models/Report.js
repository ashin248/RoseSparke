import mongoose from "mongoose";

const reportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: String,
      required: true,
      index: true,
    },
    reporterRole: {
      type: String,
      enum: ["host", "client", "admin"],
      default: "host",
    },
    source: {
      type: String,
      enum: ["in_call_report", "host_block", "unverified_report", "admin"],
      default: "in_call_report",
      index: true,
    },
    reportedUserId: {
      type: String,
      required: true,
      index: true,
    },
    reason: {
      type: String,
      required: true,
    },
    reasonTag: {
      type: String,
      default: "",
    },
    notes: {
      type: String,
      default: "",
    },
    callId: {
      type: String,
      default: null,
    },
    // Optional ticket / host-request metadata
    ticketNumber: {
      type: String,
      default: null,
      index: true,
    },
    complainantName: {
      type: String,
      default: null,
    },
    complainantEmail: {
      type: String,
      default: null,
    },
    complainantPhone: {
      type: String,
      default: null,
    },
    incidentType: {
      type: String,
      default: null,
    },
    ipAddress: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: ["pending", "warned", "resolved", "dismissed"],
      default: "pending",
      index: true,
    },
    actionTaken: {
      type: String,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

reportSchema.index({ reportedUserId: 1, status: 1 });
reportSchema.index({ status: 1, createdAt: -1 });

export const Report = mongoose.model("Report", reportSchema);
export default Report;
