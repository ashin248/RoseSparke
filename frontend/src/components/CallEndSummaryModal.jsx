import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Wallet,
  Phone,
  Video,
  Star,
  Flag,
} from "lucide-react";
import { triggerHaptic } from "../utils/haptics";
import { convertCoinsToINR } from "../config/pricing";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { DEFAULT_APP_AVATAR, resolveAvatarSrc } from "../utils/imageUpload";
import { authApi } from "../services/authApi";

export default function CallEndSummaryModal({
  summaryData,
  onClose,
  onTopUpCoins,
  onCallAgain,
  onReportHost,
  showToast,
}) {
  const store = useRoseSparkeStore();
  const [selectedRating, setSelectedRating] = useState(0);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  if (!summaryData) return null;

  const {
    callId = null,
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

  const isVideo = callType === "video";
  const callTypeLabel = isVideo ? "Video Call" : "Audio Call";
  const hostId = user?.id || user?._id || null;

  const handleDone = () => {
    triggerHaptic(10);
    onClose?.();
  };

  const handleRate = async (stars) => {
    if (!hostId || ratingSubmitted || isSubmittingRating) return;
    triggerHaptic(12);
    setSelectedRating(stars);
    setIsSubmittingRating(true);
    try {
      const res = await authApi.rateHost({
        hostId: String(hostId),
        callId: callId || null,
        rating: stars,
      });
      if (res?.success) {
        setRatingSubmitted(true);
        showToast?.(`Rated ${user?.name || "host"} ${stars}/5 ★`, "success");
      }
    } catch {
      // Allow user to still finish gracefully
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const hostName = user?.name || "Host";
  const hostAvatarSrc = resolveAvatarSrc(user?.image || user?.avatar);
  const safeRemainingBalance = Math.max(0, Math.floor(Number(remainingBalance) || 0));
  const remainingBalanceINR = convertCoinsToINR(safeRemainingBalance, store?.callPricing);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="call-end-summary-title"
        className="relative flex w-full max-w-sm flex-col justify-between rounded-3xl border border-white/10 bg-[#0F0F22] p-6 text-center shadow-2xl shadow-cyan-950/20"
      >
        <div className="flex flex-col items-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-400 bg-emerald-500/20 text-emerald-400 shadow-lg shadow-emerald-500/20">
            <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          </div>

          <h3
            id="call-end-summary-title"
            className="text-xl font-bold tracking-wide text-white"
          >
            Call Ended
          </h3>

          <div className="mt-3 flex items-center gap-3 rounded-2xl border border-white/5 bg-black/30 px-3.5 py-2">
            <img
              src={hostAvatarSrc}
              alt={hostName}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = DEFAULT_APP_AVATAR;
              }}
              className="h-11 w-11 rounded-full object-cover ring-2 ring-cyan-500/40"
            />
            <div className="text-left">
              <h4 className="text-sm font-semibold text-white">
                {hostName}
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
              Your available balance has reached zero. The call ended automatically.
            </span>
          </div>
        )}

        <div className="mt-4 space-y-2 rounded-2xl border border-white/5 bg-black/50 p-3.5 text-left text-xs">
          <div className="flex items-center justify-between py-0.5 text-gray-300">
            <span className="flex items-center gap-1.5 text-gray-400">
              <Clock className="h-3.5 w-3.5 text-purple-400" aria-hidden="true" />
              Duration:
            </span>
            <span className="font-semibold text-white">{duration}</span>
          </div>

          <div className="flex items-center justify-between py-0.5 text-gray-300">
            <span className="flex items-center gap-1.5 text-gray-400">
              <Clock className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              Per-Second Billed:
            </span>
            <span className="font-semibold text-white">{billedLabel}</span>
          </div>

          <div className="my-1.5 border-t border-white/[0.08]" />

          <div className="flex items-center justify-between py-0.5 text-sm font-bold text-amber-300">
            <span className="flex items-center gap-1.5">
              <Coins className="h-4 w-4 text-amber-400" aria-hidden="true" />
              Coins Used:
            </span>
            <span>
              {effectiveCoinsUsed.toLocaleString()}{" "}
              {effectiveCoinsUsed === 1 ? "coin" : "coins"}
            </span>
          </div>

          {Number(customerAmount) > 0 && (
            <div className="flex items-center justify-between py-0.5 font-medium text-emerald-300">
              <span className="flex items-center gap-1.5 text-gray-400">
                <Wallet className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                Net Value Billed:
              </span>
              <span className="font-semibold">₹{effectiveAmount}</span>
            </div>
          )}

          <div className="my-1.5 border-t border-white/[0.08]" />

          <div className="flex items-center justify-between py-0.5 text-xs font-semibold text-gray-200">
            <span className="text-gray-400">Remaining Balance:</span>
            <span className="font-bold text-white">
              {safeRemainingBalance.toLocaleString()}{" "}
              {safeRemainingBalance === 1 ? "coin" : "coins"} (≈ ₹
              {Number(remainingBalanceINR || 0).toFixed(2)})
            </span>
          </div>
        </div>

        {/* Normal Call Rating Bar */}
        {!isExhausted && hostId && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-center space-y-1.5">
            {ratingSubmitted ? (
              <p className="text-xs font-semibold text-amber-300">
                Thanks for rating {hostName} {selectedRating}/5 ★
              </p>
            ) : (
              <>
                <p className="text-[11px] font-semibold text-gray-300">
                  How was your conversation with {hostName}?
                </p>
                <div className="flex items-center justify-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      disabled={isSubmittingRating}
                      onClick={() => handleRate(star)}
                      aria-label={`Rate ${star} out of 5 stars`}
                      className="cursor-pointer p-1 transition-transform hover:scale-110 active:scale-95 disabled:opacity-50"
                    >
                      <Star
                        className={`h-5 w-5 ${
                          star <= selectedRating
                            ? "fill-amber-400 text-amber-400"
                            : "text-gray-500 hover:text-amber-300"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <div className="mt-4 space-y-2">
          {isExhausted && typeof onTopUpCoins === "function" ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                onTopUpCoins();
              }}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 py-3 text-sm font-black text-white shadow-lg shadow-amber-950/50 transition-all hover:opacity-95 active:scale-[0.98]"
            >
              <Coins className="h-4 w-4" />
              <span>Top Up Coins</span>
            </button>
          ) : !isExhausted && typeof onCallAgain === "function" && user ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(12);
                onCallAgain(user, isVideo ? "video" : "voice");
              }}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] py-3 text-sm font-bold text-white shadow-lg shadow-pink-900/40 transition-all hover:opacity-95 active:scale-[0.98]"
            >
              {isVideo ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4 fill-current" />}
              <span>{isVideo ? "Video Call Again" : "Audio Call Again"}</span>
            </button>
          ) : null}

          <div className="flex items-center gap-2">
            {!isExhausted && typeof onReportHost === "function" && user && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onReportHost(user, callId);
                }}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 py-2.5 text-xs font-semibold text-gray-300 transition-colors hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>Report</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDone}
              className={`flex-1 cursor-pointer rounded-2xl py-2.5 text-xs font-bold transition-all active:scale-[0.98] ${
                isExhausted
                  ? "border border-white/10 bg-white/8 text-gray-200 hover:bg-white/15"
                  : "border border-white/10 bg-white/10 text-white hover:bg-white/15"
              }`}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
