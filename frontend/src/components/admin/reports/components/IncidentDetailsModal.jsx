import React from "react";
import {
  ShieldAlert,
  X,
  FileText,
  Ban,
  Unlock,
  Coins,
  CheckCircle2,
} from "lucide-react";
import { DEFAULT_APP_AVATAR } from "../../../../utils/imageUpload";

export default function IncidentDetailsModal({
  inspectIncident,
  client,
  isLoadingDossier,
  onClose,
  onBanUser,
  onUnbanUser,
  onFreezeWallet,
  onUnfreezeWallet,
  onResolveReport,
  onExportDossier,
}) {
  if (!inspectIncident) return null;

  const isIncidentBanned =
    inspectIncident.status === "banned" || Boolean(client?.isBanned);
  const isIncidentFrozen =
    inspectIncident.status === "frozen" || Boolean(client?.isWalletFrozen);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="max-w-lg w-full max-h-[90vh] overflow-y-auto bg-[#0a0a14] border border-rose-500/50 rounded-3xl p-6 sm:p-7 space-y-5 shadow-2xl shadow-rose-950/60 animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <ShieldAlert className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h3 className="text-lg font-black text-white">Incident Forensic Snapshot</h3>
              <p className="text-[11px] text-gray-400 font-mono">
                Incident ID: {inspectIncident.id} • {inspectIncident.timestamp}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Caller Profile Snapshot */}
        <div className="p-4 rounded-2xl bg-[#030308] border border-white/10 space-y-3">
          <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider font-mono">
            Offending Caller Profile
          </div>
          <div className="flex items-center gap-3">
            {(inspectIncident.userAvatar || client?.avatar) ? (
              <img
                src={inspectIncident.userAvatar || client?.avatar}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = DEFAULT_APP_AVATAR;
                }}
                alt={inspectIncident.userName}
                className="w-14 h-14 rounded-2xl object-cover border border-white/20"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-600 border border-white/20 flex items-center justify-center font-bold text-white text-lg shrink-0">
                {(inspectIncident.userName || "U").charAt(0).toUpperCase()}
              </div>
            )}
            <div className="space-y-0.5">
              <div className="text-base font-black text-white">
                {inspectIncident.userName}
              </div>
              <div className="text-xs text-gray-400 font-mono">
                User ID: {inspectIncident.userId}
              </div>
              <div className="text-xs text-gray-300">
                Phone: {inspectIncident.userPhone || client?.phone || "N/A"}
              </div>
              <div className="text-xs text-gray-300">
                Email: {inspectIncident.userEmail || client?.email || "N/A"}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-xs font-mono">
            <div className="p-2 rounded-xl bg-white/5">
              <div className="text-gray-400 text-[10px]">Current Coin Balance</div>
              <div className="text-emerald-400 font-bold text-sm">
                🪙 {client?.coinBalance ?? 0} Coins
              </div>
            </div>
            <div className="p-2 rounded-xl bg-white/5">
              <div className="text-gray-400 text-[10px]">Account Status</div>
              <div className="text-rose-400 font-bold text-sm uppercase">
                {isIncidentBanned ? "Banned" : "Active"}
              </div>
            </div>
          </div>
        </div>

        {/* Reporting Host & Call Details */}
        <div className="p-4 rounded-2xl bg-[#030308] border border-white/10 space-y-2 text-xs">
          <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider font-mono">
            Incident &amp; Call Parameters
          </div>
          <div className="flex justify-between text-gray-300">
            <span>Flagged by Host:</span>
            <span className="font-bold text-white">{inspectIncident.hostName}</span>
          </div>
          <div className="flex justify-between text-gray-300">
            <span>Call Type:</span>
            <span className="font-mono text-white capitalize">{inspectIncident.callType || "Video"} Call</span>
          </div>
          <div className="flex justify-between text-gray-300">
            <span>Call Duration Before Drop:</span>
            <span className="font-mono text-white">{inspectIncident.callDuration} mins</span>
          </div>
          <div className="flex justify-between text-gray-300">
            <span>Violation Tag:</span>
            <span className="font-mono text-rose-400 font-bold">{inspectIncident.reasonTag || "Violation"}</span>
          </div>
        </div>

        {/* Host Notes Statement */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block font-mono">
            Host Statement &amp; Reason:
          </label>
          <div className="p-3 rounded-2xl bg-white/5 border border-white/10 text-xs text-gray-200 leading-relaxed">
            <strong className="text-white block mb-1">{inspectIncident.reason}</strong>
            {inspectIncident.notes && (
              <p className="text-gray-300 italic">&ldquo;{inspectIncident.notes}&rdquo;</p>
            )}
          </div>
        </div>

        {/* Forensic Actions */}
        <div className="pt-2 space-y-2.5">
          {/* Law Enforcement Dossier Quick Generator */}
          <button
            type="button"
            onClick={() => onExportDossier(inspectIncident.userId)}
            disabled={isLoadingDossier}
            className="w-full py-2.5 rounded-2xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-violet-400" />
            <span>
              {isLoadingDossier
                ? "Generating Dossier..."
                : "Generate Law Enforcement Compliance Dossier (Section 79)"}
            </span>
          </button>

          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            {!isIncidentBanned ? (
              <button
                type="button"
                onClick={() => {
                  onBanUser(inspectIncident);
                  onClose();
                }}
                className="w-full sm:flex-1 py-3 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-950/60 cursor-pointer active:scale-[0.98]"
              >
                <Ban className="w-4 h-4" />
                <span>Permanent Ban</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onUnbanUser(inspectIncident);
                  onClose();
                }}
                className="w-full sm:flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-gray-200 font-black text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
              >
                <Unlock className="w-4 h-4 text-emerald-400" />
                <span>Pardon &amp; Unban</span>
              </button>
            )}

            {!isIncidentFrozen ? (
              <button
                type="button"
                onClick={() => {
                  onFreezeWallet(inspectIncident);
                  onClose();
                }}
                className="w-full sm:flex-1 py-3 rounded-2xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-300 font-black text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
              >
                <Coins className="w-4 h-4" />
                <span>Freeze Wallet</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onUnfreezeWallet(inspectIncident);
                  onClose();
                }}
                className="w-full sm:flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-gray-200 font-black text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
              >
                <Unlock className="w-4 h-4 text-cyan-400" />
                <span>Unfreeze Wallet</span>
              </button>
            )}

            {inspectIncident.status !== "resolved" && (
              <button
                type="button"
                onClick={() => {
                  onResolveReport(inspectIncident);
                  onClose();
                }}
                className="w-full sm:w-auto py-3 px-4 rounded-2xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-black text-xs flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Resolve</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
