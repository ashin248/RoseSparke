import React from "react";
import {
  ShieldAlert,
  X,
  FileText,
  Ban,
  Unlock,
  Coins,
  CheckCircle2,
  XCircle,
  Scale,
  AlertTriangle,
} from "lucide-react";
import { DEFAULT_APP_AVATAR } from "../../../../utils/imageUpload";
import {
  getEffectiveReportStatus,
  isPublicGrievance,
  formatReportDuration,
  formatSafeDateTime,
} from "../utils/reportFormatters";

export default function IncidentDetailsModal({
  inspectIncident,
  client,
  isLoadingDossier,
  isModerating,
  onClose,
  onBanUser,
  onUnbanUser,
  onFreezeWallet,
  onUnfreezeWallet,
  onResolveReport,
  onDismissReport,
  onWarnReport,
  onExportDossier,
}) {
  if (!inspectIncident) return null;

  const { isBanned: isIncidentBanned, isFrozen: isIncidentFrozen } =
    getEffectiveReportStatus(inspectIncident, client);
  const isGrievance = isPublicGrievance(inspectIncident);
  const hasLinkedUser = Boolean(
    client ||
      inspectIncident.hasLinkedUserAccount ||
      (!isGrievance && inspectIncident.userId && inspectIncident.userId !== "unspecified")
  );
  const formattedCoins = Number(client?.coinBalance ?? 0).toLocaleString();
  const formattedTimestamp = formatSafeDateTime(
    inspectIncident.timestamp,
    inspectIncident.timestamp || "N/A"
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="incident-details-title"
        className="max-w-lg w-full max-h-[90vh] overflow-y-auto bg-[#0a0a14] border border-rose-500/50 rounded-3xl p-6 sm:p-7 space-y-5 shadow-2xl shadow-rose-950/60"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                isGrievance
                  ? "bg-violet-500/20 border border-violet-400/40 text-violet-300"
                  : "bg-rose-500/20 border border-rose-500/40 text-rose-400"
              }`}
            >
              {isGrievance ? (
                <Scale className="w-6 h-6" />
              ) : (
                <ShieldAlert className="w-6 h-6 animate-pulse" />
              )}
            </div>
            <div>
              <h3 id="incident-details-title" className="text-lg font-black text-white">
                {isGrievance ? "Statutory Grievance Record" : "Incident Forensic Snapshot"}
              </h3>
              <p className="text-[11px] text-gray-400 font-mono">
                {inspectIncident.ticketNumber
                  ? `Ticket: ${inspectIncident.ticketNumber}`
                  : `Incident ID: ${inspectIncident.id}`}{" "}
                • {formattedTimestamp}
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

        {/* Complainant Contact Details (Public Grievance) */}
        {isGrievance && (
          <div className="p-4 rounded-2xl bg-violet-950/25 border border-violet-500/30 space-y-2 text-xs">
            <div className="text-[11px] font-bold text-violet-300 uppercase tracking-wider font-mono">
              Complainant Contact Details (IT Rules 2021)
            </div>
            <div className="flex justify-between gap-2 text-gray-300">
              <span>Full Name:</span>
              <span className="font-bold text-white">
                {inspectIncident.complainantName || "Not provided"}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-gray-300">
              <span>Contact Email:</span>
              <span className="font-mono text-violet-200">
                {inspectIncident.complainantEmail || "N/A"}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-gray-300">
              <span>Contact Phone:</span>
              <span className="font-mono text-white">
                {inspectIncident.complainantPhone || "Not provided"}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-gray-300">
              <span>Incident Category:</span>
              <span className="font-mono text-rose-300 font-bold">
                {inspectIncident.incidentType || inspectIncident.reasonTag || "General Grievance"}
              </span>
            </div>
          </div>
        )}

        {/* Reported Party Profile Snapshot */}
        <div className="p-4 rounded-2xl bg-[#030308] border border-white/10 space-y-3">
          <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider font-mono">
            {isGrievance ? "Reported Party / Reference" : "Offending Caller Profile"}
          </div>
          <div className="flex items-center gap-3">
            <img
              src={DEFAULT_APP_AVATAR}
              alt={inspectIncident.userName}
              className="w-14 h-14 rounded-2xl object-cover border border-white/20 shrink-0"
            />
            <div className="space-y-0.5">
              <div className="text-base font-black text-white">
                {inspectIncident.userName}
              </div>
              <div className="text-xs text-teal-400 font-mono">
                {hasLinkedUser
                  ? `User ID: ${client?.userCode || inspectIncident.userCode || inspectIncident.userId}`
                  : "No linked user account matched"}
              </div>
              {hasLinkedUser && (
                <>
                  <div className="text-xs text-gray-300">
                    Phone: {inspectIncident.userPhone || client?.phone || "N/A"}
                  </div>
                  <div className="text-[11px] text-violet-300/80">
                    Email protected — open Law Enforcement Dossier (audit-logged) if legally required.
                  </div>
                </>
              )}
            </div>
          </div>

          {hasLinkedUser && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-xs font-mono">
              <div className="p-2 rounded-xl bg-white/5">
                <div className="text-gray-400 text-[10px]">Current Coin Balance</div>
                <div className="text-emerald-400 font-bold text-sm">
                  🪙 {formattedCoins} Coins
                </div>
              </div>
              <div className="p-2 rounded-xl bg-white/5">
                <div className="text-gray-400 text-[10px]">Account Status</div>
                <div
                  className={`font-bold text-sm uppercase ${
                    isIncidentBanned
                      ? "text-rose-400"
                      : isIncidentFrozen
                      ? "text-cyan-400"
                      : "text-emerald-400"
                  }`}
                >
                  {isIncidentBanned
                    ? "Banned"
                    : isIncidentFrozen
                    ? "Frozen"
                    : "Active"}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Reporting Host & Call Details (In-Call Reports Only) */}
        {!isGrievance && (
          <div className="p-4 rounded-2xl bg-[#030308] border border-white/10 space-y-2 text-xs">
            <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider font-mono">
              Incident &amp; Call Parameters
            </div>
            <div className="flex justify-between text-gray-300">
              <span>Flagged by Host:</span>
              <span className="font-bold text-white">
                {inspectIncident.hostName || inspectIncident.reporterName || "Host"}
              </span>
            </div>
            <div className="flex justify-between text-gray-300">
              <span>Call Type:</span>
              <span className="font-mono text-white capitalize">{inspectIncident.callType || "Video"} Call</span>
            </div>
            <div className="flex justify-between text-gray-300">
              <span>Call Duration Before Drop:</span>
              <span className="font-mono text-white">
                {formatReportDuration(inspectIncident.callDuration)}
              </span>
            </div>
            <div className="flex justify-between text-gray-300">
              <span>Violation Tag:</span>
              <span className="font-mono text-rose-400 font-bold">{inspectIncident.reasonTag || "Violation"}</span>
            </div>
          </div>
        )}

        {/* Statement */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block font-mono">
            {isGrievance ? "Grievance Statement:" : "Host Statement & Reason:"}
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
          {hasLinkedUser && (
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
          )}

          <div className="flex flex-col sm:flex-row items-center gap-2.5 flex-wrap">
            {hasLinkedUser && (
              <>
                {!isIncidentBanned ? (
                  <button
                    type="button"
                    disabled={isModerating}
                    onClick={() => onBanUser(inspectIncident, null, onClose)}
                    className="w-full sm:flex-1 py-3 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-950/60 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Permanent Ban</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isModerating}
                    onClick={() => onUnbanUser(inspectIncident, null, onClose)}
                    className="w-full sm:flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-gray-200 font-black text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                  >
                    <Unlock className="w-4 h-4 text-emerald-400" />
                    <span>Pardon &amp; Unban</span>
                  </button>
                )}

                {!isIncidentFrozen ? (
                  <button
                    type="button"
                    disabled={isModerating}
                    onClick={() => onFreezeWallet(inspectIncident, null, onClose)}
                    className="w-full sm:flex-1 py-3 rounded-2xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-300 font-black text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                  >
                    <Coins className="w-4 h-4" />
                    <span>Freeze Wallet</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isModerating}
                    onClick={() => onUnfreezeWallet(inspectIncident, null, onClose)}
                    className="w-full sm:flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-gray-200 font-black text-xs flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                  >
                    <Unlock className="w-4 h-4 text-cyan-400" />
                    <span>Unfreeze Wallet</span>
                  </button>
                )}
              </>
            )}

            {inspectIncident.status === "pending" && onWarnReport && (
              <button
                type="button"
                disabled={isModerating}
                onClick={() => onWarnReport(inspectIncident, null, onClose)}
                className="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] disabled:opacity-50"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Issue Warning</span>
              </button>
            )}

            {inspectIncident.status !== "resolved" && inspectIncident.status !== "dismissed" && (
              <>
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={() => onResolveReport(inspectIncident, null, onClose)}
                  className="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Resolve</span>
                </button>

                <button
                  type="button"
                  disabled={isModerating}
                  onClick={() => onDismissReport?.(inspectIncident, null, onClose)}
                  className="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-slate-600/20 hover:bg-slate-600/30 border border-slate-400/40 text-slate-200 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Dismiss False Report</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
