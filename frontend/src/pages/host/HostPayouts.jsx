/**
 * RoseSparke Host Payouts Page
 * Dedicated page for managing withdrawals, linked Bank & UPI accounts (with unlink support),
 * live status refresh for processing payouts, loading spinner, empty state, and deduplicated history.
 */

import React, { useState } from "react";
import {
  Building2,
  ArrowLeft,
  RefreshCw,
  Trash2,
  Smartphone,
  Wallet,
  CheckCircle2,
} from "lucide-react";
import { useHostWorkspace } from "../../context/HostWorkspaceContext";
import { renderPayoutStatusBadge } from "../../components/host/dashboard/HostQuickActions";
import { triggerHaptic } from "../../utils/haptics";
import { UPI_VPA_REGEX } from "../../utils/payoutValidation";

export function HostPayouts() {
  const d = useHostWorkspace();
  const activeHost = d.activeHost;
  const [confirmUnlinkTarget, setConfirmUnlinkTarget] = useState(null);
  const [unlinkNotice, setUnlinkNotice] = useState("");

  if (!activeHost?.id) return null;

  const {
    activePayoutRequest,
    payoutHistory = [],
    isLoadingPayouts = false,
    isUnlinkingPayout = false,
    payoutMinAmount = 300,
    refreshHostPayouts,
    handleUnlinkPayoutMethod,
    setWithdrawError,
    setShowWithdrawModal,
    setShowEditPayoutModal,
    setPayoutFormMethod,
  } = d.hostPayouts;

  const balance = Number(activeHost.walletBalance || 0);
  const minWithdraw =
    Number.isFinite(Number(payoutMinAmount)) && Number(payoutMinAmount) >= 1
      ? Math.floor(Number(payoutMinAmount))
      : 300;

  const resolvedUpi = String(
    activeHost.upiId ||
      (UPI_VPA_REGEX.test(String(activeHost.gpayNumber || "").trim())
        ? activeHost.gpayNumber
        : "")
  ).trim();
  const resolvedBank = String(activeHost.bankAccount || "").trim();
  const bankLast4 = String(activeHost.bankAccountLast4 || resolvedBank.slice(-4)).slice(-4);
  const hasBank = Boolean(resolvedBank);
  const hasUpi = Boolean(resolvedUpi);
  const defaultMethod =
    activeHost.preferredPayoutMethod === "upi" && hasUpi
      ? "upi"
      : activeHost.preferredPayoutMethod === "bank" && hasBank
      ? "bank"
      : hasBank
      ? "bank"
      : hasUpi
      ? "upi"
      : "";

  // Exclude the featured latest transfer so it is never displayed twice
  const olderPayouts = payoutHistory.filter(
    (item) => !activePayoutRequest || item.payoutId !== activePayoutRequest.payoutId
  );

  const hasProcessingOrPending = payoutHistory.some((p) =>
    ["processing", "pending"].includes(String(p.status || "").toLowerCase())
  );

  const handleManualRefresh = () => {
    triggerHaptic(12);
    refreshHostPayouts?.(activeHost.id, { includeDashboard: true, sync: true });
  };

  const handleConfirmUnlink = async (method) => {
    if (typeof handleUnlinkPayoutMethod !== "function") return;
    const res = await handleUnlinkPayoutMethod(method);
    setConfirmUnlinkTarget(null);
    if (res?.success) {
      setUnlinkNotice(
        method === "bank"
          ? "Bank account unlinked successfully."
          : "UPI ID unlinked successfully."
      );
      setTimeout(() => setUnlinkNotice(""), 3500);
    }
  };

  return (
    <div className="w-full space-y-4 p-2 sm:p-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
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
            <Building2 className="w-5 h-5 text-orange-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Payouts &amp; Banking</h1>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={isLoadingPayouts}
          aria-label="Refresh payout status"
          className="px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPayouts ? "animate-spin" : ""}`} />
          <span>{hasProcessingOrPending ? "Sync Status" : "Refresh"}</span>
        </button>
      </div>

      {/* Available Balance Box */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#290c58] via-[#350d68] to-[#450d5e] border border-purple-500/50 shadow-xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-purple-200/90 font-bold text-xs block">Available Balance</span>
          <span className="text-[10px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
            Min ₹{minWithdraw} • 0% Fee
          </span>
        </div>
        <div className="text-3xl font-black text-white">
          ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setWithdrawError("");
              setShowWithdrawModal(true);
            }}
            className="py-2 px-5 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold text-xs shadow-lg shadow-orange-950/50 transition-all cursor-pointer active:scale-95"
          >
            Request Payout Transfer
          </button>
        </div>
      </div>

      {/* Linked Payout Accounts (Bank & UPI with Unlink Support) */}
      <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 space-y-3 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Linked Payout Accounts
          </h2>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setShowEditPayoutModal(true);
            }}
            className="px-3 py-1 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 text-xs font-bold hover:bg-purple-900/80 transition-colors cursor-pointer"
          >
            {hasBank || hasUpi ? "Edit / Add" : "Link Account"}
          </button>
        </div>

        {unlinkNotice && (
          <div
            role="status"
            className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{unlinkNotice}</span>
          </div>
        )}

        {!hasBank && !hasUpi ? (
          <div className="p-3 rounded-xl bg-white/[0.03] border border-dashed border-white/10 text-xs text-gray-400 text-center">
            No Bank Account or UPI ID linked yet. Link one to receive instant payouts.
          </div>
        ) : (
          <div className="space-y-2">
            {/* Bank Account Row */}
            {hasBank && (
              <div className="p-3 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white">Bank Account</span>
                        {defaultMethod === "bank" && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[9px] font-bold text-emerald-300">
                            Default
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-300 font-mono truncate">
                        ••••{bankLast4}
                        {activeHost.ifsc ? ` (${activeHost.ifsc})` : ""}
                      </div>
                      {activeHost.bankAccountName && (
                        <span className="text-[10px] text-gray-500 block truncate">
                          {activeHost.bankAccountName}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setPayoutFormMethod?.("bank");
                        setShowEditPayoutModal(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-bold text-gray-200 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isUnlinkingPayout}
                      onClick={() => setConfirmUnlinkTarget("bank")}
                      aria-label="Unlink Bank Account"
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-rose-300 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmUnlinkTarget === "bank" && (
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-rose-200">Unlink this bank account?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isUnlinkingPayout}
                        onClick={() => handleConfirmUnlink("bank")}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isUnlinkingPayout ? "Removing..." : "Confirm"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUnlinkTarget(null)}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-gray-300 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* UPI ID Row */}
            {hasUpi && (
              <div className="p-3 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                      <Smartphone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white">UPI ID</span>
                        {defaultMethod === "upi" && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[9px] font-bold text-emerald-300">
                            Default
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-300 font-mono truncate">{resolvedUpi}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setPayoutFormMethod?.("upi");
                        setShowEditPayoutModal(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-bold text-gray-200 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isUnlinkingPayout}
                      onClick={() => setConfirmUnlinkTarget("upi")}
                      aria-label="Unlink UPI ID"
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-rose-300 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmUnlinkTarget === "upi" && (
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-rose-200">Unlink this UPI ID?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isUnlinkingPayout}
                        onClick={() => handleConfirmUnlink("upi")}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isUnlinkingPayout ? "Removing..." : "Confirm"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUnlinkTarget(null)}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-gray-300 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Loading Spinner */}
      {isLoadingPayouts && payoutHistory.length === 0 ? (
        <div className="py-10 rounded-2xl bg-[#090b1c] border border-white/10 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
          <span className="w-7 h-7 border-2 border-orange-400/30 border-t-orange-400 rounded-full animate-spin" />
          <span>Loading payout transfers...</span>
        </div>
      ) : payoutHistory.length === 0 ? (
        /* Empty State */
        <div className="py-10 px-4 rounded-2xl bg-[#090b1c] border border-dashed border-white/10 text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center mx-auto">
            <Wallet className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-white">No Payout Transfers Yet</h3>
          <p className="text-xs text-gray-400 max-w-xs mx-auto leading-relaxed">
            Once your wallet reaches ₹{minWithdraw}, tap &quot;Request Payout Transfer&quot; above
            for an instant zero-fee transfer to your Bank Account or UPI ID.
          </p>
        </div>
      ) : (
        <>
          {/* Featured Latest Transfer (deduplicated from history list below) */}
          {activePayoutRequest && (
            <div className="p-3.5 rounded-2xl bg-[#090918] border border-pink-500/35 space-y-2 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-500/40 text-[9px] font-extrabold uppercase tracking-wider text-pink-300">
                    Latest Transfer
                  </span>
                  <span className="text-sm font-black text-white">
                    ₹{Number(activePayoutRequest.amount || 0).toFixed(2)}
                  </span>
                </div>
                {renderPayoutStatusBadge(
                  activePayoutRequest.status,
                  activePayoutRequest.refundedAt
                )}
              </div>

              <div className="text-[11px] text-gray-400 flex items-center justify-between gap-2">
                <span className="truncate">
                  {activePayoutRequest.method}
                  {activePayoutRequest.utr ? ` • UTR: ${activePayoutRequest.utr}` : ""}
                </span>
                <span className="font-mono text-gray-500 shrink-0">{activePayoutRequest.time}</span>
              </div>

              {activePayoutRequest.failureReason && (
                <p className="text-[10px] text-rose-400">{activePayoutRequest.failureReason}</p>
              )}

              {["processing", "pending"].includes(
                String(activePayoutRequest.status || "").toLowerCase()
              ) && (
                <div className="pt-1 flex items-center justify-between gap-2 border-t border-white/10">
                  <span className="text-[10px] text-cyan-300/90">
                    {activePayoutRequest.status === "processing"
                      ? "Transfer in flight with Cashfree."
                      : "Queued for Admin approval."}
                  </span>
                  <button
                    type="button"
                    disabled={isLoadingPayouts}
                    onClick={handleManualRefresh}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${isLoadingPayouts ? "animate-spin" : ""}`}
                    />
                    <span>Check Live Status</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Earlier Transfers (strictly excluding activePayoutRequest to prevent duplicate cards) */}
          {olderPayouts.length > 0 && (
            <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  Earlier Transfers
                </h3>
                <span className="text-[10px] font-mono text-gray-500">
                  {olderPayouts.length} {olderPayouts.length === 1 ? "record" : "records"}
                </span>
              </div>
              <div className="divide-y divide-white/5">
                {olderPayouts.map((item) => (
                  <div
                    key={item.payoutId || item.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-white block">
                        ₹{Number(item.amount || 0).toFixed(2)}
                      </span>
                      <span className="text-[11px] text-gray-400 truncate block">
                        {item.method}
                        {item.utr ? ` • UTR: ${item.utr}` : ""}
                      </span>
                      {item.failureReason && (
                        <span className="text-[10px] text-rose-400 block">
                          {item.failureReason}
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      {renderPayoutStatusBadge(item.status, item.refundedAt)}
                      <span className="text-[10px] text-gray-500 font-mono block">
                        {item.time}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default HostPayouts;
