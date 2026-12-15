/**
 * RoseSparke Payout Modals Component
 *
 * Handles:
 * - Instant withdrawal requests (server-configured minimum, 0% fee deduction)
 * - UPI VPA / Bank Account + IFSC configuration & unlinking
 */

import React, { useState } from "react";
import { X, Building2, Check, AlertTriangle, ShieldCheck, Trash2 } from "lucide-react";
import { UPI_VPA_REGEX } from "../../../utils/payoutValidation";

const DEFAULT_MIN_WITHDRAWAL_AMOUNT = 300;

const formatCurrency = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount.toFixed(2) : "0.00";
};

export function PayoutModals({
  activeHost,
  showWithdrawModal,
  setShowWithdrawModal,
  withdrawAmount,
  setWithdrawAmount,
  withdrawMethod,
  setWithdrawMethod,
  withdrawError,
  setWithdrawError,
  isSubmittingPayout = false,
  isUnlinkingPayout = false,
  payoutMinAmount = DEFAULT_MIN_WITHDRAWAL_AMOUNT,
  dailyAutoLimitINR = 0,
  todayWithdrawnINR = 0,
  autoPayoutsPaused = false,
  autoPayoutsPausedReason = "",
  onRequestPayoutSubmit,
  showEditPayoutModal,
  setShowEditPayoutModal,
  payoutFormMethod,
  setPayoutFormMethod,
  editGpayNumber,
  setEditGpayNumber,
  editBankAccount,
  setEditBankAccount,
  editIfsc,
  setEditIfsc,
  editAccountName,
  setEditAccountName,
  payoutSaveSuccess,
  payoutSaveError,
  isSavingPayout = false,
  onSavePayoutDetails,
  onUnlinkPayoutMethod,
}) {
  const [confirmUnlinkType, setConfirmUnlinkType] = useState(null);
  const minWithdraw =
    Number.isFinite(Number(payoutMinAmount)) && Number(payoutMinAmount) >= 1
      ? Math.floor(Number(payoutMinAmount))
      : DEFAULT_MIN_WITHDRAWAL_AMOUNT;

  const rawBalance = Number(activeHost?.walletBalance);
  const balance = Number.isFinite(rawBalance) && rawBalance > 0 ? rawBalance : 0;
  const maxWithdrawable = Math.floor(balance);

  const normalizedMethod = payoutFormMethod === "bank" ? "bank" : "upi";

  const amount = Number(withdrawAmount);
  const isValidAmount =
    withdrawAmount !== "" &&
    Number.isFinite(amount) &&
    Number.isInteger(amount) &&
    amount >= minWithdraw &&
    amount <= maxWithdrawable;

  const resolvedUpi = String(
    activeHost?.upiId ||
      (UPI_VPA_REGEX.test(String(activeHost?.gpayNumber || "").trim())
        ? activeHost.gpayNumber
        : "")
  ).trim();
  const resolvedBank = String(activeHost?.bankAccount || "").trim();
  const maskedBankDisplay = resolvedBank
    ? `••••${String(activeHost?.bankAccountLast4 || resolvedBank.slice(-4)).slice(-4)}`
    : "";
  const preferUpi = activeHost?.preferredPayoutMethod === "upi" && Boolean(resolvedUpi);
  const hasBothMethods = Boolean(resolvedBank) && Boolean(resolvedUpi);
  const activeWithdrawMethod =
    withdrawMethod === "upi" && resolvedUpi
      ? "upi"
      : withdrawMethod === "bank" && resolvedBank
      ? "bank"
      : !preferUpi && resolvedBank
      ? "bank"
      : resolvedUpi
      ? "upi"
      : "";

  const hasPayoutDestination = Boolean(resolvedBank) || Boolean(resolvedUpi);
  const parsedRequested = Number(withdrawAmount) || 0;
  const exceedsDailyAutoLimit =
    !autoPayoutsPaused &&
    Number(dailyAutoLimitINR) > 0 &&
    (Number(todayWithdrawnINR) >= Number(dailyAutoLimitINR) ||
      (parsedRequested > 0 &&
        Number(todayWithdrawnINR) + parsedRequested > Number(dailyAutoLimitINR)));

  const closeWithdrawModal = () => {
    if (isSubmittingPayout) return;
    setShowWithdrawModal?.(false);
    setWithdrawError?.("");
  };

  const openEditPayoutModal = () => {
    setShowWithdrawModal?.(false);
    setShowEditPayoutModal?.(true);
  };

  const handleAmountChange = (event) => {
    setWithdrawAmount?.(event.target.value);
    setWithdrawError?.("");
  };

  const handleQuickAmount = (value) => {
    if (typeof setWithdrawAmount === "function") {
      setWithdrawAmount(String(value));
      setWithdrawError?.("");
    }
  };

  const handleWithdrawSubmit = (event) => {
    event.preventDefault();

    if (!isValidAmount) {
      setWithdrawError?.(
        maxWithdrawable < minWithdraw
          ? `Insufficient balance for the minimum withdrawal of ₹${minWithdraw}.`
          : `Enter a whole rupee amount between ₹${minWithdraw} and ₹${maxWithdrawable}.`
      );
      return;
    }

    if (!hasPayoutDestination) {
      setWithdrawError?.("Please link your Bank Account or UPI ID before withdrawing.");
      return;
    }

    if (typeof onRequestPayoutSubmit === "function") {
      onRequestPayoutSubmit(event);
    }
  };

  const handleSavePayoutSubmit = (event) => {
    event.preventDefault();
    if (typeof onSavePayoutDetails === "function") {
      onSavePayoutDetails(event);
    }
  };

  const handleMethodChange = (method) => {
    setConfirmUnlinkType(null);
    setPayoutFormMethod?.(method);
  };

  const handleConfirmUnlink = async (method) => {
    if (typeof onUnlinkPayoutMethod !== "function" || isUnlinkingPayout) return;
    await onUnlinkPayoutMethod(method);
    setConfirmUnlinkType(null);
  };

  const quickPresets = [minWithdraw, 500, 1000].filter(
    (v, idx, arr) => v >= minWithdraw && v <= maxWithdrawable && arr.indexOf(v) === idx
  );
  const willQueueForReview = autoPayoutsPaused || exceedsDailyAutoLimit;

  return (
    <>
      {/* Payout Request Modal */}
      {showWithdrawModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          role="presentation"
        >
          <div
            className="max-w-sm w-full bg-[#070712] border border-pink-500/40 rounded-3xl p-5 shadow-2xl relative space-y-3.5 max-h-[90vh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="withdraw-modal-title"
          >
            <button
              type="button"
              onClick={closeWithdrawModal}
              disabled={isSubmittingPayout}
              aria-label="Close payout request"
              className="absolute top-4 right-4 w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Modal Header */}
            <div className="flex items-center gap-2.5 pr-7">
              <div className="w-9 h-9 rounded-xl bg-orange-500/20 border border-orange-500/30 text-orange-400 flex items-center justify-center">
                <Building2 className="w-5 h-5" />
              </div>

              <div>
                <h3 id="withdraw-modal-title" className="text-base font-black text-white">
                  Instant Bank / UPI Transfer
                </h3>

                <p className="text-[11px] text-gray-400">
                  Minimum ₹{minWithdraw} • Instant Cashfree Payout
                </p>
              </div>
            </div>

            {/* Zero-Fee Guarantee Banner */}
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Zero transfer fee — 100% of your requested amount is credited.</span>
            </div>

            {/* Auto-Payout Pause / Daily Cap Review Notice */}
            {autoPayoutsPaused && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Automatic instant payouts are temporarily paused
                  {autoPayoutsPausedReason ? ` (${autoPayoutsPausedReason})` : ""}. Your withdrawal
                  request will be safely queued for Admin review.
                </span>
              </div>
            )}

            {exceedsDailyAutoLimit && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Daily instant payout cap: ₹{Number(todayWithdrawnINR || 0).toFixed(0)} / ₹
                  {Number(dailyAutoLimitINR).toFixed(0)} used today. This request will be queued for
                  Admin approval.
                </span>
              </div>
            )}

            {/* Payout Destination (with live Bank / UPI switcher when both are linked) */}
            <div className="p-3 rounded-2xl bg-[#090b1c] border border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider font-bold">
                  Destination Account
                </span>

                <button
                  type="button"
                  onClick={openEditPayoutModal}
                  className="text-[11px] text-pink-400 hover:text-pink-300 font-bold underline shrink-0 cursor-pointer"
                >
                  {hasPayoutDestination ? "Edit / Add" : "Link Account"}
                </button>
              </div>

              {hasBothMethods && typeof setWithdrawMethod === "function" && (
                <div
                  className="grid grid-cols-2 gap-1.5 p-1 bg-white/5 rounded-xl border border-white/10"
                  role="group"
                  aria-label="Choose withdrawal destination"
                >
                  <button
                    type="button"
                    disabled={isSubmittingPayout}
                    aria-pressed={activeWithdrawMethod === "bank"}
                    onClick={() => setWithdrawMethod("bank")}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      activeWithdrawMethod === "bank"
                        ? "bg-purple-600 text-white shadow-sm"
                        : "text-gray-400 hover:text-white"
                    }`}
                  >
                    Bank ({maskedBankDisplay})
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingPayout}
                    aria-pressed={activeWithdrawMethod === "upi"}
                    onClick={() => setWithdrawMethod("upi")}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      activeWithdrawMethod === "upi"
                        ? "bg-purple-600 text-white shadow-sm"
                        : "text-gray-400 hover:text-white"
                    }`}
                  >
                    UPI ID
                  </button>
                </div>
              )}

              <div className="text-xs text-white font-bold truncate">
                {activeWithdrawMethod === "bank" && maskedBankDisplay
                  ? `Bank Account: ${maskedBankDisplay}${
                      activeHost?.ifsc ? ` (${activeHost.ifsc})` : ""
                    }`
                  : activeWithdrawMethod === "upi" && resolvedUpi
                  ? `UPI ID: ${resolvedUpi}`
                  : "No payout method linked"}
              </div>
            </div>

            {/* Withdrawal Error */}
            {withdrawError && (
              <div
                className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{withdrawError}</span>
              </div>
            )}

            {/* Withdrawal Form */}
            <form onSubmit={handleWithdrawSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="withdraw-amount"
                  className="text-[11px] font-semibold text-gray-300 block mb-1"
                >
                  Withdrawal Amount (in ₹) *
                </label>

                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">
                    ₹
                  </span>

                  <input
                    id="withdraw-amount"
                    type="number"
                    min={minWithdraw}
                    max={maxWithdrawable}
                    step="1"
                    placeholder={`Enter amount (min ₹${minWithdraw})`}
                    value={withdrawAmount ?? ""}
                    onChange={handleAmountChange}
                    required
                    disabled={isSubmittingPayout}
                    className="w-full bg-[#0a0a1a] border border-white/15 focus:border-pink-500 rounded-xl pl-8 pr-3 py-2 text-sm text-white placeholder-gray-500 outline-none transition-colors disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Quick Amount Options */}
              <div className="flex items-center gap-2">
                {quickPresets.map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={isSubmittingPayout}
                    onClick={() => handleQuickAmount(value)}
                    className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 border border-white/10 transition-colors"
                  >
                    ₹{value}
                  </button>
                ))}

                <button
                  type="button"
                  disabled={maxWithdrawable < minWithdraw || isSubmittingPayout}
                  onClick={() => handleQuickAmount(maxWithdrawable)}
                  className="flex-1 py-1 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 text-xs font-bold text-pink-300 border border-pink-500/40 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Max
                </button>
              </div>

              {/* Available Balance */}
              <div className="text-[11px] text-gray-400 flex items-center justify-between">
                <span>Available to withdraw:</span>

                <span className="font-bold text-white">₹{formatCurrency(balance)}</span>
              </div>

              <button
                type="submit"
                disabled={
                  isSubmittingPayout ||
                  !isValidAmount ||
                  !hasPayoutDestination ||
                  typeof onRequestPayoutSubmit !== "function"
                }
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-black text-xs shadow-lg shadow-orange-950/60 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmittingPayout
                  ? "Submitting..."
                  : willQueueForReview
                  ? "Submit for Admin Review"
                  : "Confirm Instant Transfer"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Payout Details Modal */}
      {showEditPayoutModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          role="presentation"
        >
          <div
            className="max-w-sm w-full bg-[#070712] border border-purple-500/40 rounded-3xl p-5 shadow-2xl relative space-y-3.5 max-h-[90vh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-payout-modal-title"
          >
            <button
              type="button"
              disabled={isSavingPayout}
              onClick={() => {
                if (!isSavingPayout) setShowEditPayoutModal?.(false);
              }}
              aria-label="Close payout details"
              className="absolute top-4 right-4 w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Modal Header */}
            <div className="space-y-1 pr-7">
              <h3 id="edit-payout-modal-title" className="text-base font-black text-white">
                Payout & Bank Details
              </h3>

              <p className="text-[11px] text-gray-400">
                Choose where your earnings will be transferred instantly.
              </p>
            </div>

            {/* Save Success */}
            {payoutSaveSuccess && (
              <div
                className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2"
                role="status"
              >
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Payout details updated successfully!</span>
              </div>
            )}

            {/* Save Error */}
            {payoutSaveError && (
              <div
                className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{payoutSaveError}</span>
              </div>
            )}

            {/* Payout Method Tabs */}
            <div
              className="grid grid-cols-2 gap-2 p-1 bg-white/5 rounded-2xl border border-white/10"
              role="group"
              aria-label="Payout method"
            >
              <button
                type="button"
                onClick={() => handleMethodChange("upi")}
                aria-pressed={normalizedMethod === "upi"}
                className={`py-1.5 rounded-xl text-xs font-bold transition-all ${
                  normalizedMethod === "upi"
                    ? "bg-purple-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Google Pay / UPI
              </button>

              <button
                type="button"
                onClick={() => handleMethodChange("bank")}
                aria-pressed={normalizedMethod === "bank"}
                className={`py-1.5 rounded-xl text-xs font-bold transition-all ${
                  normalizedMethod === "bank"
                    ? "bg-purple-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Bank Account
              </button>
            </div>

            {/* Payout Details Form */}
            <form onSubmit={handleSavePayoutSubmit} className="space-y-3 pt-0.5">
              {normalizedMethod === "upi" ? (
                <div>
                  <label
                    htmlFor="payout-upi"
                    className="text-[11px] font-semibold text-gray-300 block mb-1"
                  >
                    UPI ID (Google Pay / PhonePe / Paytm) *
                  </label>

                  <input
                    id="payout-upi"
                    type="text"
                    placeholder="e.g., yourname@okicici"
                    value={editGpayNumber ?? ""}
                    onChange={(event) => setEditGpayNumber?.(event.target.value)}
                    required
                    autoComplete="off"
                    className="w-full bg-[#0a0a1a] border border-white/15 focus:border-purple-500 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none transition-colors"
                  />

                  <span className="text-[10px] text-gray-500 mt-1 block">
                    Enter your valid UPI VPA handle (must contain @).
                  </span>
                </div>
              ) : (
                <>
                  {typeof setEditAccountName === "function" && (
                    <div>
                      <label
                        htmlFor="payout-account-name"
                        className="text-[11px] font-semibold text-gray-300 block mb-1"
                      >
                        Account Holder Name *
                      </label>

                      <input
                        id="payout-account-name"
                        type="text"
                        placeholder="Account holder full name"
                        value={editAccountName ?? ""}
                        onChange={(event) => setEditAccountName?.(event.target.value)}
                        required
                        autoComplete="off"
                        className="w-full bg-[#0a0a1a] border border-white/15 focus:border-purple-500 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none transition-colors"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="payout-bank-account"
                      className="text-[11px] font-semibold text-gray-300 block mb-1"
                    >
                      Bank Account Number {resolvedBank ? "(optional to keep existing)" : "*"}
                    </label>

                    <input
                      id="payout-bank-account"
                      type="text"
                      inputMode="numeric"
                      placeholder={
                        maskedBankDisplay
                          ? `Keep saved (${maskedBankDisplay}) or enter new 9-18 digits`
                          : "Enter 9-18 digit account number"
                      }
                      value={editBankAccount ?? ""}
                      onChange={(event) => setEditBankAccount?.(event.target.value)}
                      required={!resolvedBank}
                      autoComplete="off"
                      className="w-full bg-[#0a0a1a] border border-white/15 focus:border-purple-500 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none transition-colors font-mono"
                    />
                    {maskedBankDisplay && (
                      <span className="text-[10px] text-gray-400 mt-1 block">
                        Saved: {maskedBankDisplay} — leave blank to keep this account number when editing Name or IFSC.
                      </span>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="payout-ifsc"
                      className="text-[11px] font-semibold text-gray-300 block mb-1"
                    >
                      Bank IFSC Code *
                    </label>

                    <input
                      id="payout-ifsc"
                      type="text"
                      placeholder="e.g., SBIN0001234"
                      value={editIfsc ?? ""}
                      onChange={(event) => setEditIfsc?.(event.target.value.toUpperCase())}
                      required
                      autoComplete="off"
                      maxLength={11}
                      className="w-full bg-[#0a0a1a] border border-white/15 focus:border-purple-500 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none transition-colors font-mono uppercase"
                    />
                  </div>
                </>
              )}

              <p className="text-[10px] text-gray-500 text-center">
                Bank and UPI details are saved separately. Saving sets this method as your default payout destination.
              </p>

              <button
                type="submit"
                disabled={isSavingPayout || isUnlinkingPayout || typeof onSavePayoutDetails !== "function"}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold text-xs shadow-lg shadow-purple-950/60 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSavingPayout ? "Saving..." : "Save Payout Details"}
              </button>

              {/* Unlink existing Bank or UPI destination */}
              {typeof onUnlinkPayoutMethod === "function" &&
                ((normalizedMethod === "upi" && resolvedUpi) ||
                  (normalizedMethod === "bank" && resolvedBank)) && (
                  <div className="pt-2 border-t border-white/10">
                    {confirmUnlinkType === normalizedMethod ? (
                      <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-center">
                        <p className="text-[11px] text-rose-200 font-medium">
                          Remove your saved{" "}
                          {normalizedMethod === "bank" ? "Bank Account" : "UPI ID"}?
                        </p>
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            disabled={isUnlinkingPayout}
                            onClick={() => handleConfirmUnlink(normalizedMethod)}
                            className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {isUnlinkingPayout ? "Removing..." : "Confirm Unlink"}
                          </button>
                          <button
                            type="button"
                            disabled={isUnlinkingPayout}
                            onClick={() => setConfirmUnlinkType(null)}
                            className="px-3 py-1 rounded-lg bg-white/10 text-gray-300 text-[11px] font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isSavingPayout || isUnlinkingPayout}
                        onClick={() => setConfirmUnlinkType(normalizedMethod)}
                        className="w-full py-1.5 rounded-xl bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-rose-300 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          Unlink Saved {normalizedMethod === "bank" ? "Bank Account" : "UPI ID"}
                        </span>
                      </button>
                    )}
                  </div>
                )}
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export default PayoutModals;
