import React from "react";
import {
  Ban,
  Coins,
  Unlock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileText,
  Phone,
  Video,
  Clock,
  Eye,
  Scale,
} from "lucide-react";
import {
  getReasonTagBadgeClass,
  getEffectiveReportStatus,
  isPublicGrievance,
  formatReportDuration,
  formatSafeDateTime,
} from "../utils/reportFormatters";
import { DEFAULT_APP_AVATAR } from "../../../../utils/imageUpload";

export default function ReportCard({
  report,
  client,
  isLoadingDossier,
  isModerating,
  onBanUser,
  onUnbanUser,
  onFreezeWallet,
  onUnfreezeWallet,
  onResolveReport,
  onDismissReport,
  onWarnReport,
  onExportDossier,
  onInspectIncident,
}) {
  const { isBanned, isFrozen, isPending, isWarned, isDismissed } = getEffectiveReportStatus(
    report,
    client
  );
  const isGrievance = isPublicGrievance(report);
  const hasLinkedUser = Boolean(
    client ||
      report.hasLinkedUserAccount ||
      (!isGrievance && report.userId && report.userId !== "unspecified")
  );
  const formattedCoins = Number(client?.coinBalance ?? 0).toLocaleString();
  const formattedTimestamp = formatSafeDateTime(report.timestamp, report.timestamp || "N/A");

  return (
    <div
      onClick={() => onInspectIncident(report)}
      className={`p-5 rounded-3xl bg-[#0b0b1a]/95 backdrop-blur-xl border transition-all cursor-pointer flex flex-col justify-between space-y-4 hover:scale-[1.01] ${
        isPending
          ? "border-rose-500/50 shadow-xl shadow-rose-950/40 bg-gradient-to-b from-[#160814]/80 to-[#0b0b1a]"
          : isBanned
          ? "border-rose-600/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      {/* Top Status & Reason */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          {isPending ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono font-bold text-rose-300">
              <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
              <span>RED ALERT PENDING</span>
            </div>
          ) : isBanned ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-950/60 border border-rose-600/40 text-[10px] font-mono font-bold text-rose-300">
              <Ban className="w-3 h-3 text-rose-400" />
              <span>BANNED</span>
            </div>
          ) : isFrozen ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-950/60 border border-cyan-500/40 text-[10px] font-mono font-bold text-cyan-300">
              <Coins className="w-3 h-3 text-cyan-400" />
              <span>FROZEN</span>
            </div>
          ) : isWarned ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-950/60 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-300">
              <AlertTriangle className="w-3 h-3 text-amber-400" />
              <span>WARNED</span>
            </div>
          ) : isDismissed ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-500/40 text-[10px] font-mono font-bold text-slate-300">
              <XCircle className="w-3 h-3 text-slate-400" />
              <span>DISMISSED</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-950/40 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-300">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>RESOLVED</span>
            </div>
          )}

          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            {isGrievance && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 text-[9px] font-mono font-bold text-violet-200 uppercase">
                <Scale className="w-2.5 h-2.5 text-violet-300" />
                <span>Grievance</span>
              </span>
            )}
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase font-mono tracking-wider ${getReasonTagBadgeClass(
                report.reasonTag
              )}`}
            >
              {report.reasonTag || "Violation"}
            </span>
          </div>
        </div>

        {/* Reported Party Card */}
        <div className="p-3 rounded-2xl bg-white/5 border border-white/5 flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={DEFAULT_APP_AVATAR}
              alt={report.userName}
              className="w-10 h-10 rounded-xl object-cover border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-black text-white text-sm truncate">{report.userName}</div>
              <div className="text-[10px] text-teal-400 font-mono truncate">
                {hasLinkedUser
                  ? `ID: ${client?.userCode || report.userCode || report.userId}`
                  : report.ticketNumber || "Unlinked Reference"}
              </div>
            </div>
          </div>

          {hasLinkedUser && (
            <div className="text-right shrink-0 font-mono text-[11px] text-amber-300 font-bold">
              🪙 {formattedCoins}
            </div>
          )}
        </div>

        {/* Incident Details & Statement */}
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between text-gray-400 text-[11px] gap-2">
            {isGrievance ? (
              <span className="flex items-center gap-1 text-violet-300 font-mono truncate">
                <Scale className="w-3 h-3 text-violet-400 shrink-0" />
                <span className="truncate">{report.ticketNumber || "IT Rules Grievance"}</span>
              </span>
            ) : (
              <span className="flex items-center gap-1">
                {report.callType === "audio" ? (
                  <Phone className="w-3 h-3 text-cyan-400" />
                ) : (
                  <Video className="w-3 h-3 text-purple-400" />
                )}
                <span className="capitalize">{report.callType || "Video"}</span> • {formatReportDuration(report.callDuration)}
              </span>
            )}
            <span className="flex items-center gap-1 font-mono shrink-0">
              <Clock className="w-3 h-3 text-gray-500" />
              {formattedTimestamp}
            </span>
          </div>

          <div className="text-gray-300 line-clamp-2 leading-relaxed">
            {report.reason}
          </div>

          {report.notes && (
            <p className="text-[11px] text-gray-400 italic bg-black/40 p-2 rounded-xl border border-white/5 line-clamp-2">
              &ldquo;{report.notes}&rdquo;
            </p>
          )}

          {isGrievance ? (
            <div className="pt-2 border-t border-white/5 space-y-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400">Complainant:</span>
                <span className="text-violet-300 font-bold truncate">
                  {report.complainantName || "Public Complainant"}
                </span>
              </div>
              {report.complainantEmail && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-400">Email:</span>
                  <span className="text-gray-200 font-mono truncate">{report.complainantEmail}</span>
                </div>
              )}
              {report.complainantPhone && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-400">Phone:</span>
                  <span className="text-gray-200 font-mono">{report.complainantPhone}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[11px]">
              <span className="text-gray-400">Flagged by:</span>
              <span className="text-pink-400 font-bold">
                {report.hostName || report.reporterName || "Host"}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="pt-2 border-t border-white/10 flex items-center gap-1.5 flex-wrap">
        {hasLinkedUser && (
          <>
            {!isBanned ? (
              <button
                type="button"
                disabled={isModerating}
                onClick={(e) => onBanUser(report, e)}
                className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-md shadow-rose-950/40 cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Permanently Ban User"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Ban User</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isModerating}
                onClick={(e) => onUnbanUser(report, e)}
                className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Unban User"
              >
                <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                <span>Unban</span>
              </button>
            )}

            <button
              type="button"
              onClick={(e) => onExportDossier(report.userId, e)}
              disabled={isLoadingDossier}
              className="py-2 px-3 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-300 font-bold text-xs flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50"
              title="Export Legal Compliance Dossier"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Dossier</span>
            </button>

            {!isFrozen ? (
              <button
                type="button"
                disabled={isModerating}
                onClick={(e) => onFreezeWallet(report, e)}
                className="py-2 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 font-bold text-xs cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Freeze User's Coins"
              >
                <Coins className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isModerating}
                onClick={(e) => onUnfreezeWallet(report, e)}
                className="py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-xs cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Unfreeze User's Coins"
              >
                <Unlock className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        )}

        {report.status === "pending" && onWarnReport && (
          <button
            type="button"
            disabled={isModerating}
            onClick={(e) => onWarnReport(report, e)}
            className="py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-bold text-xs flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Issue Official Warning (+1 Strike)"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Warn</span>
          </button>
        )}

        {report.status !== "resolved" && report.status !== "dismissed" && (
          <>
            <button
              type="button"
              disabled={isModerating}
              onClick={(e) => onResolveReport(report, e)}
              className="py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-xs cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Mark Resolved"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={isModerating}
              onClick={(e) => onDismissReport?.(report, e)}
              className="py-2 px-3 rounded-xl bg-slate-500/15 hover:bg-slate-500/25 border border-slate-400/30 text-slate-300 font-bold text-xs flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Dismiss False Report (excludes from 3-strike auto-ban)"
            >
              <XCircle className="w-3.5 h-3.5" />
              {!hasLinkedUser && <span>Dismiss</span>}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInspectIncident(report);
          }}
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 hover:text-white cursor-pointer"
          title="Inspect Details"
        >
          <Eye className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
