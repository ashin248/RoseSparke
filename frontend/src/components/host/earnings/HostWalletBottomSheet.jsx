/**
 * RoseSparke Host Mobile Wallet Bottom Sheet
 * Ultra-simple, mobile-first, zero-typing payout sheet:
 * - Portaled to document.body (z-[100]) so it always floats cleanly above top & bottom nav bars
 * - State A (Not Linked / Changing): Single-button bank linking (opens mobile payment app directly)
 * - State B (Linked): Hero balance, compact verified bank card, and 1-tap full-balance withdrawal
 */

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Zap,
  Landmark,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Clock,
  ArrowUpRight,
} from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";
import { useMobileFrameContainer } from "../../common/MobileFrame";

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
  activePayoutRequest = null,
  payoutMinEnabled = false,
  payoutMinAmount = 1,
  // Linking (Reverse Penny Drop)
  isLinked = false,
  isChangingAccount = false,
  setIsChangingAccount,
  linkStatus = "idle",
  linkIntent = null,
  linkError = "",
  onStartBankLink,
  onCheckLinkStatusNow,
  onCancelLinking,
  // 1-Click Full-Balance Withdrawal
  isWithdrawing = false,
  withdrawError = "",
  withdrawFeedback = null,
  onWithdrawAll,
  onClearFeedback,
}) {
  const [dismissedPayoutNoticeId, setDismissedPayoutNoticeId] = useState("");
  const mobileFrameContainer = useMobileFrameContainer();

  useEffect(() => {
    if (!isOpen) return undefined;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !isWithdrawing) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isWithdrawing, onClose]);

  if (!isOpen) return null;

  const hasMinLimit =
    Boolean(payoutMinEnabled) &&
    Number.isFinite(Number(payoutMinAmount)) &&
    Number(payoutMinAmount) >= 1;
  const minWithdraw = hasMinLimit ? Math.floor(Number(payoutMinAmount)) : 1;
  const rawBalance = Number(activeHost?.walletBalance ?? activeHost?.earningsPending ?? 0);
  const balance = Number.isFinite(rawBalance) && rawBalance > 0 ? rawBalance : 0;
  const withdrawableWhole = Math.floor(balance);
  const latestPayoutStatus = String(activePayoutRequest?.status || "").toLowerCase();
  const hasProcessingPayout = latestPayoutStatus === "processing";
  const isRecentRefundedFailure =
    ["failed", "rejected", "reversed"].includes(latestPayoutStatus) &&
    Boolean(activePayoutRequest?.payoutId) &&
    dismissedPayoutNoticeId !== activePayoutRequest.payoutId &&
    (!activePayoutRequest?.createdAt ||
      Date.now() - new Date(activePayoutRequest.createdAt).getTime() <= 24 * 60 * 60 * 1000);
  const persistedPayoutNotice =
    !withdrawFeedback && activePayoutRequest
      ? hasProcessingPayout
        ? {
            status: "processing",
            amount: activePayoutRequest.amount,
            utr: activePayoutRequest.utr || null,
            message: "Transfer in flight with Cashfree — updating automatically...",
          }
        : latestPayoutStatus === "pending"
        ? {
            status: "pending",
            amount: activePayoutRequest.amount,
            message:
              activePayoutRequest.reviewReason ||
              "Your withdrawal is queued for Admin review.",
          }
        : isRecentRefundedFailure
        ? {
            status: "failed",
            amount: activePayoutRequest.amount,
            dismissId: activePayoutRequest.payoutId,
            message:
              activePayoutRequest.gatewayStatusCode === "ERROR_SELECTING_FUND_SOURCE" ||
              /fund source|account configuration/i.test(String(activePayoutRequest.failureReason || ""))
                ? `Last ₹${formatInrWhole(activePayoutRequest.amount)} transfer was rejected by the payout gateway (fund source not configured) and safely refunded to your wallet. Please contact Admin.`
                : activePayoutRequest.failureReason ||
                  `Last ₹${formatInrWhole(activePayoutRequest.amount)} transfer could not be completed and was safely refunded to your wallet.`,
          }
        : null
      : null;
  const displayedFeedback = withdrawFeedback || persistedPayoutNotice;
  const canWithdraw = withdrawableWhole >= minWithdraw && !isWithdrawing && !hasProcessingPayout;

  const holderName = String(
    activeHost?.accountHolderName || activeHost?.bankAccountName || activeHost?.name || "Verified Account"
  ).trim();
  const maskedAccount = resolveMaskedAccount(activeHost);
  const fallbackHandle = String(activeHost?.upiId || "").trim();
  const accountDisplay = maskedAccount || fallbackHandle;

  const showLinkState = !isLinked || isChangingAccount;
  const isWaitingForVerify = linkStatus === "awaiting_upi" || linkStatus === "polling";
  const isCreatingIntent = linkStatus === "creating";
  const primaryLaunchUri =
    linkIntent?.upiLink || linkIntent?.gpayLink || linkIntent?.phonepeLink || "";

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

  const sheetTitle = showLinkState
    ? isChangingAccount
      ? "Change Bank"
      : "Link Bank"
    : "Instant Payout";

  const sheetContent = (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/75 backdrop-blur-md font-sans text-white animate-fade-in"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="host-wallet-sheet-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-h-[88%] overflow-y-auto overscroll-contain rounded-t-[30px] bg-gradient-to-b from-[#13142b] via-[#0c0d1f] to-[#080916] border-t border-white/15 px-5 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom,0px))] shadow-[0_-20px_60px_rgba(0,0,0,0.92)] animate-sheet-up"
      >
        {/* Subtle Top Ambient Accent */}
        <div
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent"
          aria-hidden="true"
        />

        {/* Mobile Grab Handle */}
        <div className="w-11 h-1.5 rounded-full bg-white/20 mx-auto mb-3.5" />

        {/* Sheet Header */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.2)]">
              <Zap className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
            </div>
            <h2
              id="host-wallet-sheet-title"
              className="text-[17px] font-black text-white tracking-tight"
            >
              {sheetTitle}
            </h2>
          </div>

          <button
            type="button"
            disabled={isWithdrawing}
            onClick={() => onClose?.()}
            aria-label="Close wallet sheet"
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-all active:scale-95 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* STATE A: LINK BANK (Single-Tap Direct Mobile Flow) */}
        {showLinkState ? (
          <div className="space-y-5">
            {isWaitingForVerify ? (
              <div className="space-y-4">
                <div className="py-6 px-4 rounded-3xl bg-white/[0.03] border border-cyan-400/20 text-center space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-full bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center">
                    <span className="w-7 h-7 border-[3px] border-cyan-400/25 border-t-cyan-400 rounded-full animate-spin" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-[15px] font-extrabold text-white">
                      Waiting for verification
                    </p>
                    <p className="text-xs text-gray-400">
                      Complete ₹1 in your payment app · auto-refunded
                    </p>
                  </div>
                </div>

                {linkError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{linkError}</span>
                  </div>
                )}

                {primaryLaunchUri && (
                  <a
                    href={primaryLaunchUri}
                    onClick={() => triggerHaptic(15)}
                    className="w-full min-h-[54px] px-5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:brightness-105 text-white font-black text-[15px] shadow-[0_10px_28px_rgba(16,185,129,0.32)] flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                  >
                    <span>Open Payment App</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </a>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      onCheckLinkStatusNow?.();
                    }}
                    className="py-2.5 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-cyan-300 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Check Status</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCancelChangeAccount}
                    className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="py-6 px-4 rounded-3xl bg-gradient-to-b from-emerald-500/[0.08] to-white/[0.02] border border-white/10 text-center space-y-3">
                  <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-emerald-400/20 via-teal-500/15 to-cyan-500/20 border border-emerald-400/30 shadow-[0_0_32px_rgba(16,185,129,0.22)] flex items-center justify-center text-emerald-300">
                    <Landmark className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-base font-extrabold text-white tracking-tight">
                      {isChangingAccount ? "Link a new bank account" : "Link your bank account"}
                    </p>
                    <p className="text-xs text-gray-400">
                      ₹1 instant check · refunded automatically
                    </p>
                  </div>
                </div>

                {linkError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{linkError}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={isCreatingIntent}
                    onClick={handlePrimaryLinkClick}
                    className="w-full min-h-[54px] px-5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:brightness-105 text-white font-black text-[15px] shadow-[0_12px_30px_rgba(16,185,129,0.34)] flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer disabled:opacity-55"
                  >
                    {isCreatingIntent ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Connecting...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4.5 h-4.5" />
                        <span>Link Bank Account</span>
                      </>
                    )}
                  </button>

                  {isChangingAccount && (
                    <button
                      type="button"
                      onClick={handleCancelChangeAccount}
                      className="w-full py-2.5 text-center text-xs font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* STATE B: LINKED — HERO BALANCE + VERIFIED BANK + 1-TAP WITHDRAW */
          <div className="space-y-4">
            {/* Hero Balance Display */}
            <div className="rounded-3xl bg-gradient-to-br from-emerald-500/[0.12] via-[#13152f] to-violet-500/[0.08] border border-emerald-400/20 px-5 py-5 text-center">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-200/70 block">
                Available Balance
              </span>
              <div className="mt-2 text-[38px] leading-none font-black text-white tracking-tight tabular-nums">
                ₹{formatInrExact(balance)}
              </div>
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold bg-white/[0.04] border-white/10 text-gray-300">
                {withdrawableWhole >= minWithdraw ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span className="text-emerald-200">Instant transfer · 0% fee</span>
                  </>
                ) : (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span>
                      {hasMinLimit
                        ? `Minimum ₹${minWithdraw} to withdraw`
                        : "Earn ₹1+ to withdraw"}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Compact Verified Bank Account Row */}
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-400 shrink-0">
                  <Landmark className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-white truncate">
                      {holderName}
                    </span>
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                      aria-label="Verified"
                    />
                  </div>
                  {accountDisplay && (
                    <p className="text-xs font-mono text-gray-400 truncate mt-0.5">
                      {accountDisplay}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={isWithdrawing}
                onClick={handleOpenChangeAccount}
                className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-all active:scale-95 cursor-pointer shrink-0 disabled:opacity-40"
              >
                Change
              </button>
            </div>

            {/* Instant Status Feedback (Live or Persisted Latest Transfer) */}
            {displayedFeedback && (
              <div
                role="status"
                className={`p-3.5 rounded-2xl border text-xs flex items-start justify-between gap-2.5 ${
                  displayedFeedback.status === "completed"
                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-200"
                    : displayedFeedback.status === "processing"
                    ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-200"
                    : displayedFeedback.status === "pending"
                    ? "bg-amber-500/15 border-amber-500/35 text-amber-200"
                    : "bg-rose-500/10 border-rose-500/35 text-rose-200"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {displayedFeedback.status === "completed" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : displayedFeedback.status === "processing" ? (
                    <span className="w-4 h-4 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin shrink-0 mt-0.5" />
                  ) : displayedFeedback.status === "pending" ? (
                    <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}

                  <div className="min-w-0 space-y-0.5">
                    <p className="font-bold">
                      {displayedFeedback.status === "completed"
                        ? `₹${formatInrWhole(displayedFeedback.amount)} Credited!`
                        : displayedFeedback.status === "processing"
                        ? `Processing ₹${formatInrWhole(displayedFeedback.amount)}...`
                        : displayedFeedback.status === "pending"
                        ? "Queued for Review"
                        : "Last Transfer Refunded"}
                    </p>
                    {displayedFeedback.message && (
                      <p className="text-[11px] opacity-90 leading-snug">
                        {displayedFeedback.message}
                      </p>
                    )}
                    {displayedFeedback.utr && (
                      <p className="text-[10px] font-mono opacity-80">
                        UTR: {displayedFeedback.utr}
                      </p>
                    )}
                  </div>
                </div>

                {displayedFeedback.dismissId && (
                  <button
                    type="button"
                    onClick={() => setDismissedPayoutNoticeId(displayedFeedback.dismissId)}
                    aria-label="Dismiss transfer notice"
                    className="text-rose-300/80 hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {withdrawError && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{withdrawError}</span>
              </div>
            )}

            {/* Single Primary 1-Tap Full-Balance Withdraw Button */}
            <button
              type="button"
              disabled={!canWithdraw}
              onClick={handleWithdrawClick}
              className={`w-full min-h-[54px] px-5 rounded-2xl font-black text-[15px] flex items-center justify-center gap-2 transition-all ${
                canWithdraw
                  ? "bg-gradient-to-r from-orange-500 via-amber-500 to-orange-500 hover:brightness-105 text-white shadow-[0_12px_30px_rgba(249,115,22,0.36)] active:scale-[0.98] cursor-pointer"
                  : "bg-white/[0.06] border border-white/10 text-gray-400 cursor-not-allowed"
              }`}
            >
              {isWithdrawing || hasProcessingPayout ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>{hasProcessingPayout ? "Transfer in Progress..." : "Processing..."}</span>
                </>
              ) : (
                <>
                  <Zap
                    className={`w-4 h-4 ${
                      canWithdraw ? "fill-white text-white" : "fill-gray-500 text-gray-500"
                    }`}
                  />
                  <span>Withdraw ₹{formatInrWhole(withdrawableWhole)}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const portalTarget =
    mobileFrameContainer || (typeof document !== "undefined" ? document.body : null);
  return portalTarget ? createPortal(sheetContent, portalTarget) : sheetContent;
}

export default HostWalletBottomSheet;
