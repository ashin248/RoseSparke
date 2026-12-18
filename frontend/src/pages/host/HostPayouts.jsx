/**
 * RoseSparke Host Payouts Page
 * Zero-typing mobile payout view: verified account summary (Name, UPI ID, XXXXXX4821),
 * 1-click full-balance instant withdrawal trigger, and live transfer history.
 */

import React from "react";
import {
  ArrowLeft,
  RefreshCw,
  ShieldCheck,
  Wallet,
  Zap,
} from "lucide-react";
import { useHostWorkspace } from "../../context/HostWorkspaceContext";
import { renderPayoutStatusBadge } from "../../components/host/dashboard/HostQuickActions";
import { triggerHaptic } from "../../utils/haptics";

export function HostPayouts() {
  const d = useHostWorkspace();
  const activeHost = d.activeHost;

  if (!activeHost?.id) return null;

  const {
    activePayoutRequest,
    payoutHistory = [],
    isLoadingPayouts = false,
    payoutMinEnabled = false,
    payoutMinAmount = 1,
    isLinked = false,
    refreshHostPayouts,
    openWalletSheet,
  } = d.hostPayouts;

  const balance = Number(activeHost.walletBalance || 0);
  const withdrawableWhole = Math.floor(Math.max(0, balance));
  const hasMinLimit =
    Boolean(payoutMinEnabled) &&
    Number.isFinite(Number(payoutMinAmount)) &&
    Number(payoutMinAmount) >= 1;
  const minWithdraw = hasMinLimit ? Math.floor(Number(payoutMinAmount)) : 1;

  const holderName = String(
    activeHost.accountHolderName || activeHost.bankAccountName || activeHost.name || ""
  ).trim();
  const upiId = String(activeHost.upiId || "").trim();
  const bankLast4 = String(
    activeHost.bankAccountLast4 ||
      String(activeHost.bankAccount || "").replace(/\D/g, "").slice(-4)
  )
    .replace(/\D/g, "")
    .slice(-4);
  const maskedAccount =
    activeHost.maskedBankAccount || (bankLast4 ? `XXXXXX${bankLast4}` : "");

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
            <Zap className="w-5 h-5 fill-amber-400 text-amber-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Instant Payouts</h1>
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

      {/* Available Balance & 1-Click Action Box */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#290c58] via-[#350d68] to-[#450d5e] border border-purple-500/50 shadow-xl space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-purple-200/90 font-bold text-xs block">Available Balance</span>
          <span className="text-[10px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
            {hasMinLimit ? `Min ₹${minWithdraw} • 0% Fee` : "Instant Transfer • 0% Fee"}
          </span>
        </div>
        <div className="text-3xl font-black text-white">
          ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="pt-1">
          <button
            type="button"
            onClick={() => openWalletSheet?.()}
            className="py-2.5 px-5 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold text-xs shadow-lg shadow-orange-950/50 transition-all cursor-pointer active:scale-95 inline-flex items-center gap-1.5"
          >
            <Zap className="w-3.5 h-3.5 fill-white text-white" />
            <span>
              {isLinked
                ? `Withdraw ₹${withdrawableWhole.toLocaleString("en-IN")}`
                : "Link Bank Account"}
            </span>
          </button>
        </div>
      </div>

      {/* Verified Payout Account Card (Read-Only Verified Details) */}
      <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 space-y-3 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Verified Payout Account
            </h2>
          </div>

          {isLinked && (
            <button
              type="button"
              onClick={() => openWalletSheet?.({ changeAccount: true })}
              className="text-[11px] font-medium text-gray-400 hover:text-white underline underline-offset-2 cursor-pointer"
            >
              Change Account
            </button>
          )}
        </div>

        {!isLinked ? (
          <div className="p-4 rounded-xl bg-white/[0.03] border border-dashed border-white/10 text-center space-y-3">
            <p className="text-xs text-gray-300">
              ₹1 instant check · refunded automatically
            </p>
            <button
              type="button"
              onClick={() => openWalletSheet?.()}
              className="px-5 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 text-white text-xs font-black cursor-pointer active:scale-95 transition-all"
            >
              Link Bank Account
            </button>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-400">Name</span>
              <span className="text-white font-bold truncate">{holderName}</span>
            </div>
            {(maskedAccount || upiId) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400">Account</span>
                <span className="text-gray-200 font-mono font-bold truncate">
                  {maskedAccount || upiId}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transfer History */}
      {isLoadingPayouts && payoutHistory.length === 0 ? (
        <div className="py-10 rounded-2xl bg-[#090b1c] border border-white/10 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
          <span className="w-7 h-7 border-2 border-orange-400/30 border-t-orange-400 rounded-full animate-spin" />
          <span>Loading payout transfers...</span>
        </div>
      ) : payoutHistory.length === 0 ? (
        <div className="py-10 px-4 rounded-2xl bg-[#090b1c] border border-dashed border-white/10 text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center mx-auto">
            <Wallet className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-white">No Payout Transfers Yet</h3>
          <p className="text-xs text-gray-400 max-w-xs mx-auto leading-relaxed">
            {hasMinLimit
              ? `Once your wallet reaches ₹${minWithdraw}, tap the wallet balance pill or withdraw button for an instant transfer directly to your bank.`
              : "Whenever you earn balance, tap the wallet balance pill or withdraw button anytime for an instant transfer directly to your bank."}
          </p>
        </div>
      ) : (
        <>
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
