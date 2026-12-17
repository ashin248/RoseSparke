import React, { useEffect } from "react";
import { X } from "lucide-react";

const GUIDELINES = [
  {
    title: "18+ Only:",
    body: "Strictly for adults aged 18+. Suspected minor accounts are permanently closed.",
  },
  {
    title: "Never Share Personal Data:",
    body: "Never share your phone number, address, social media, or personal details during calls. If you choose to share them, neither the host nor RoseSparke is responsible.",
  },
  {
    title: "Private & Unrecorded Calls:",
    body: "Calls are encrypted (WebRTC) and never recorded. Basic call metadata is kept for 180 days under Indian IT Rules 2021.",
  },
  {
    title: "Safe Conduct:",
    body: "Harassment, abuse, and unauthorized screenshots or call recordings are strictly banned. Verified reports (3+ users) lead to an immediate ban. In case of any formal or legal complaint, relevant user data and logs will be shared with legal authorities.",
  },
  {
    title: "Coins & Refunds:",
    body: "Calls are billed per second. Coins are non-transferable and non-refundable, except for verified failed or duplicate payments (5–7 working days).",
  },
  {
    title: "Privacy & Data:",
    body: "We collect only essential login (Email OTP / Google) and payment (Cashfree) logs, retained for 180 days.",
  },
];

/**
 * RoseSparke Terms, Privacy & Community Guidelines Modal
 */
export default function TermsModal({ isOpen, onClose, onAccept }) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAgree = () => {
    onAccept?.();
    onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="relative w-full max-w-xl max-h-[88vh] bg-[#0c0c1d] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-200"
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-modal-title"
      >
        {/* Header */}
        <div className="px-5 py-4 sm:px-6 border-b border-white/10 flex items-center justify-between gap-3">
          <h2
            id="terms-modal-title"
            className="text-base sm:text-lg font-bold text-white tracking-tight"
          >
            Terms, Privacy &amp; Community Guidelines
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close terms and conditions"
            className="w-8 h-8 shrink-0 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          <ul className="list-disc pl-4 space-y-2.5 text-[13px] sm:text-sm leading-relaxed text-gray-300 marker:text-rose-400/80">
            {GUIDELINES.map(({ title, body }) => (
              <li key={title} className="pl-1">
                <strong className="font-semibold text-white">{title}</strong>{" "}
                {body}
              </li>
            ))}
          </ul>

          <p className="mt-4 pt-3 border-t border-white/10 text-xs sm:text-[13px] text-gray-400">
            Contact &amp; Support:{" "}
            <a
              href="mailto:rosesparke.official@gmail.com"
              className="text-rose-400 hover:text-rose-300 hover:underline font-medium transition-colors"
            >
              rosesparke.official@gmail.com
            </a>
          </p>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 sm:px-6 border-t border-white/10 flex items-center justify-between gap-3">
          <span className="text-[11px] sm:text-xs text-gray-400">
            Governed by Indian Law
          </span>

          <button
            type="button"
            onClick={handleAgree}
            className="shrink-0 px-4 sm:px-5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:opacity-95 text-white font-semibold text-xs sm:text-[13px] transition-all cursor-pointer shadow-md shadow-rose-950/40"
          >
            I Understand &amp; Agree
          </button>
        </div>
      </div>
    </div>
  );
}
