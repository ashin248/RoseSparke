import React from "react";
import {
  Ban,
  Unlock,
  Coins,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileText,
  Eye,
  Phone,
  Video,
  Clock,
  Scale,
  Mail,
} from "lucide-react";
import {
  getReasonTagBadgeClass,
  getEffectiveReportStatus,
  isPublicGrievance,
  formatReportDuration,
  formatSafeDateTime,
} from "../utils/reportFormatters";
import { DEFAULT_APP_AVATAR } from "../../../../utils/imageUpload";

export default function ReportsTableRow({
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
    <tr
      onClick={() => onInspectIncident(report)}
      className={`hover:bg-white/[0.03] transition-colors cursor-pointer ${
        isPending ? "bg-rose-950/15" : ""
      }`}
    >
      {/* 1. Status & Priority */}
      <td className="py-4 px-4 align-top whitespace-nowrap">
        {isPending ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono font-bold text-rose-300">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-ping" />
            <span>PENDING</span>
          </span>
        ) : isBanned ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-950/60 border border-rose-600/40 text-[10px] font-mono font-bold text-rose-300">
            <Ban className="w-3 h-3 text-rose-400" />
            <span>BANNED</span>
          </span>
        ) : isFrozen ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/60 border border-cyan-500/40 text-[10px] font-mono font-bold text-cyan-300">
            <Coins className="w-3 h-3 text-cyan-400" />
            <span>FROZEN</span>
          </span>
        ) : isWarned ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/60 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-300">
            <AlertTriangle className="w-3 h-3 text-amber-400" />
            <span>WARNED</span>
          </span>
        ) : isDismissed ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-500/40 text-[10px] font-mono font-bold text-slate-300">
            <XCircle className="w-3 h-3 text-slate-400" />
            <span>DISMISSED</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/40 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-300">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            <span>RESOLVED</span>
          </span>
        )}
        {isGrievance && (
          <div className="mt-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 text-[9px] font-mono font-bold text-violet-200 uppercase tracking-wider">
              <Scale className="w-2.5 h-2.5 text-violet-300" />
              <span>Public Grievance</span>
            </span>
          </div>
        )}
        <div className="text-[10px] text-gray-500 font-mono mt-1">
          {report.ticketNumber || `#${report.id}`}
        </div>
      </td>

      {/* 2. Reporter / Complainant */}
      <td className="py-4 px-4 align-top">
        {isGrievance ? (
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-violet-600 to-indigo-600 border border-violet-300/30 flex items-center justify-center font-bold text-white text-xs shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="font-bold text-white text-xs truncate">
                {report.complainantName || "Public Complainant"}
              </div>
              {report.complainantEmail && (
                <div className="text-[10px] text-violet-300 font-mono truncate flex items-center gap-1">
                  <Mail className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{report.complainantEmail}</span>
                </div>
              )}
              {report.complainantPhone && (
                <div className="text-[10px] text-gray-400 font-mono">
                  📱 {report.complainantPhone}
                </div>
              )}
              <div className="text-[10px] text-violet-400/90 font-mono">Grievance Desk</div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-pink-600 to-purple-600 border border-white/20 flex items-center justify-center font-bold text-white text-xs shrink-0">
              {(report.hostName || report.reporterName || "H").charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="font-bold text-white text-xs">
                {report.hostName || report.reporterName || "Host"}
              </div>
              <div className="text-[10px] text-pink-400 font-mono">
                {report.reporterRole === "client" ? "Reporting Client" : "Reporting Host"}
              </div>
            </div>
          </div>
        )}
      </td>

      {/* 3. Reported Party / Account */}
      <td className="py-4 px-4 align-top">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <img
              src={DEFAULT_APP_AVATAR}
              alt={report.userName}
              className="w-7 h-7 rounded-xl object-cover border border-white/20 shrink-0"
            />
            <div>
              <div className="font-black text-white text-xs">{report.userName}</div>
              <div className="text-[10px] text-teal-400 font-mono">
                {hasLinkedUser
                  ? `ID: ${client?.userCode || report.userCode || report.userId}`
                  : "Unlinked / Free-text Reference"}
              </div>
            </div>
          </div>

          {hasLinkedUser && (
            <div className="text-[11px] text-gray-400 pl-9 space-y-0.5">
              {report.userPhone && <div>📱 {report.userPhone}</div>}
              <div className="text-[10px] text-amber-400/90 font-mono">
                Balance: 🪙 {formattedCoins} Coins
              </div>
            </div>
          )}
        </div>
      </td>

      {/* 4. Incident Meta & Source */}
      <td className="py-4 px-4 align-top whitespace-nowrap">
        <div className="space-y-1">
          {isGrievance ? (
            <div className="flex items-center gap-1.5 text-xs text-violet-300 font-semibold">
              <Scale className="w-3 h-3 text-violet-400" />
              <span>IT Rules 2021 Form</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-gray-300">
              {report.callType === "audio" ? (
                <Phone className="w-3 h-3 text-cyan-400" />
              ) : (
                <Video className="w-3 h-3 text-purple-400" />
              )}
              <span className="capitalize">{report.callType || "Video"}</span>
              <span>• {formatReportDuration(report.callDuration)}</span>
            </div>
          )}

          <div className="flex items-center gap-1 text-[11px] text-gray-400">
            <Clock className="w-3 h-3 text-gray-500" />
            <span>{formattedTimestamp}</span>
          </div>
        </div>
      </td>

      {/* 5. Violation Reason & Notes */}
      <td className="py-4 px-4 align-top max-w-xs">
        <div className="space-y-1.5">
          <span
            className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase font-mono tracking-wider ${getReasonTagBadgeClass(
              report.reasonTag
            )}`}
          >
            {report.reasonTag || "Violation"}
          </span>

          <div className="text-xs text-gray-200 line-clamp-2 leading-relaxed">
            {report.reason}
          </div>

          {report.notes && (
            <p className="text-[11px] text-gray-400 italic bg-white/5 p-2 rounded-xl border border-white/5 line-clamp-2">
              &ldquo;{report.notes}&rdquo;
            </p>
          )}
        </div>
      </td>

      {/* 6. Moderation Actions */}
      <td className="py-4 px-4 align-top text-right">
        <div className="flex items-center justify-end gap-1.5 flex-wrap">
          {/* Account-level Ban & Freeze actions only when linked to an actual user account */}
          {hasLinkedUser && (
            <>
              {!isBanned ? (
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={(e) => onBanUser(report, e)}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-[11px] flex items-center gap-1 shadow-md shadow-rose-950/40 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Permanently ban user, terminate session & block future logins"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Ban User</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={(e) => onUnbanUser(report, e)}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Reverse ban & pardon user"
                >
                  <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Unban</span>
                </button>
              )}

              {!isFrozen ? (
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={(e) => onFreezeWallet(report, e)}
                  className="px-2.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Confiscate and freeze remaining coin balance"
                >
                  <Coins className="w-3.5 h-3.5" />
                  <span>Freeze</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={(e) => onUnfreezeWallet(report, e)}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Restore and unfreeze coin balance"
                >
                  <Unlock className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Unfreeze</span>
                </button>
              )}
            </>
          )}

          {/* Issue Official Warning (pending reports only) */}
          {report.status === "pending" && onWarnReport && (
            <button
              type="button"
              disabled={isModerating}
              onClick={(e) => onWarnReport(report, e)}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              title="Issue Official Warning (+1 Strike)"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Warn</span>
            </button>
          )}

          {/* Mark Resolved & Dismiss False Report */}
          {report.status !== "resolved" && report.status !== "dismissed" && (
            <>
              <button
                type="button"
                disabled={isModerating}
                onClick={(e) => onResolveReport(report, e)}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                title="Mark incident as resolved"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Resolve</span>
              </button>

              <button
                type="button"
                disabled={isModerating}
                onClick={(e) => onDismissReport?.(report, e)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-500/15 hover:bg-slate-500/25 border border-slate-400/30 text-slate-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                title="Dismiss false report (excludes from 3-strike auto-ban)"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Dismiss</span>
              </button>
            </>
          )}

          {/* Law Enforcement Dossier */}
          {hasLinkedUser && (
            <button
              type="button"
              onClick={(e) => onExportDossier(report.userId, e)}
              disabled={isLoadingDossier}
              className="px-2.5 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
              title="Export Section 79 IT Act Law Enforcement Compliance Audit Dossier"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Dossier</span>
            </button>
          )}

          {/* Details Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInspectIncident(report);
            }}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 hover:text-white cursor-pointer"
            title="Inspect Incident Details"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}
