import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ShieldAlert,
  LogOut,
  CheckCircle2,
  AlertCircle,
  X,
} from "lucide-react";
import { triggerHaptic } from "../../../../utils/haptics";

export default function ReportsHeader({
  pendingCount,
  notice,
  onDismissNotice,
  onSignOut,
}) {
  const noticeMessage = typeof notice === "string" ? notice : notice?.message;
  const noticeType = typeof notice === "string" ? "success" : notice?.type || "success";
  const isError = noticeType === "error";

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#0d0d1a]/90 backdrop-blur-xl border-b border-white/10 px-4 sm:px-8 py-3.5 transition-all">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/admin/dashboard"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
              title="Return to Admin Dashboard"
              onClick={() => triggerHaptic(10)}
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>

            <Link to="/" className="flex items-center gap-2 group" title="RoseSparke">
              <img
                src="/rosesparke.logoMain.png"
                alt="RoseSparke"
                className="h-8 sm:h-9 w-auto object-contain drop-shadow-[0_2px_12px_rgba(244,63,94,0.4)] group-hover:scale-105 transition-transform"
              />
              <span className="text-base sm:text-lg font-bold tracking-tight text-white hidden xs:inline">
                Rose<span className="text-rose-400">Sparke</span>
              </span>
            </Link>

            {/* Red Alert Pill */}
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-xs font-mono font-bold text-rose-300 shadow-sm shadow-rose-950/40">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
              <span>Abuse Reports &amp; Moderation Portal</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {pendingCount > 0 && (
              <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-600/25 border border-rose-500/50 text-xs font-bold text-rose-200 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
                <span>{pendingCount} Red Alerts Pending</span>
              </div>
            )}

            <Link
              to="/admin/clients-list"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white transition-all"
            >
              <span>Users Directory</span>
            </Link>

            <button
              type="button"
              onClick={onSignOut}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/30 text-rose-300 hover:text-rose-200 text-xs font-bold transition-all cursor-pointer"
              title="Sign Out of Admin"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Floating Flash Notice */}
      {noticeMessage && (
        <div
          role={isError ? "alert" : "status"}
          aria-live={isError ? "assertive" : "polite"}
          className={`fixed top-16 right-4 z-50 max-w-md p-3.5 rounded-2xl backdrop-blur-xl border text-xs font-medium shadow-2xl flex items-center gap-2.5 ${
            isError
              ? "bg-rose-950/95 border-rose-500/50 text-rose-200"
              : "bg-gradient-to-r from-emerald-950/90 to-[#0F0F22]/90 border-emerald-500/50 text-emerald-300"
          }`}
        >
          {isError ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug flex-1">{noticeMessage}</span>
          {onDismissNotice && (
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Dismiss notification"
              className="text-white/60 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </>
  );
}
