/**
 * RoseSparke Host Quick Actions Component
 *
 * Features:
 * - Available wallet balance
 * - Instant withdrawal / transfer action (server-configured minimum, 0% fee)
 * - Linked payout method
 * - Security PIN management
 * - Active payout request & recent transfer history
 */

import React from "react";
import { Building2, KeyRound, Lock, Check, X, Clock } from "lucide-react";

import { triggerHaptic } from "../../../utils/haptics";
import { UPI_VPA_REGEX } from "../../../utils/payoutValidation";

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
          <span>Transferred</span>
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
  payoutMinAmount = 300,
  onOpenWithdrawModal,
  onOpenEditPayoutModal,
  onOpenChangePinModal,
}) {
  const balanceValue = Number(activeHost?.walletBalance ?? 0);
  const balance = Number.isFinite(balanceValue) ? Math.max(0, balanceValue) : 0;
  const minWithdraw =
    Number.isFinite(Number(payoutMinAmount)) && Number(payoutMinAmount) >= 1
      ? Math.floor(Number(payoutMinAmount))
      : 300;

  const formattedBalance = balance.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const hasPin = activeHost?.hasPin !== false;

  const bankAccount = String(activeHost?.bankAccount ?? "").trim();
  const bankLast4 = String(activeHost?.bankAccountLast4 || bankAccount.slice(-4)).slice(-4);
  const ifsc = String(activeHost?.ifsc ?? "").trim();
  const upiVpa = String(
    activeHost?.upiId ||
      (UPI_VPA_REGEX.test(String(activeHost?.gpayNumber || "").trim())
        ? activeHost.gpayNumber
        : "")
  ).trim();

  const preferUpi = activeHost?.preferredPayoutMethod === "upi" && Boolean(upiVpa);
  const showBankAsDefault = !preferUpi && bankAccount.length > 0;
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

  const handleWithdraw = () => {
    triggerHaptic(15);
    onOpenWithdrawModal?.();
  };

  const handleEditPayout = () => {
    triggerHaptic(10);
    onOpenEditPayoutModal?.();
  };

  const handleChangePin = () => {
    triggerHaptic(10);
    onOpenChangePinModal?.();
  };

  return (
    <div className="space-y-3">
      {/* 1. Available Balance Card */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#290c58] via-[#350d68] to-[#450d5e] border border-purple-500/50 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-purple-200/90 font-bold text-sm block">
              Available Balance
            </span>

            <div className="text-3xl font-black text-white tracking-tight my-0.5">
              ₹{formattedBalance}
            </div>

            <span className="text-xs text-purple-300 font-medium">
              Min ₹{minWithdraw} • Zero Fee Payout
            </span>
          </div>

          <button
            type="button"
            onClick={handleWithdraw}
            className="py-2 px-5 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold text-xs shadow-lg shadow-orange-950/50 transition-all cursor-pointer active:scale-95"
          >
            Transfer
          </button>
        </div>
      </div>

      {/* 2. Configured Payout Details Card */}
      <div className="p-3.5 rounded-2xl bg-[#090b1c] border border-white/10 flex items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
            <Building2 className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <span className="text-xs text-gray-400 font-medium block">
              {showBankAsDefault
                ? "Bank Account Transfer"
                : upiVpa
                  ? "Google Pay / UPI"
                  : "Payout Method"}
            </span>

            <div className="text-sm font-black text-white truncate">
              {showBankAsDefault ? (
                <span>
                  ••••{bankLast4}
                  {ifsc && (
                    <span className="text-xs text-purple-300 font-mono"> ({ifsc})</span>
                  )}
                </span>
              ) : (
                upiVpa || "Not Linked"
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleEditPayout}
          className="px-3 py-1 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 text-xs font-bold hover:bg-purple-900/80 transition-colors cursor-pointer shrink-0"
        >
          Change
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
          onClick={handleChangePin}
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
              {activePayoutRequest.method || "Payout method"}
              {activePayoutRequest.utr ? ` • UTR: ${activePayoutRequest.utr}` : ""}
            </span>

            <span className="font-mono text-gray-500 shrink-0">
              {activePayoutRequest.time || ""}
            </span>
          </div>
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
