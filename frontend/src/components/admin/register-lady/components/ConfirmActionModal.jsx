import React from "react";
import { ShieldCheck, X, Copy, MessageCircle } from "lucide-react";
import { buildInviteUrl } from "../utils/hostFormatters";

export default function ConfirmActionModal({
  selectedInvite,
  onClose,
  onCopyLink,
  onDispatchWhatsApp,
}) {
  if (!selectedInvite) return null;

  const inviteUrl = buildInviteUrl(selectedInvite.token);
  const status = selectedInvite.computedStatus || selectedInvite.status || "pending";
  const isShareable = status === "pending";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-details-modal-title"
        className="w-full max-w-md rounded-3xl bg-[#0c0c1e] border border-purple-500/30 p-6 shadow-2xl relative text-left"
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-pink-400" />
            <h3 id="invite-details-modal-title" className="text-base font-bold text-white">
              Invitation Details
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invitation details"
            className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 text-xs mb-6">
          <div>
            <span className="text-gray-400 block mb-0.5">Target Host:</span>
            <span className="font-bold text-white text-sm">{selectedInvite.phone}</span>
          </div>

          <div>
            <span className="text-gray-400 block mb-0.5">Admin Note:</span>
            <span className="text-gray-200">{selectedInvite.nameNote || "Host Onboarding"}</span>
          </div>

          <div>
            <span className="text-gray-400 block mb-0.5">Status:</span>
            <span className="font-semibold capitalize text-pink-300">{status}</span>
          </div>

          <div>
            <span className="text-gray-400 block mb-1">Single-Use Invitation URL:</span>
            <div className="p-2.5 rounded-xl bg-black/60 border border-white/10 font-mono text-[11px] text-gray-300 truncate select-all">
              {inviteUrl}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!isShareable}
            onClick={() => {
              onCopyLink(selectedInvite);
              onClose();
            }}
            className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Copy className="w-4 h-4 text-pink-300" />
            <span>Copy Link</span>
          </button>

          <button
            type="button"
            disabled={!isShareable}
            onClick={() => {
              onDispatchWhatsApp(selectedInvite);
              onClose();
            }}
            className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Open WhatsApp</span>
          </button>
        </div>
      </div>
    </div>
  );
}
