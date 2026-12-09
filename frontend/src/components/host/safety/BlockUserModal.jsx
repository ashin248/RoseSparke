
import React, { useEffect } from "react";
import {
  UserX,
  X,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";

const BLOCK_REASONS = [
  {
    id: "nudity",
    label: "Nudity / Indecent Exposure",
    icon: "🔞",
    desc: "Inappropriate nudity or indecent exposure",
  },
  {
    id: "sexual_talking",
    label: "Inappropriate Sexual Conduct",
    icon: "💬",
    desc: "Explicit sexual language or unwanted harassment",
  },
  {
    id: "abuse",
    label: "Abuse / Verbal Harassment",
    icon: "🛡️",
    desc: "Verbal insults, threats, or offensive language",
  },
  {
    id: "underage",
    label: "Underage Caller (Appears to be a Minor)",
    icon: "🚫",
    desc: "Caller appears to be under 18",
  },
  {
    id: "other",
    label: "Other Policy Violation",
    icon: "⚖️",
    desc: "Platform safety guidelines violation",
  },
];

export function BlockUserModal({
  showBlockConfirmModal = false,
  setShowBlockConfirmModal,
  isAudioExperience = false,
  activeCallEvent,
  selectedBlockReason,
  setSelectedBlockReason,
  onConfirmBlock,
}) {
  useEffect(() => {
    if (
      showBlockConfirmModal &&
      isAudioExperience &&
      (selectedBlockReason === "nudity" ||
        String(selectedBlockReason || "").toLowerCase().includes("nudity"))
    ) {
      setSelectedBlockReason?.("sexual_talking");
    }
  }, [showBlockConfirmModal, isAudioExperience, selectedBlockReason, setSelectedBlockReason]);

  if (!showBlockConfirmModal) return null;

  const reasons = BLOCK_REASONS.filter(
    (reason) => !isAudioExperience || reason.id !== "nudity"
  );

  const hasActiveCaller = Boolean(activeCallEvent?.callerId);

  const handleClose = () => {
    setShowBlockConfirmModal?.(false);
  };

  const handleReasonSelect = (reasonId) => {
    if (typeof setSelectedBlockReason !== "function") return;

    setSelectedBlockReason(reasonId);
    triggerHaptic(10);
  };

  const handleConfirm = () => {
    if (!hasActiveCaller || !selectedBlockReason || typeof onConfirmBlock !== "function") {
      return;
    }

    onConfirmBlock();
  };

  const callerName =
    activeCallEvent?.callerName?.trim() || "Active Caller";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      role="presentation"
      onClick={handleClose}
    >
      <div
        className="max-w-sm w-full bg-[#0a0a14] border-2 border-rose-500/70 rounded-3xl p-5 space-y-3.5 shadow-2xl shadow-rose-950/80 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="block-user-modal-title"
        aria-describedby="block-user-modal-warning"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center shadow-lg shadow-rose-950/40">
              <UserX className="w-5 h-5 text-rose-400 stroke-[2.2]" />
            </div>

            <div className="min-w-0">
              <h3
                id="block-user-modal-title"
                className="text-sm font-black text-white tracking-tight"
              >
                Block &amp; Disconnect Caller
              </h3>

              <p className="text-[10px] text-gray-400 font-mono truncate">
                Caller:{" "}
                <span className="text-white font-bold">
                  {callerName}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close block user dialog"
            className="w-7 h-7 shrink-0 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Warning Banner */}
        <div
          id="block-user-modal-warning"
          className="p-3 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-200 space-y-1"
        >
          <div className="flex items-center gap-1.5 font-bold text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Immediate Call Termination</span>
          </div>

          <p className="text-[10px] text-rose-200/80 leading-relaxed">
            The active call will end immediately and this caller will be blocked from reaching your account and flagged for Admin review.
          </p>
        </div>

        {/* Block Reasons */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold text-gray-300 uppercase tracking-wider block font-mono">
            Select Block Reason:
          </label>

          <div className="space-y-1.5">
            {reasons.map((reason) => {
              const isSelected =
                selectedBlockReason === reason.id ||
                selectedBlockReason === reason.label;

              return (
                <button
                  key={reason.id}
                  type="button"
                  onClick={() => handleReasonSelect(reason.id)}
                  aria-pressed={isSelected}
                  className={`w-full text-left p-2 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? "bg-rose-500/20 border-rose-500 text-white font-bold shadow-md shadow-rose-950/40"
                      : "bg-white/5 hover:bg-white/10 border-white/10 text-gray-300 font-medium"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-base shrink-0">
                      {reason.icon}
                    </span>

                    <div className="min-w-0">
                      <span className="text-xs text-white block truncate">
                        {reason.label}
                      </span>

                      <span className="text-[10px] text-gray-400 block truncate">
                        {reason.desc}
                      </span>
                    </div>
                  </div>

                  {isSelected && (
                    <span
                      className="w-2 h-2 rounded-full bg-rose-400 shadow-[0_0_8px_#f43f5e] shrink-0 ml-2"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Accurate Protection Summary */}
        <div className="p-2 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2 text-[10px] text-gray-300">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Account block applied immediately and logged for Trust &amp; Safety review.</span>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-300 transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={!hasActiveCaller || !selectedBlockReason || typeof onConfirmBlock !== "function"}
            className="flex-1 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            <UserX className="w-4 h-4" />
            <span>Confirm &amp; Block</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default BlockUserModal;
