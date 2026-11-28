
import React from "react";
import {
  X,
  Phone,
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
  t,
}) {
  const isMissed =
    historyItem?.status === "missed" ||
    historyItem?.type === "missed";

  const isVideo = String(
    historyItem?.callDirection ||
      historyItem?.callType ||
      historyItem?.lastCallType ||
      ""
  )
    .toLowerCase()
    .includes("video");

  const billedMinutes = Number(historyItem?.billedMinutes ?? 0);

  const displayStatus = isMissed
    ? t?.("missedCall") || "Missed Call"
    : t?.("completed") || "Completed";

  const displayDuration = isMissed
    ? "0 min"
    : historyItem?.duration || "0 min";

  const displayDirection =
    historyItem?.callDirection ||
    historyItem?.callType ||
    (isMissed ? "Missed Call" : isVideo ? "Video Call" : "Audio Call");

  if (!historyItem) return null;

  const customerAmount = isMissed
    ? 0
    : Number(historyItem.customerAmount ?? historyItem.totalRupees ?? 0);

  const ratePerMin =
    historyItem.ratePerMin ??
    (billedMinutes > 0
      ? customerAmount / billedMinutes
      : null);

  const formatAmount = (amount) => {
    const value = Number(amount);

    return Number.isFinite(value)
      ? value.toLocaleString("en-IN", {
          maximumFractionDigits: 2,
        })
      : "—";
  };

  const avatarSrc = resolveAvatarSrc(
    historyItem.image || historyItem.avatar
  );

  const handleAvatarError = (event) => {
    event.currentTarget.onerror = null;
    event.currentTarget.src = DEFAULT_APP_AVATAR;
  };

  const handleCallAgain = () => {
    onClose?.();
    onCallAgain?.(historyItem);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-[10px] py-4 backdrop-blur-xl animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex w-full max-w-[calc(100vw-20px)] flex-col justify-between rounded-3xl border border-white/10 bg-[#0F0F22] p-5 text-center shadow-2xl animate-in zoom-in-95 duration-200 sm:max-w-md"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2 text-left">
            <Clock className="h-4 w-4 text-cyan-400" />

            <h3 className="text-base font-semibold tracking-wide text-white">
              {t?.("callDetails") || "Call Details"}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            title={t?.("close") || "Close"}
            aria-label={t?.("close") || "Close"}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* User Profile */}
        <div className="flex flex-col items-center py-3">
          <div className="relative mb-2">
            <img
              src={avatarSrc}
              onError={handleAvatarError}
              alt={historyItem.name || historyItem.user || "User"}
              className="h-16 w-16 rounded-full object-cover shadow-lg ring-2 ring-cyan-500/30"
            />

            <span
              className={`absolute bottom-0 right-1 h-3 w-3 rounded-full border-2 border-[#0F0F22] ${
                historyItem.online
                  ? "bg-emerald-500 shadow-[0_0_8px_#10b981]"
                  : "bg-gray-500"
              }`}
            />
          </div>

          <h4 className="text-lg font-bold tracking-wide text-white">
            {historyItem.name || historyItem.user || "User"}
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
            label={t?.("status") || "Status"}
            value={displayStatus}
            valueClassName={`font-semibold ${
              isMissed ? "text-rose-400" : "text-emerald-400"
            }`}
            border={false}
          />

          <DetailRow
            icon={Clock}
            label={t?.("duration") || "Duration"}
            value={displayDuration}
          />

          <DetailRow
            icon={Coins}
            label={t?.("rate") || "Rate"}
            value={
              ratePerMin != null
                ? `₹${formatAmount(ratePerMin)} / min`
                : "—"
            }
          />

          {!isMissed && (
            <DetailRow
              icon={Clock}
              label={t?.("billed") || "Billed"}
              value={
                billedMinutes > 0
                  ? `${billedMinutes} ${t?.("minutes") || "minutes"}`
                  : "—"
              }
            />
          )}

          {/* Customer Payment */}
          <div className="flex items-center justify-between border-t border-white/[0.04] py-1 font-bold text-amber-300">
            <span className="flex items-center gap-1.5">
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              {t?.("customerPaid") || "Coins / Paid"}:
            </span>

            <span>
              {Number(historyItem.coinsSpent ?? historyItem.coinsDeducted ?? 0) > 0
                ? `${formatAmount(historyItem.coinsSpent ?? historyItem.coinsDeducted)} coins (₹${formatAmount(customerAmount)})`
                : `₹${formatAmount(customerAmount)}`}
            </span>
          </div>

          {/* Date and Time */}
          <DetailRow
            icon={Calendar}
            label={`${t?.("date") || "Date"} & ${t?.("time") || "Time"}`}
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
            onClick={handleCallAgain}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] py-2.5 text-sm font-bold text-white shadow-lg shadow-pink-950/40 transition-all hover:opacity-95 active:scale-[0.98]"
          >
            <Phone className="h-4 w-4 fill-current" />
            <span>{t?.("callAgain") || "Call Again"}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full cursor-pointer rounded-2xl bg-white/5 py-2 text-xs font-semibold text-gray-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            {t?.("close") || "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
