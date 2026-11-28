
/**
 * RoseSparke Call Summary Modal Component
 * Displays the post-call breakdown, talk time, earnings,
 * and wallet credit confirmation.
 */

import React from "react";
import { Coins, Check } from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";

export function CallSummary({ callSummaryModal, onClose }) {
  if (!callSummaryModal) return null;

  const callerName = callSummaryModal.callerName || "Caller";
  const duration = callSummaryModal.duration || "--:--";

  const earned = Number(callSummaryModal.earned);
  const formattedEarnings = Number.isFinite(earned)
    ? earned.toFixed(2)
    : "0.00";

  const handleClose = () => {
    triggerHaptic(10);
    onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="call-summary-title"
    >
      <div className="max-w-xs w-full bg-[#070712] border border-pink-500/40 rounded-3xl p-5 text-center space-y-3.5 animate-in zoom-in-95 duration-200">
        {/* Earnings Icon */}
        <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto shadow-xl shadow-emerald-950/40 animate-bounce">
          <Coins className="w-7 h-7" />
        </div>

        {/* Call Information */}
        <div className="space-y-1">
          <h3
            id="call-summary-title"
            className="text-base font-black text-white"
          >
            Call Completed!
          </h3>

          <p className="text-xs text-gray-400">
            Session with{" "}
            <span className="text-white font-bold">{callerName}</span> ended.
          </p>
        </div>

        {/* Call Summary Details */}
        <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-2 text-xs">
          <div className="flex justify-between items-center text-gray-400">
            <span>Talk Time</span>
            <span className="font-mono text-white font-bold">
              {duration}
            </span>
          </div>

          <div className="flex justify-between items-center text-gray-400">
            <span>Host Earnings Credited</span>

            <span className="font-mono text-emerald-400 font-extrabold text-sm">
              + ₹{formattedEarnings}
            </span>
          </div>
        </div>

        {/* Close Button */}
        <button
          type="button"
          onClick={handleClose}
          className="w-full py-2.5 rounded-full bg-gradient-to-r from-pink-500 to-purple-600 text-white font-bold text-xs shadow-lg shadow-pink-900/40 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5"
        >
          <Check className="w-4 h-4" />
          <span>Back to Workstation</span>
        </button>
      </div>
    </div>
  );
}

export default CallSummary;
