import React from "react";
import {
  AlertCircle,
  Info,
  Edit3,
  Lock,
  RefreshCw,
  Link2,
} from "lucide-react";
import { triggerHaptic } from "../../../../utils/haptics";
import { VALIDITY_OPTIONS } from "../utils/hostFormatters";
import HostInviteCard from "./HostInviteCard";

export default function HostInviteForm({
  invitePhone,
  setInvitePhone,
  nameNote,
  setNameNote,
  validity,
  setValidity,
  isGenerating,
  inviteError,
  generatedInvite,
  hasCopiedMain,
  onGenerateInvite,
  onCopyMainLink,
  onDispatchMainWhatsApp,
}) {
  return (
    <div className="rounded-3xl bg-[#070714] border border-[#3b1d60] shadow-[0_0_50px_rgba(59,29,96,0.35)] p-6 sm:p-8 relative">
      {inviteError && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-300 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{inviteError}</span>
        </div>
      )}

      <form onSubmit={onGenerateInvite} className="space-y-5">
        {/* Field 1: WhatsApp / Mobile Number Input */}
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-300 mb-2">
            PROVIDER'S WHATSAPP / MOBILE NUMBER (INDIA ONLY) <span className="text-red-500">*</span>
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="shrink-0 flex items-center gap-2 bg-[#0b0b17] border border-[#23233b] text-white text-xs sm:text-sm font-bold rounded-xl px-4 py-3 select-none shadow-sm">
              <span className="text-base">🇮🇳</span>
              <span className="tracking-wide text-gray-200">+91 (India)</span>
            </div>

            <input
              type="tel"
              required
              maxLength={10}
              placeholder="Enter 10-digit WhatsApp / Mobile Number"
              value={invitePhone}
              onChange={(e) => setInvitePhone(e.target.value.replace(/\D/g, ""))}
              className="flex-1 bg-[#0b0b17] border border-[#23233b] text-white text-sm rounded-xl px-4 py-3 placeholder-gray-500 focus:outline-none focus:border-pink-500 font-mono transition-colors"
            />
          </div>
          <p className="text-xs text-pink-400 flex items-center gap-1.5 mt-2">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>This number will receive the secure invite link via WhatsApp.</span>
          </p>
        </div>

        {/* Field 2: Temporary Display Name / Admin Note */}
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-300 mb-2">
            TEMPORARY DISPLAY NAME / ADMIN NOTE (OPTIONAL)
          </label>
          <div className="relative flex items-center bg-[#0b0b17] border border-[#23233b] rounded-xl px-4 py-3 focus-within:border-indigo-400 transition-colors">
            <input
              type="text"
              placeholder="Enter temporary display name or admin note (optional)"
              value={nameNote}
              onChange={(e) => setNameNote(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder-gray-500 focus:outline-none pr-8"
            />
            <Edit3 className="w-4 h-4 text-gray-400 shrink-0 pointer-events-none" />
          </div>
          <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mt-2">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>FOR TRACKING &amp; AUDIT</span>
          </p>
        </div>

        {/* Security PIN Notice */}
        <div className="p-3.5 rounded-xl bg-[#0b0b17] border border-[#23233b] flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
          <p className="text-xs text-gray-300 leading-relaxed">
            For account security, no PIN is pre-assigned in the invite link. The creator will set their own private Security PIN upon opening the invite link.
          </p>
        </div>

        {/* Field 3: Link Validity & Security Lifespan */}
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-300 mb-2.5">
            LINK VALIDITY &amp; SECURITY LIFESPAN <span className="text-red-500">*</span>
          </label>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {VALIDITY_OPTIONS.map((opt) => {
              const isSelected = validity === opt.id;
              const IconComp = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setValidity(opt.id);
                    triggerHaptic(10);
                  }}
                  className={`rounded-2xl p-4 text-center flex flex-col items-center justify-between gap-3 transition-all cursor-pointer ${
                    isSelected
                      ? "border border-[#a855f7] bg-[#140b28] shadow-[0_0_20px_rgba(168,85,247,0.25)]"
                      : "border border-[#23233b] bg-[#0b0b17] hover:border-gray-500"
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-white">
                    <IconComp className="w-4 h-4 shrink-0 text-gray-300" />
                    <span>{opt.label}</span>
                  </div>

                  {opt.isRecommended ? (
                    <span className="bg-gradient-to-r from-pink-500/25 to-purple-500/25 border border-pink-500/40 text-pink-300 text-[10px] font-extrabold px-3 py-0.5 rounded-full uppercase tracking-wider">
                      {opt.subBadge}
                    </span>
                  ) : (
                    <span className="text-gray-400 text-[10px] font-bold tracking-wider uppercase">
                      {opt.subBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Button: Generate Secure Invite Link */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={isGenerating}
            className="w-full py-4 rounded-xl bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#6366f1] hover:opacity-95 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 shadow-[0_4px_25px_rgba(255,42,133,0.35)] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>Generating Encrypted Token...</span>
              </>
            ) : (
              <>
                <Link2 className="w-5 h-5" />
                <span>Generate Secure Invite Link</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Generated Invite Card Preview if just generated */}
      <HostInviteCard
        generatedInvite={generatedInvite}
        hasCopiedMain={hasCopiedMain}
        onCopyMainLink={onCopyMainLink}
        onDispatchMainWhatsApp={onDispatchMainWhatsApp}
      />
    </div>
  );
}
