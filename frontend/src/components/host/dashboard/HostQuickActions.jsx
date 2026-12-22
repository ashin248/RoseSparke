/**
 * RoseSparke Host Quick Actions Component
 * Zero-typing mobile payout summary card:
 * - Live available wallet balance + 1-click Instant Withdraw trigger
 * - Verified payout destination summary (Name, UPI ID, masked XXXXXX4821)
 * - Security PIN management & latest transfer status
 */

import React from "react";
import { ShieldCheck, KeyRound, Lock, Check, X, Clock, Zap } from "lucide-react";

import { triggerHaptic } from "../../../utils/haptics";

export function renderPayoutStatusBadge(status, refundedAt = null) {
  const payoutStatus = String(status ?? "").toLowerCase();
  switch (payoutStatus) {
    case "pending":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[9px] font-extrabold">
          <Clock className="w-2.5 h-2.5 text-amber-400" />
          <span>Admin Review</span>
        </span>
      );

    case "processing":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[9px] font-extrabold">
          <span className="w-2 h-2 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
          <span>Processing</span>
        </span>
      );

    case "completed":
    case "transferred":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-extrabold">
          <Check className="w-3 h-3 text-emerald-400" />
          <span>Credited</span>
        </span>
      );

    case "rejected":
    case "failed":
    case "reversed":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[9px] font-extrabold">
          <X className="w-3 h-3 text-rose-400" />
          <span>
            {payoutStatus === "failed"
              ? "Failed"
              : payoutStatus === "reversed"
              ? "Reversed"
              : "Rejected"}
            {refundedAt ? " • Refunded" : ""}
          </span>
        </span>
      );

    default:
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gray-500/15 border border-gray-500/30 text-gray-300 text-[9px] font-extrabold">
          {status || "Unknown"}
        </span>
      );
  }
}

export function HostQuickActions({
  activeHost,
  activePayoutRequest,
  payoutHistory = [],
  payoutMinEnabled = false,
  payoutMinAmount = 1,
  onOpenWalletSheet,
  onOpenChangePinModal,
}) {
  const balanceValue = Number(activeHost?.walletBalance ?? 0);
  const balance = Number.isFinite(balanceValue) ? Math.max(0, balanceValue) : 0;
  const withdrawableWhole = Math.floor(balance);
  const hasMinLimit =
    Boolean(payoutMinEnabled) &&
    Number.isFinite(Number(payoutMinAmount)) &&
    Number(payoutMinAmount) >= 1;
  const minWithdraw = hasMinLimit ? Math.floor(Number(payoutMinAmount)) : 1;

  const formattedBalance = balance.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const hasPin = activeHost?.hasPin !== false;
  const upiId = String(activeHost?.upiId || "").trim();
  const bankLast4 = String(
    activeHost?.bankAccountLast4 ||
      String(activeHost?.bankAccount || "").replace(/\D/g, "").slice(-4)
  )
    .replace(/\D/g, "")
    .slice(-4);
  const maskedAccount =
    activeHost?.maskedBankAccount || (bankLast4 ? `XXXXXX${bankLast4}` : "");
  const holderName = String(
    activeHost?.accountHolderName || activeHost?.bankAccountName || ""
  ).trim();
  const isLinked = Boolean(upiId || maskedAccount);

  const payoutAmountValue = Number(activePayoutRequest?.amount);
  const formattedPayoutAmount = Number.isFinite(payoutAmountValue)
    ? payoutAmountValue.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "0.00";

  const recentTransfers = Array.isArray(payoutHistory)
    ? payoutHistory
        .filter((p) => !activePayoutRequest || p.payoutId !== activePayoutRequest.payoutId)
        .slice(0, 4)
    : [];

  return (
    <div className="space-y-3">
      {/* 1. Available Balance Card */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#290c58] via-[#350d68] to-[#450d5e] border border-purple-500/50 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-purple-200/90 font-bold text-sm block">
              Available Balance
            </span>

            <div className="text-3xl font-black text-white tracking-tight my-0.5">
              ₹{formattedBalance}
            </div>

            <span className="text-xs text-purple-300 font-medium">
              {hasMinLimit
                ? `Min ₹${minWithdraw} · Instant Transfer`
                : "Instant Transfer · 0% Fee"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              onOpenWalletSheet?.();
            }}
            className="py-2.5 px-4 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold text-xs shadow-lg shadow-orange-950/50 transition-all cursor-pointer active:scale-95 flex items-center gap-1.5 shrink-0"
          >
            <Zap className="w-3.5 h-3.5 fill-white text-white" />
            <span>
              {isLinked
                ? `Withdraw ₹${withdrawableWhole.toLocaleString("en-IN")}`
                : "Link Bank"}
            </span>
          </button>
        </div>
      </div>

      {/* 2. Verified Bank / UPI Summary Card (Zero-Typing) */}
      <div className="p-3.5 rounded-2xl bg-[#090b1c] border border-white/10 flex items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <span className="text-xs text-gray-400 font-medium block">
              {isLinked ? "Verified Payout Account" : "Instant Bank Verification"}
            </span>

            {isLinked ? (
              <div className="space-y-0.5">
                {holderName && (
                  <div className="text-xs font-bold text-white truncate">{holderName}</div>
                )}
                <div className="text-xs font-mono text-gray-300 truncate">
                  {maskedAccount || upiId}
                </div>
              </div>
            ) : (
              <div className="text-xs font-bold text-emerald-300">
                ₹1 instant check · auto-refunded
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onOpenWalletSheet?.({ changeAccount: isLinked });
          }}
          className="px-3 py-1.5 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 text-xs font-bold hover:bg-purple-900/80 transition-colors cursor-pointer shrink-0"
        >
          {isLinked ? "Change" : "Link"}
        </button>
      </div>

      {/* 3. Security Login PIN Card */}
      <div className="p-3.5 rounded-2xl bg-[#090b1c] border border-white/10 flex items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <span className="text-xs text-gray-400 font-medium block">
              Security Login PIN
            </span>

            <div className="text-sm font-black text-white tracking-widest flex items-center gap-2">
              <span>{hasPin ? "••••" : "Not set"}</span>

              {hasPin && (
                <span className="text-[10px] font-semibold tracking-normal text-cyan-300/90 bg-cyan-500/10 border border-cyan-500/30 px-2 py-0.5 rounded-full">
                  PIN Protected
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onOpenChangePinModal?.();
          }}
          className="px-3 py-1 rounded-full bg-cyan-950/80 border border-cyan-500/50 text-cyan-300 text-xs font-bold flex items-center gap-1.5 shadow-sm hover:bg-cyan-900/80 transition-colors cursor-pointer shrink-0"
        >
          <Lock className="w-3 h-3 text-cyan-400" />
          <span>{hasPin ? "Change PIN" : "Set PIN"}</span>
        </button>
      </div>

      {/* 4. Latest Payout Request Status */}
      {activePayoutRequest && (
        <div className="p-2.5 rounded-xl bg-[#090918] border border-pink-500/30 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-white">
              Latest Transfer: ₹{formattedPayoutAmount}
            </span>

            {renderPayoutStatusBadge(
              activePayoutRequest.status,
              activePayoutRequest.refundedAt
            )}
          </div>

          <div className="text-[10px] text-gray-400 flex items-center justify-between gap-2">
            <span className="truncate">
              {activePayoutRequest.method || "UPI"}
              {activePayoutRequest.utr ? ` • UTR: ${activePayoutRequest.utr}` : ""}
            </span>

            <span className="font-mono text-gray-500 shrink-0">
              {activePayoutRequest.time || ""}
            </span>
          </div>

          {activePayoutRequest.failureReason &&
            ["failed", "rejected", "reversed"].includes(
              String(activePayoutRequest.status || "").toLowerCase()
            ) && (
              <p className="text-[10px] text-rose-300/90 leading-snug pt-0.5">
                {activePayoutRequest.gatewayStatusCode === "ERROR_SELECTING_FUND_SOURCE" ||
                /fund source|account configuration/i.test(String(activePayoutRequest.failureReason))
                  ? "Rejected by payout gateway (fund source not configured) — safely refunded to wallet."
                  : activePayoutRequest.failureReason}
              </p>
            )}
        </div>
      )}

      {/* 5. Recent Payouts History */}
      {recentTransfers.length > 0 && (
        <div className="p-3 rounded-2xl bg-[#070815] border border-white/10 space-y-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
            Recent Payout Transfers
          </span>
          <div className="space-y-1.5">
            {recentTransfers.map((item) => (
              <div
                key={item.payoutId || item.id}
                className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-white/5 last:border-b-0"
              >
                <div className="min-w-0">
                  <span className="text-white font-bold block">
                    ₹{Number(item.amount || 0).toFixed(2)}
                  </span>
                  <span className="text-[10px] text-gray-500 truncate block">
                    {item.method}
                    {item.utr ? ` • UTR: ${item.utr}` : ""}
                  </span>
                </div>
                <div className="text-right shrink-0 space-y-0.5">
                  {renderPayoutStatusBadge(item.status, item.refundedAt)}
                  <span className="text-[9px] text-gray-500 font-mono block">
                    {item.time}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default HostQuickActions;
