import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Wallet,
} from "lucide-react";
import { triggerHaptic } from "../utils/haptics";
import { convertCoinsToINR } from "../config/pricing";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function CallEndSummaryModal({ summaryData, onClose, t }) {
  const store = useRoseSparkeStore();
  if (!summaryData) return null;

  const {
    user,
    callType = "voice",
    duration = "00:00",
    durationSeconds = 0,
    billedSeconds = null,
    coinsDeducted = 0,
    customerAmount = 0,
    remainingBalance = 0,
    isExhausted = false,
  } = summaryData;

  const translate = (key, fallback) => (t ? t(key) : fallback);
  const callTypeLabel =
    callType === "video"
      ? translate("videoCall", "Video Call")
      : translate("audioCall", "Audio Call");

  const handleDone = () => {
    triggerHaptic(10);
    onClose?.();
  };

  const userName = user?.name || translate("unknownUser", "User");
  const userImage = user?.image || user?.avatar;
  const remainingBalanceINR = convertCoinsToINR(remainingBalance, store?.callPricing);
  const effectiveSeconds = Math.max(
    0,
    Math.floor(Number(billedSeconds ?? durationSeconds) || 0)
  );
  const billedLabel =
    effectiveSeconds >= 60
      ? `${Math.floor(effectiveSeconds / 60)}m ${effectiveSeconds % 60}s`
      : `${effectiveSeconds}s`;
  const effectiveCoinsUsed = Math.max(0, Math.floor(Number(coinsDeducted) || 0));
  const effectiveAmount = Number(customerAmount || 0).toFixed(2);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl animate-in fade-in duration-200"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="call-end-summary-title"
        className="relative flex w-full max-w-sm flex-col justify-between rounded-3xl border border-white/10 bg-[#0F0F22] p-6 text-center shadow-2xl shadow-cyan-950/20 animate-in zoom-in-95 duration-200"
      >
        <div className="flex flex-col items-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-400 bg-emerald-500/20 text-emerald-400 shadow-lg shadow-emerald-500/20">
            <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          </div>

          <h3
            id="call-end-summary-title"
            className="text-xl font-bold tracking-wide text-white"
          >
            {translate("callEnded", "Call Ended")}
          </h3>

          <div className="mt-3 flex items-center gap-3 rounded-2xl border border-white/5 bg-black/30 px-3.5 py-2">
            {userImage ? (
              <img
                src={userImage}
                alt={userName}
                className="h-11 w-11 rounded-full object-cover ring-2 ring-cyan-500/40"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-sm font-semibold text-white"
              >
                {userName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="text-left">
              <h4 className="text-sm font-semibold text-white">
                {userName}
                {user?.age != null ? `, ${user.age}` : ""}
              </h4>
              <p className="text-xs font-medium text-cyan-300">
                {callTypeLabel}
              </p>
            </div>
          </div>
        </div>

        {isExhausted && (
          <div
            role="status"
            className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-left text-xs text-amber-300"
          >
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <span>
              {translate(
                "balanceReachedZero",
                "Your available balance has reached zero."
              )}{" "}
              {translate(
                "callEndAutomatically",
                "The call ended automatically."
              )}
            </span>
          </div>
        )}

        <div className="mt-4 space-y-2 rounded-2xl border border-white/5 bg-black/50 p-3.5 text-left text-xs">
          <div className="flex items-center justify-between py-0.5 text-gray-300">
            <span className="flex items-center gap-1.5 text-gray-400">
              <Clock
                className="h-3.5 w-3.5 text-purple-400"
                aria-hidden="true"
              />
              {translate("duration", "Duration")}:
            </span>
            <span className="font-semibold text-white">{duration}</span>
          </div>

          <div className="flex items-center justify-between py-0.5 text-gray-300">
            <span className="flex items-center gap-1.5 text-gray-400">
              <Clock
                className="h-3.5 w-3.5 text-sky-400"
                aria-hidden="true"
              />
              {translate("billed", "Per-Second Billed")}:
            </span>
            <span className="font-semibold text-white">
              {billedLabel}
            </span>
          </div>

          <div className="my-1.5 border-t border-white/[0.08]" />

          <div className="flex items-center justify-between py-0.5 text-sm font-bold text-amber-300">
            <span className="flex items-center gap-1.5">
              <Coins
                className="h-4 w-4 text-amber-400"
                aria-hidden="true"
              />
              {translate("coinsUsed", "Coins Used")}:
            </span>
            <span>
              {effectiveCoinsUsed.toLocaleString()} {translate("coins", "coins")}
            </span>
          </div>

          {Number(customerAmount) > 0 && (
            <div className="flex items-center justify-between py-0.5 font-medium text-emerald-300">
              <span className="flex items-center gap-1.5 text-gray-400">
                <Wallet
                  className="h-3.5 w-3.5 text-emerald-400"
                  aria-hidden="true"
                />
                {translate("callValue", "Net Value Billed")}:
              </span>
              <span className="font-semibold">₹{effectiveAmount}</span>
            </div>
          )}

          <div className="my-1.5 border-t border-white/[0.08]" />

          <div className="flex items-center justify-between py-0.5 text-xs font-semibold text-gray-200">
            <span className="text-gray-400">
              {translate("remainingBalance", "Remaining Balance")}:
            </span>
            <span className="font-bold text-white">
              {remainingBalance} {translate("coins", "coins")} (≈ ₹
              {remainingBalanceINR})
            </span>
          </div>
        </div>

        <div className="mt-5">
          <button
            type="button"
            onClick={handleDone}
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] py-3 text-sm font-bold text-white shadow-lg shadow-pink-900/40 transition-all hover:opacity-95 active:scale-[0.98]"
          >
            {translate("done", "Done")}
          </button>
        </div>
      </div>
    </div>
  );
}
