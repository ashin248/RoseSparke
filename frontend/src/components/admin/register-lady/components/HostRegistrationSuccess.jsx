import React from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Copy, MessageCircle } from "lucide-react";
import { DEFAULT_APP_AVATAR, resolveAvatarSrc } from "../../../../utils/imageUpload";
import { buildWhatsAppCredentialsUrl } from "../../../../utils/inviteCrypto";
import {
  playAdminSuccessSound,
  playAdminStepSound,
  triggerAdminHaptic,
} from "../../../../utils/adminAuth";
import { getSafeAppOrigin, copyToClipboardSafe } from "../utils/hostFormatters";

export default function HostRegistrationSuccess({
  createdHost,
  pin,
  onRegisterAnother,
  setToast,
}) {
  if (!createdHost) return null;

  const origin = getSafeAppOrigin();
  const loginUrl = origin ? `${origin}/host/login` : "/host/login";

  const handleCopyCredentials = async () => {
    const text = `✨ *RoseSparke Host Account Activated* ✨\n\nHello ${createdHost.name}! Your RoseSparke Host Workstation account has been created by Admin.\n\n📱 *Mobile Number:* ${createdHost.phone}\n🔑 *Security PIN:* ${createdHost.pin || pin}\n🌐 *Login Link:* ${loginUrl}\n\nPlease keep your PIN safe. Log in anytime to start receiving calls!`;
    const copied = await copyToClipboardSafe(text);
    if (copied) {
      triggerAdminHaptic("success");
      playAdminSuccessSound();
      if (setToast) {
        setToast({ message: "Login credentials copied to clipboard!", type: "success" });
      }
    } else if (setToast) {
      setToast({ message: "Unable to copy to clipboard.", type: "error" });
    }
  };

  const handleSendWhatsApp = () => {
    const waUrl = buildWhatsAppCredentialsUrl({
      name: createdHost.name,
      phone: createdHost.phone,
      loginUrl,
    });
    triggerAdminHaptic("tap");
    playAdminStepSound();
    window.open(waUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="p-6 sm:p-8 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 text-center space-y-5">
      <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center text-emerald-400 shadow-[0_0_30px_rgba(16,185,129,0.3)]">
        <CheckCircle2 className="w-8 h-8" />
      </div>

      <div className="space-y-1">
        <h3 className="text-lg sm:text-xl font-bold text-white">
          Host Successfully Registered &amp; Activated!
        </h3>
        <p className="text-xs text-gray-300">
          Host account created directly in RoseSparke. Real-time workstation login credentials:
        </p>
      </div>

      {/* Host Credentials Summary Box */}
      <div className="max-w-md mx-auto p-4 rounded-xl bg-[#0c0c1e] border border-white/10 text-left space-y-3">
        <div className="flex items-center gap-3 pb-3 border-b border-white/10">
          <img
            src={resolveAvatarSrc(createdHost.image || createdHost.avatar)}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = DEFAULT_APP_AVATAR;
            }}
            alt={createdHost.name}
            className="w-10 h-10 rounded-xl object-cover border border-white/10 bg-black/40"
          />
          <div>
            <div className="font-bold text-white text-sm">{createdHost.name}</div>
            <div className="text-xs text-emerald-400 font-semibold">
              {createdHost.age} Yrs • {createdHost.phone}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <span className="text-gray-400 block text-[11px]">Registered Mobile:</span>
            <strong className="text-white font-mono text-sm">{createdHost.phone}</strong>
          </div>
          <div>
            <span className="text-gray-400 block text-[11px]">Security PIN / Password:</span>
            <strong className="text-amber-400 font-mono text-sm">{createdHost.pin || pin}</strong>
          </div>
        </div>

        <div className="pt-1 text-[11px] text-gray-400 border-t border-white/10">
          <span>Host Login URL: </span>
          <span className="text-cyan-400 font-mono select-all">
            {loginUrl}
          </span>
        </div>
      </div>

      {/* Action Buttons: WhatsApp & Copy Credentials */}
      <div className="max-w-md mx-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleCopyCredentials}
          className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <Copy className="w-4 h-4 text-cyan-400" />
          <span>Copy Credentials</span>
        </button>

        <button
          type="button"
          onClick={handleSendWhatsApp}
          className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
        >
          <MessageCircle className="w-4 h-4 fill-white" />
          <span>Send Activation Notice</span>
        </button>
      </div>

      <p className="text-[11px] text-gray-400 max-w-md mx-auto">
        For security, WhatsApp activation notices omit the plaintext PIN. Share the Security PIN directly with the host.
      </p>

      <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
        <button
          type="button"
          onClick={onRegisterAnother}
          className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer"
        >
          Register Another Host
        </button>
        <Link
          to="/admin/ladies-list"
          className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-bold text-xs"
        >
          View in Hosts Directory →
        </Link>
      </div>
    </div>
  );
}
