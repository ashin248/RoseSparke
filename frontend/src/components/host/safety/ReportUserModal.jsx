
import React from "react";
import { ShieldAlert, X } from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";

const REPORT_REASONS = [
  { id: "nudity", label: "Nudity Report" },
  { id: "sexual_talking", label: "Sexual Talking Report" },
  { id: "abuse", label: "Abuse / Harassment Report" },
  { id: "underage", label: "Underage Caller" },
  { id: "fraud", label: "Fraud / Policy Violation" },
  { id: "other", label: "Other" },
];

export function ReportUserModal({
  showReportModal = false,
  setShowReportModal,
  isAudioExperience = false,
  selectedReportReason,
  setSelectedReportReason,
  reportNotes = "",
  setReportNotes,
  onSubmitReport,
}) {
  if (!showReportModal) return null;

  const reasons = REPORT_REASONS.filter(
    (reason) => !isAudioExperience || reason.id !== "nudity"
  );

  const handleClose = () => {
    setShowReportModal?.(false);
  };

  const handleReasonSelect = (reasonId) => {
    if (typeof setSelectedReportReason !== "function") return;

    setSelectedReportReason(reasonId);
    triggerHaptic(10);
  };

  const handleNotesChange = (event) => {
    setReportNotes?.(event.target.value);
  };

  const handleSubmit = () => {
    if (!selectedReportReason || typeof onSubmitReport !== "function") {
      return;
    }

    onSubmitReport();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      role="presentation"
      onClick={handleClose}
    >
      <div
        className="max-w-sm w-full bg-[#0a0a14] border border-rose-500/50 rounded-3xl p-5 space-y-3.5 shadow-2xl shadow-rose-950/60 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-user-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-rose-400">
            <ShieldAlert className="w-5 h-5 text-rose-500" />

            <h3
              id="report-user-modal-title"
              className="text-sm font-black text-white"
            >
              Emergency Safety Report
            </h3>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close report dialog"
            className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Warning */}
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
          Submitting this report may immediately terminate the call
          and block this user, depending on the platform's moderation
          process.
        </div>

        {/* Report Reasons */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-gray-300 uppercase tracking-wider block">
            Select Reason for Disconnect:
          </label>

          <div className="space-y-1.5">
            {reasons.map((reason) => {
              const isSelected =
                selectedReportReason === reason.id ||
                selectedReportReason === reason.label;

              return (
                <button
                  key={reason.id}
                  type="button"
                  onClick={() => handleReasonSelect(reason.id)}
                  aria-pressed={isSelected}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? "bg-rose-500/20 border-rose-500 text-white font-bold shadow-md shadow-rose-950/40"
                      : "bg-white/5 hover:bg-white/10 border-white/10 text-gray-300 font-medium"
                  }`}
                >
                  <span className="text-xs">{reason.label}</span>

                  {isSelected && (
                    <span
                      className="w-2 h-2 rounded-full bg-rose-400 shadow-[0_0_8px_#f43f5e]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Incident Notes */}
        <div>
          <label
            htmlFor="report-incident-notes"
            className="text-[10px] font-bold text-gray-300 uppercase tracking-wider block mb-1"
          >
            Additional Incident Notes (Optional):
          </label>

          <textarea
            id="report-incident-notes"
            rows={2}
            placeholder="Describe what occurred during the call..."
            value={reportNotes}
            onChange={handleNotesChange}
            className="w-full bg-[#070710] border border-white/15 focus:border-rose-500 rounded-xl p-2.5 text-xs text-white placeholder-gray-500 outline-none resize-none transition-colors"
          />
        </div>

        {/* Submit */}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={
            !selectedReportReason ||
            typeof onSubmitReport !== "function"
          }
          className="w-full py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100"
        >
          <ShieldAlert className="w-4 h-4" />
          <span>Submit Report & Disconnect Call</span>
        </button>
      </div>
    </div>
  );
}

export default ReportUserModal;
