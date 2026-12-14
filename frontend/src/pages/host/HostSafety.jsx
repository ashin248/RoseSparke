/**
 * RoseSparke Host Safety Page
 * Host safety standards, blocked callers management (view & unblock),
 * emergency moderation triggers, and protection guidelines.
 */

import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  ShieldAlert,
  ArrowLeft,
  ShieldCheck,
  UserX,
  AlertTriangle,
  Lock,
  RefreshCw,
  UserCheck,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useHostWorkspace } from "../../context/HostWorkspaceContext";
import hostApi from "../../services/host/hostApi";
import { triggerHaptic } from "../../utils/haptics";
import { DEFAULT_APP_AVATAR } from "../../utils/imageUpload";

function formatBlockedDate(value) {
  if (!value) return "";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

export function HostSafety() {
  const d = useHostWorkspace();
  const activeHost = d.activeHost;
  const hostId = activeHost?.id || "";

  const [blockedCallers, setBlockedCallers] = useState([]);
  const [isLoadingBlocked, setIsLoadingBlocked] = useState(false);
  const [blockedError, setBlockedError] = useState("");
  const [confirmUnblockId, setConfirmUnblockId] = useState(null);
  const [unblockingId, setUnblockingId] = useState(null);
  const [actionFeedback, setActionFeedback] = useState("");

  const loadBlockedCallers = useCallback(async () => {
    if (!hostId) return;
    setIsLoadingBlocked(true);
    setBlockedError("");
    try {
      const res = await hostApi.getBlockedCallers(hostId);
      if (res?.success && Array.isArray(res.blockedCallers)) {
        setBlockedCallers(res.blockedCallers);
      } else {
        setBlockedError(res?.message || "Unable to load blocked callers list.");
      }
    } catch (err) {
      setBlockedError(err?.message || "Unable to load blocked callers list.");
    } finally {
      setIsLoadingBlocked(false);
    }
  }, [hostId]);

  useEffect(() => {
    loadBlockedCallers();
  }, [loadBlockedCallers]);

  if (!hostId) return null;

  const hasActiveCaller = Boolean(d.store?.activeCallEvent?.callerId);

  const handleConfirmUnblock = async (caller) => {
    if (!caller?.callerId || unblockingId) return;
    setUnblockingId(caller.callerId);
    setBlockedError("");
    setActionFeedback("");
    triggerHaptic(15);

    try {
      const res = await hostApi.unblockCaller(hostId, caller.callerId);
      if (!res?.success) {
        setBlockedError(res?.message || "Failed to unblock caller.");
        triggerHaptic(20);
        return;
      }

      setBlockedCallers((prev) =>
        prev.filter((item) => String(item.callerId) !== String(caller.callerId))
      );
      setConfirmUnblockId(null);
      setActionFeedback(`${caller.nickname || "Caller"} has been unblocked.`);
      triggerHaptic([15, 25]);
    } catch (err) {
      setBlockedError(err?.message || "Failed to unblock caller.");
      triggerHaptic(20);
    } finally {
      setUnblockingId(null);
    }
  };

  return (
    <div className="w-full space-y-4 p-2 sm:p-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              d.navigate("/host/dashboard");
            }}
            aria-label="Back to Dashboard"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-rose-500" />
            <h1 className="text-xl font-black text-white tracking-tight">
              Host Safety &amp; Moderation
            </h1>
          </div>
        </div>
      </div>

      {/* Safety Notice Card */}
      <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 space-y-2 shadow-lg">
        <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
          <AlertTriangle className="w-4 h-4" />
          <span>Zero Tolerance Policy</span>
        </div>
        <p className="leading-relaxed text-[11px] text-rose-200/90">
          RoseSparke prioritizes your privacy and protection. You have full authority to end calls,
          report inappropriate callers, and block users at any time without penalty.
        </p>
      </div>

      {/* Blocked Callers Management */}
      <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 space-y-3 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
              <UserX className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-black text-white">Blocked Callers</h2>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-mono font-bold text-gray-300">
                  {blockedCallers.length}
                </span>
              </div>
              <p className="text-[10px] text-gray-400">
                Blocked callers cannot view your profile or ring your workstation.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              loadBlockedCallers();
            }}
            disabled={isLoadingBlocked}
            aria-label="Refresh blocked callers"
            className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-bold text-gray-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingBlocked ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {actionFeedback && (
          <div
            role="status"
            className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{actionFeedback}</span>
          </div>
        )}

        {blockedError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{blockedError}</span>
          </div>
        )}

        {isLoadingBlocked && blockedCallers.length === 0 ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
            <span className="w-6 h-6 border-2 border-rose-500/30 border-t-rose-400 rounded-full animate-spin" />
            <span>Loading blocked callers...</span>
          </div>
        ) : blockedCallers.length === 0 ? (
          <div className="py-6 px-3 text-center rounded-xl border border-dashed border-white/10 bg-white/[0.02] space-y-1">
            <UserCheck className="w-6 h-6 text-emerald-400/80 mx-auto" />
            <p className="text-xs font-semibold text-gray-300">No blocked callers</p>
            <p className="text-[11px] text-gray-500">
              Any caller you block during a call will appear here so you can review or unblock them
              anytime.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {blockedCallers.map((caller) => {
              const isConfirming = confirmUnblockId === caller.callerId;
              const isBusy = unblockingId === caller.callerId;
              const blockedDateLabel = formatBlockedDate(caller.blockedAt);

              return (
                <div
                  key={caller.callerId}
                  className="p-3 rounded-2xl bg-[#0c0d1c] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={DEFAULT_APP_AVATAR}
                      alt={caller.nickname || "Caller"}
                      className="w-10 h-10 rounded-full object-cover ring-1 ring-rose-500/40 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-white truncate">
                          {caller.nickname || "Caller"}
                        </span>
                        {caller.userCode && (
                          <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 font-mono text-[10px] text-gray-400">
                            {caller.userCode}
                          </span>
                        )}
                        {caller.isBanned && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[9px] font-bold text-rose-300">
                            Platform Banned
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-400 truncate mt-0.5">
                        {caller.reason || "Blocked by Host"}
                      </p>
                      {blockedDateLabel && (
                        <span className="text-[10px] text-gray-500 font-mono block">
                          Blocked on {blockedDateLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmUnblock(caller)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? "Unblocking..." : "Confirm Unblock"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmUnblockId(null)}
                          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-[11px] font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(10);
                          setActionFeedback("");
                          setConfirmUnblockId(caller.callerId);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-emerald-500/15 border border-white/10 hover:border-emerald-500/40 text-gray-200 hover:text-emerald-300 text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        Unblock
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Safety Features */}
      <div className="space-y-2">
        <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
            <UserX className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white">Instant Block &amp; Disconnect</h4>
            <p className="text-[10px] text-gray-400">
              Ends an active call immediately and prevents the blocked caller from reaching your
              account again.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white">Account &amp; Moderation Enforcement</h4>
            <p className="text-[10px] text-gray-400">
              Reports are logged directly to Admin Trust &amp; Safety for account restriction or
              permanent ban review.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white">Earnings Protection</h4>
            <p className="text-[10px] text-gray-400">
              You retain all valid INR earnings accrued up to the moment of a safety disconnect.
            </p>
          </div>
        </div>
      </div>

      {/* Trigger Action: Live Call Emergency Report OR Offline Grievance Portal */}
      {hasActiveCaller ? (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            d.setShowReportModal(true);
          }}
          className="w-full py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2"
        >
          <ShieldAlert className="w-4 h-4" />
          <span>File Emergency Safety Report</span>
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-center text-[11px] text-gray-400">
            Live emergency reporting is available during an active call. For past incidents or
            offline complaints, use the Grievance Portal:
          </p>
          <Link
            to="/grievance"
            className="w-full py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all flex items-center justify-center gap-2"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>Report Past Incident via Grievance Portal</span>
          </Link>
        </div>
      )}
    </div>
  );
}

export default HostSafety;
