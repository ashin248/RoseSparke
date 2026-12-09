import React from "react";
import { ShieldCheck, CheckCheck, Copy, MessageCircle } from "lucide-react";

export default function HostInviteCard({
  generatedInvite,
  hasCopiedMain,
  onCopyMainLink,
  onDispatchMainWhatsApp,
}) {
  if (!generatedInvite) return null;

  const status = generatedInvite.status || "pending";
  const isShareable = status === "pending";

  return (
    <div className="mt-6 p-5 rounded-2xl bg-[#090918] border border-pink-500/40 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-pink-400" />
          <span className="text-sm font-bold text-white">Invite Link Generated</span>
        </div>
        <span
          className={`text-xs px-2.5 py-0.5 rounded-full font-mono capitalize border ${
            isShareable
              ? "text-emerald-400 bg-emerald-950/60 border-emerald-500/30"
              : "text-rose-300 bg-rose-950/60 border-rose-500/30"
          }`}
        >
          {isShareable ? "Active" : status}
        </span>
      </div>

      <div className="p-3 rounded-xl bg-black/60 border border-white/10 text-xs font-mono text-gray-300 truncate select-all">
        {generatedInvite.url}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          disabled={!isShareable}
          onClick={onCopyMainLink}
          className="py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {hasCopiedMain ? (
            <>
              <CheckCheck className="w-4 h-4 text-emerald-400" />
              <span>Copied to Clipboard!</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-pink-300" />
              <span>Copy Link</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={!isShareable}
          onClick={onDispatchMainWhatsApp}
          className="py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Send via WhatsApp</span>
        </button>
      </div>
    </div>
  );
}
