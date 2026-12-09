
import React, { useEffect } from "react";
import {
  X,
  Phone,
  Video,
  Clock,
  Calendar,
  CheckCircle2,
  PhoneMissed,
  ArrowUpRight,
  ArrowDownLeft,
  Coins,
} from "lucide-react";

import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
} from "../utils/imageUpload";

const DetailRow = ({
  icon: Icon,
  label,
  value,
  valueClassName = "font-semibold text-white",
  border = true,
}) => (
  <div
    className={`flex items-center justify-between py-1 ${
      border ? "border-t border-white/[0.04]" : ""
    }`}
  >
    <span className="flex items-center gap-1.5 text-gray-400">
      <Icon className="h-3.5 w-3.5 text-cyan-400" />
      {label}:
    </span>

    <span className={valueClassName}>{value}</span>
  </div>
);

export default function HistoryDetailModal({
  historyItem,
  onClose,
  onCallAgain,
}) {
  useEffect(() => {
    if (!historyItem) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [historyItem, onClose]);

  if (!historyItem) return null;

  const isMissed =
    historyItem.status === "missed" ||
    historyItem.type === "missed";

  const isVideo = String(
    historyItem.callDirection ||
      historyItem.callType ||
      historyItem.lastCallType ||
      ""
  )
    .toLowerCase()
    .includes("video");

  const isOnline = Boolean(historyItem.isOnline ?? historyItem.online);
  const isBusy = isOnline && Boolean(historyItem.isBusy);
  const isAvailable = isOnline && !isBusy;

  const hostName = historyItem.name || historyItem.user || historyItem.hostName || "Host";
  const billedSeconds = Number(historyItem.billedSeconds ?? 0);
  const billedMinutes = Number(historyItem.billedMinutes ?? 0);
  const coinsSpent = Number(historyItem.coinsSpent ?? historyItem.coinsDeducted ?? 0);

  const displayStatus = isMissed ? "Missed Call" : "Completed";

  const displayDuration = isMissed
    ? "0 min"
    : historyItem.duration || "0 min";

  const displayDirection =
    historyItem.callDirection ||
    historyItem.callType ||
    (isMissed ? "Missed Call" : isVideo ? "Video Call" : "Audio Call");

  const customerAmount = isMissed
    ? 0
    : Number(
        historyItem.totalBilledRupees ??
          historyItem.netBilledRupees ??
          historyItem.customerAmount ??
          historyItem.totalRupees ??
          0
      );

  const formatAmount = (amount) => {
    const value = Number(amount);

    return Number.isFinite(value)
      ? value.toLocaleString("en-IN", {
          maximumFractionDigits: 2,
        })
      : "—";
  };

  // Determine rate accurately: server `ratePerMin` on call history may be coins/min;
  // fallback derived from customerAmount / billedMinutes is INR/min.
  let rateDisplay = "—";
  if (Number.isFinite(Number(historyItem.coinsPerMinute)) && Number(historyItem.coinsPerMinute) > 0) {
    rateDisplay = `${formatAmount(historyItem.coinsPerMinute)} coins / min`;
  } else if (Number.isFinite(Number(historyItem.ratePerMin)) && Number(historyItem.ratePerMin) > 0) {
    rateDisplay = `${formatAmount(historyItem.ratePerMin)} coins / min`;
  } else if (billedMinutes > 0 && coinsSpent > 0) {
    rateDisplay = `${formatAmount(coinsSpent / billedMinutes)} coins / min`;
  } else if (billedMinutes > 0 && customerAmount > 0) {
    rateDisplay = `₹${formatAmount(customerAmount / billedMinutes)} / min`;
  }

  let billedDisplay = "—";
  if (billedSeconds > 0 && billedSeconds < 60) {
    billedDisplay = `${billedSeconds} ${billedSeconds === 1 ? "second" : "seconds"}`;
  } else if (billedMinutes > 0) {
    billedDisplay = `${billedMinutes} ${billedMinutes === 1 ? "minute" : "minutes"}`;
  }

  const avatarSrc = resolveAvatarSrc(
    historyItem.image || historyItem.avatar
  );

  const handleAvatarError = (event) => {
    event.currentTarget.onerror = null;
    event.currentTarget.src = DEFAULT_APP_AVATAR;
  };

  const handleCallAgain = () => {
    if (!isAvailable) return;
    onClose?.();
    onCallAgain?.(historyItem);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-[10px] py-4 backdrop-blur-xl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Call Details"
        className="relative flex w-full max-w-[calc(100vw-20px)] flex-col justify-between rounded-3xl border border-white/10 bg-[#0F0F22] p-5 text-center shadow-2xl sm:max-w-md"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2 text-left">
            <Clock className="h-4 w-4 text-cyan-400" />

            <h3 className="text-base font-semibold tracking-wide text-white">
              Call Details
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Host Profile */}
        <div className="flex flex-col items-center py-3">
          <div className="relative mb-2">
            <img
              src={avatarSrc}
              onError={handleAvatarError}
              alt={hostName}
              className="h-16 w-16 rounded-full object-cover shadow-lg ring-2 ring-cyan-500/30"
            />

            <span
              className={`absolute bottom-0 right-1 h-3 w-3 rounded-full border-2 border-[#0F0F22] ${
                isAvailable
                  ? "bg-emerald-500 shadow-[0_0_8px_#10b981]"
                  : isBusy
                    ? "bg-amber-400 shadow-[0_0_8px_#fbbf24]"
                    : "bg-gray-500"
              }`}
            />
          </div>

          <h4 className="text-lg font-bold tracking-wide text-white">
            {hostName}
            {historyItem.age != null ? `, ${historyItem.age}` : ""}
          </h4>

          {/* Call Direction */}
          <div className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-0.5 text-xs text-cyan-300">
            {isMissed ? (
              <PhoneMissed className="h-3.5 w-3.5 text-rose-400" />
            ) : historyItem.type === "incoming" ? (
              <ArrowDownLeft className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" />
            )}

            <span>{displayDirection}</span>
          </div>
        </div>

        {/* Call Details */}
        <div className="space-y-1.5 rounded-2xl border border-white/5 bg-black/40 p-3 text-left text-xs">
          <DetailRow
            icon={isMissed ? PhoneMissed : CheckCircle2}
            label="Status"
            value={displayStatus}
            valueClassName={`font-semibold ${
              isMissed ? "text-rose-400" : "text-emerald-400"
            }`}
            border={false}
          />

          <DetailRow
            icon={Clock}
            label="Duration"
            value={displayDuration}
          />

          <DetailRow
            icon={Coins}
            label="Rate"
            value={rateDisplay}
          />

          {!isMissed && (
            <DetailRow
              icon={Clock}
              label="Billed"
              value={billedDisplay}
            />
          )}

          {/* Customer Payment */}
          <div className="flex items-center justify-between border-t border-white/[0.04] py-1 font-bold text-amber-300">
            <span className="flex items-center gap-1.5">
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              Coins / Paid:
            </span>

            <span>
              {coinsSpent > 0
                ? `${formatAmount(coinsSpent)} ${coinsSpent === 1 ? "coin" : "coins"}${customerAmount > 0 ? ` (₹${formatAmount(customerAmount)})` : ""}`
                : `₹${formatAmount(customerAmount)}`}
            </span>
          </div>

          {/* Date and Time */}
          <DetailRow
            icon={Calendar}
            label="Date & Time"
            value={
              [
                historyItem.date,
                historyItem.time || historyItem.callTime,
              ]
                .filter(Boolean)
                .join(", ") || "—"
            }
          />
        </div>

        {/* Actions */}
        <div className="mt-4 space-y-2">
          <button
            type="button"
            disabled={!isAvailable}
            onClick={handleCallAgain}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-sm font-bold text-white transition-all ${
              isAvailable
                ? "cursor-pointer bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] shadow-lg shadow-pink-950/40 hover:opacity-95 active:scale-[0.98]"
                : "cursor-not-allowed bg-white/10 text-gray-400 opacity-60"
            }`}
          >
            {isVideo ? (
              <Video className="h-4 w-4" />
            ) : (
              <Phone className="h-4 w-4 fill-current" />
            )}
            <span>
              {isAvailable
                ? isVideo
                  ? "Video Call Again"
                  : "Audio Call Again"
                : isBusy
                  ? "Host Busy"
                  : "Host Offline"}
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full cursor-pointer rounded-2xl bg-white/5 py-2 text-xs font-semibold text-gray-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
