/**
 * RoseSparke Host Mobile Wallet Bottom Sheet
 * Ultra-simple, mobile-first, zero-typing payout sheet:
 * - State A (Not Linked): 1-tap Cashfree Reverse Penny Drop via GPay / PhonePe (₹1 auto-refunded)
 * - State B (Linked): Compact verified details (Name, UPI ID, XXXXXX4821, Balance) + 1-click full-balance withdrawal
 */

import React, { useEffect } from "react";
import {
  X,
  Zap,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  RefreshCw,
  Clock,
} from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";

function formatInrWhole(value) {
  const num = Math.floor(Math.max(0, Number(value) || 0));
  return num.toLocaleString("en-IN");
}

function formatInrExact(value) {
  const num = Math.max(0, Number(value) || 0);
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function resolveMaskedAccount(activeHost) {
  if (activeHost?.maskedBankAccount) return activeHost.maskedBankAccount;
  const last4 = String(
    activeHost?.bankAccountLast4 ||
      String(activeHost?.bankAccount || "").replace(/\D/g, "").slice(-4)
  )
    .replace(/\D/g, "")
    .slice(-4);
  return last4 ? `XXXXXX${last4}` : "";
}

export function HostWalletBottomSheet({
  isOpen,
  onClose,
  activeHost,
  payoutMinAmount = 300,
  // Linking (Reverse Penny Drop)
  isLinked = false,
  isChangingAccount = false,
  setIsChangingAccount,
  linkStatus = "idle",
  linkIntent = null,
  linkError = "",
  onStartBankLink,
  onCheckLinkStatusNow,
  onSimulateDevVerify,
  onCancelLinking,
  // 1-Click Full-Balance Withdrawal
  isWithdrawing = false,
  withdrawError = "",
  withdrawFeedback = null,
  onWithdrawAll,
  onClearFeedback,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !isWithdrawing) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isWithdrawing, onClose]);

  if (!isOpen) return null;

  const minWithdraw =
    Number.isFinite(Number(payoutMinAmount)) && Number(payoutMinAmount) >= 1
      ? Math.floor(Number(payoutMinAmount))
      : 300;
  const rawBalance = Number(activeHost?.walletBalance ?? activeHost?.earningsPending ?? 0);
  const balance = Number.isFinite(rawBalance) && rawBalance > 0 ? rawBalance : 0;
  const withdrawableWhole = Math.floor(balance);
  const canWithdraw = withdrawableWhole >= minWithdraw && !isWithdrawing;

  const holderName = String(
    activeHost?.accountHolderName || activeHost?.bankAccountName || activeHost?.name || "Verified Host"
  ).trim();
  const upiId = String(activeHost?.upiId || "").trim();
  const maskedAccount = resolveMaskedAccount(activeHost);

  const showLinkState = !isLinked || isChangingAccount;
  const isWaitingForUpi = linkStatus === "awaiting_upi" || linkStatus === "polling";
  const isCreatingIntent = linkStatus === "creating";

  const handleBackdropClick = () => {
    if (isWithdrawing) return;
    onClose?.();
  };

  const handlePrimaryLinkClick = () => {
    triggerHaptic(15);
    onStartBankLink?.();
  };

  const handleWithdrawClick = () => {
    if (!canWithdraw) return;
    triggerHaptic([15, 35]);
    onWithdrawAll?.();
  };

  const handleOpenChangeAccount = () => {
    triggerHaptic(10);
    onClearFeedback?.();
    setIsChangingAccount?.(true);
  };

  const handleCancelChangeAccount = () => {
    triggerHaptic(10);
    onCancelLinking?.();
    setIsChangingAccount?.(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm animate-fade-in"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="host-wallet-sheet-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm rounded-t-[28px] sm:rounded-3xl bg-[#090a18] border-t sm:border border-white/15 px-5 pt-3 pb-6 sm:p-6 shadow-[0_-16px_50px_rgba(0,0,0,0.85)] space-y-4 pb-safe"
      >
        {/* Drag Handle (Mobile) */}
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <Zap className="w-4 h-4 fill-amber-400 text-amber-400" />
            </div>
            <h2
              id="host-wallet-sheet-title"
              className="text-base font-black text-white tracking-tight"
            >
              {showLinkState
                ? isChangingAccount
                  ? "Change Payout Account"
                  : "Link Bank Instantly"
                : "Instant Payout"}
            </h2>
          </div>

          <button
            type="button"
            disabled={isWithdrawing}
            onClick={() => onClose?.()}
            aria-label="Close wallet sheet"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* STATE A: NOT LINKED YET (or Re-verifying via Reverse Penny Drop) */}
        {showLinkState ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#0e1024] border border-emerald-500/25 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center mx-auto">
                <Smartphone className="w-6 h-6" />
              </div>

              <p className="text-xs sm:text-sm text-gray-200 font-semibold leading-relaxed">
                Link your bank instantly via GPay / PhonePe (₹1 verification, auto-refunded).
              </p>
            </div>

            {linkError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{linkError}</span>
              </div>
            )}

            {isWaitingForUpi ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/35 flex items-center gap-3">
                  <span className="w-5 h-5 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-cyan-200">
                      Waiting for ₹1 UPI verification...
                    </p>
                    <p className="text-[11px] text-cyan-300/75">
                      Complete ₹1 in GPay / PhonePe — auto-refunded instantly.
                    </p>
                  </div>
                </div>

                {/* Direct Mobile UPI App Intent Triggers */}
                {linkIntent && (
                  <div className="grid grid-cols-3 gap-2">
                    {linkIntent.gpayLink && (
                      <a
                        href={linkIntent.gpayLink}
                        className="py-2.5 px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-center text-xs font-bold text-white transition-colors active:scale-95"
                      >
                        GPay
                      </a>
                    )}
                    {linkIntent.phonepeLink && (
                      <a
                        href={linkIntent.phonepeLink}
                        className="py-2.5 px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-center text-xs font-bold text-white transition-colors active:scale-95"
                      >
                        PhonePe
                      </a>
                    )}
                    {linkIntent.upiLink && (
                      <a
                        href={linkIntent.upiLink}
                        className="py-2.5 px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-center text-xs font-bold text-white transition-colors active:scale-95"
                      >
                        Any UPI
                      </a>
                    )}
                  </div>
                )}

                {linkIntent?.isDevSandbox && typeof onSimulateDevVerify === "function" && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      onSimulateDevVerify();
                    }}
                    className="w-full py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs transition-all active:scale-95 cursor-pointer"
                  >
                    Simulate ₹1 Verification (Dev Sandbox)
                  </button>
                )}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      onCheckLinkStatusNow?.();
                    }}
                    className="text-xs font-bold text-cyan-300 hover:text-cyan-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Check Status</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCancelChangeAccount}
                    className="text-xs font-semibold text-gray-400 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isCreatingIntent}
                  onClick={handlePrimaryLinkClick}
                  className="w-full py-3.5 px-5 rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:opacity-95 text-white font-black text-sm shadow-lg shadow-emerald-950/60 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  {isCreatingIntent ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Opening UPI App...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Link Bank via GPay / PhonePe</span>
                    </>
                  )}
                </button>

                {isChangingAccount && (
                  <button
                    type="button"
                    onClick={handleCancelChangeAccount}
                    className="w-full py-1.5 text-center text-xs font-semibold text-gray-400 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          /* STATE B: LINKED — READY FOR 1-CLICK FULL-BALANCE WITHDRAW */
          <div className="space-y-4">
            {/* Compact Verified Account + Live Balance Card */}
            <div className="p-4 rounded-2xl bg-[#0e1024] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-gray-400 font-medium">Name</span>
                <span className="text-white font-bold truncate max-w-[65%] text-right">
                  {holderName}
                </span>
              </div>

              {upiId && (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-gray-400 font-medium">UPI ID</span>
                  <span className="text-cyan-300 font-mono font-bold truncate max-w-[65%] text-right">
                    {upiId}
                  </span>
                </div>
              )}

              {maskedAccount && (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-gray-400 font-medium">Account</span>
                  <span className="text-gray-200 font-mono font-bold">{maskedAccount}</span>
                </div>
              )}

              <div className="pt-2.5 mt-1 border-t border-white/10 flex items-center justify-between gap-3">
                <span className="text-xs text-gray-300 font-semibold">Available Balance</span>
                <span className="text-xl font-black text-emerald-300 tracking-tight">
                  ₹{formatInrExact(balance)}
                </span>
              </div>
            </div>

            {/* Instant Status Feedback (Processing -> Credited in seconds) */}
            {withdrawFeedback && (
              <div
                role="status"
                className={`p-3 rounded-2xl border text-xs flex items-start gap-2.5 ${
                  withdrawFeedback.status === "completed"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                    : withdrawFeedback.status === "processing"
                    ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-200"
                    : withdrawFeedback.status === "pending"
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-200"
                    : "bg-rose-500/10 border-rose-500/35 text-rose-200"
                }`}
              >
                {withdrawFeedback.status === "completed" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : withdrawFeedback.status === "processing" ? (
                  <span className="w-4 h-4 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin shrink-0 mt-0.5" />
                ) : withdrawFeedback.status === "pending" ? (
                  <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}

                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold">
                    {withdrawFeedback.status === "completed"
                      ? `₹${formatInrWhole(withdrawFeedback.amount)} Credited!`
                      : withdrawFeedback.status === "processing"
                      ? `Processing ₹${formatInrWhole(withdrawFeedback.amount)}...`
                      : withdrawFeedback.status === "pending"
                      ? "Queued for Admin Review"
                      : "Transfer Failed"}
                  </p>
                  {withdrawFeedback.message && (
                    <p className="text-[11px] opacity-85 leading-snug">
                      {withdrawFeedback.message}
                    </p>
                  )}
                  {withdrawFeedback.utr && (
                    <p className="text-[10px] font-mono opacity-80">
                      UTR: {withdrawFeedback.utr}
                    </p>
                  )}
                </div>
              </div>
            )}

            {withdrawError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{withdrawError}</span>
              </div>
            )}

            {/* Single Primary 1-Click Full-Balance Action Button */}
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={!canWithdraw}
                onClick={handleWithdrawClick}
                className="w-full py-3.5 px-5 rounded-full bg-gradient-to-r from-orange-500 via-amber-500 to-orange-500 hover:opacity-95 text-white font-black text-sm shadow-lg shadow-orange-950/60 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isWithdrawing ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Processing Transfer...</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4 fill-white text-white" />
                    <span>Withdraw ₹{formatInrWhole(withdrawableWhole)} Instantly</span>
                  </>
                )}
              </button>

              {withdrawableWhole < minWithdraw && !isWithdrawing && (
                <p className="text-[11px] text-gray-400 text-center">
                  Minimum ₹{minWithdraw} required for instant withdrawal.
                </p>
              )}

              {/* Subtle Change Account Link */}
              <div className="text-center pt-0.5">
                <button
                  type="button"
                  disabled={isWithdrawing}
                  onClick={handleOpenChangeAccount}
                  className="text-[11px] font-medium text-gray-400 hover:text-white underline underline-offset-2 transition-colors cursor-pointer disabled:opacity-40"
                >
                  Change Account
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default HostWalletBottomSheet;
