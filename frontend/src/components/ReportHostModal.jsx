import React, { useState } from "react";
import { ShieldAlert, X, Check } from "lucide-react";
import { authApi } from "../services/authApi";
import { triggerHaptic } from "../utils/haptics";

const REPORT_REASONS = [
  "Inappropriate behavior or explicit content",
  "Abusive language or verbal harassment",
  "Commercial scam, extortion or fraud",
  "Fake profile or impersonation",
  "Underage or safety concern",
  "Other community guideline violation",
];

export default function ReportHostModal({
  host,
  callId = null,
  onClose,
  onReported,
  onBlockHost,
  showToast,
}) {
  const [selectedReason, setSelectedReason] = useState(REPORT_REASONS[0]);
  const [notes, setNotes] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!host) return null;

  const hostId = host.hostId || host.id || host._id;
  const hostName = host.name || host.hostName || "Host";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!hostId || isSubmitting) return;

    triggerHaptic(15);
    setIsSubmitting(true);
    try {
      const res = await authApi.reportIncident({
        reportedUserId: String(hostId),
        reason: selectedReason,
        callId: callId || null,
        notes: notes.trim(),
      });

      if (res?.success !== false) {
        if (alsoBlock && typeof onBlockHost === "function") {
          await onBlockHost(String(hostId), { silent: true }).catch(() => {});
        }
        showToast?.(
          alsoBlock
            ? `${hostName} has been reported and blocked from Discover.`
            : `Report submitted for ${hostName}. Our safety team will review it.`,
          "info"
        );
        onReported?.();
        onClose?.();
      } else {
        showToast?.(res?.message || "Unable to submit report right now.", "error");
      }
    } catch (err) {
      showToast?.(err?.message || "Unable to submit report right now.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Report ${hostName}`}
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/85 p-4 backdrop-blur-xl"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm space-y-3.5 rounded-3xl border border-white/15 bg-[#0f0e1a] p-5 text-white shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-rose-500/40 bg-rose-950/80">
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Report Host</h3>
              <p className="text-[11px] text-gray-400">{hostName}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close report modal"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/10 text-gray-400 hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          {REPORT_REASONS.map((reasonOption) => {
            const isSelected = selectedReason === reasonOption;
            return (
              <button
                key={reasonOption}
                type="button"
                disabled={isSubmitting}
                onClick={() => setSelectedReason(reasonOption)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-all ${
                  isSelected
                    ? "border-rose-500/60 bg-rose-950/40 font-medium text-rose-200"
                    : "border-white/10 bg-white/5 text-gray-300 hover:bg-white/10"
                }`}
              >
                <span>{reasonOption}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-rose-400" />}
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <label htmlFor="report-host-notes" className="text-[11px] font-semibold text-gray-300">
            Additional Details (Optional)
          </label>
          <textarea
            id="report-host-notes"
            rows={2}
            maxLength={500}
            value={notes}
            disabled={isSubmitting}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Share brief context to help our safety team..."
            className="w-full resize-none rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-rose-500/70 focus:outline-none"
          />
        </div>

        {typeof onBlockHost === "function" && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-300 select-none">
            <input
              type="checkbox"
              checked={alsoBlock}
              disabled={isSubmitting}
              onChange={(e) => setAlsoBlock(e.target.checked)}
              className="rounded border-white/20 bg-black text-rose-500 focus:ring-0"
            />
            <span>Also block {hostName} and hide from Discover</span>
          </label>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="flex-1 cursor-pointer rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-gray-300 hover:bg-white/15"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 cursor-pointer rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {isSubmitting ? "Submitting..." : "Submit Report"}
          </button>
        </div>
      </form>
    </div>
  );
}
