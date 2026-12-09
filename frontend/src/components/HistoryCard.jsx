
import React from "react";
import { Phone, Video, ArrowUpRight, ArrowDownLeft, PhoneMissed } from "lucide-react";

import { triggerHaptic } from "../utils/haptics";
import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
} from "../utils/imageUpload";

export default function HistoryCard({
  item,
  onVoiceCall,
  onVideoCall,
  onSelectItem,
  showToast,
}) {
  if (!item) return null;

  const hostName = item.name || item.hostName || "Host";
  const isOnline = Boolean(item.isOnline ?? item.online);
  const isAvailable = isOnline && !item.isBusy;
  const isBusy = isOnline && Boolean(item.isBusy);
  const isOffline = !isOnline;

  const rawPref = String(
    item.servicePreference || item.serviceType || "Both"
  ).toLowerCase();
  const hasAudioPref = rawPref.includes("audio") || rawPref.includes("voice");
  const hasVideoPref = rawPref.includes("video");
  const isBoth = rawPref.includes("both") || (!hasAudioPref && !hasVideoPref);
  const allowsAudio = isBoth || hasAudioPref;
  const allowsVideo = isBoth || hasVideoPref;

  const isMissed = item.status === "missed" || item.type === "missed";
  const isIncoming = item.type === "incoming";

  const statusLabel = isAvailable
    ? "Available"
    : isBusy
      ? "Line Busy"
      : "Offline";

  const statusColor = isAvailable
    ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
    : isBusy
      ? "bg-amber-400 shadow-[0_0_8px_#fbbf24]"
      : "bg-gray-500";

  const statusBadgeStyle = isAvailable
    ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
    : isBusy
      ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
      : "bg-gray-500/10 text-gray-400 border-gray-500/30";

  const handleCall = (event, callType) => {
    event.stopPropagation();
    triggerHaptic(15);

    if (isOffline) {
      showToast?.(`${hostName} is currently offline.`, "info");
      return;
    }

    if (isBusy) {
      showToast?.(
        `${hostName} is currently on another call (Line Busy).`,
        "warning"
      );
      return;
    }

    if (callType === "audio" && !allowsAudio) {
      showToast?.(`${hostName} is currently accepting Video calls only.`, "warning");
      return;
    }

    if (callType === "video" && !allowsVideo) {
      showToast?.(`${hostName} is currently accepting Audio calls only.`, "warning");
      return;
    }

    if (callType === "audio") {
      onVoiceCall?.(item);
    } else {
      onVideoCall?.(item);
    }
  };

  const handleAvatarError = (event) => {
    event.currentTarget.onerror = null;
    event.currentTarget.src = DEFAULT_APP_AVATAR;
  };

  const avatarSrc = resolveAvatarSrc(
    item.image || item.avatar
  );

  const callButtonBase =
    "flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition-all active:scale-95";

  return (
    <div
      onClick={() => {
        if (typeof onSelectItem === "function") {
          triggerHaptic(10);
          onSelectItem(item);
        }
      }}
      role={typeof onSelectItem === "function" ? "button" : undefined}
      tabIndex={typeof onSelectItem === "function" ? 0 : undefined}
      onKeyDown={
        typeof onSelectItem === "function"
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                triggerHaptic(10);
                onSelectItem(item);
              }
            }
          : undefined
      }
      className={`flex items-center justify-between rounded-2xl border border-white/5 bg-[#0F0F22] px-3 py-3 transition-all hover:border-white/10 ${
        typeof onSelectItem === "function" ? "cursor-pointer" : ""
      }`}
    >
      {/* Avatar and Host Information */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="relative shrink-0">
          <img
            src={avatarSrc}
            onError={handleAvatarError}
            alt={hostName}
            className={`h-12 w-12 rounded-full object-cover ring-1 ring-cyan-500/20 ${
              isOffline ? "grayscale opacity-60" : ""
            }`}
          />

          <span
            className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0F0F22] ${statusColor}`}
          />
        </div>

        <div className="min-w-0 text-left">
          <div className="flex min-w-0 items-center gap-2">
            <h4 className="truncate text-sm font-semibold tracking-wide text-white">
              {hostName}
              {item.age != null ? `, ${item.age}` : ""}
            </h4>

            <span
              className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${statusBadgeStyle}`}
            >
              {statusLabel}
            </span>
          </div>

          <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-gray-400">
            {isMissed ? (
              <PhoneMissed className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            ) : isIncoming ? (
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            ) : (
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            )}

            <span className="truncate">
              {item.time || ""}
              {item.duration ? ` · ${item.duration}` : ""}
            </span>
          </div>
        </div>
      </div>

      {/* Audio and Video Call Buttons */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={(event) => handleCall(event, "audio")}
          aria-disabled={!isAvailable || !allowsAudio}
          title={`Call ${hostName} again`}
          aria-label={`Audio call ${hostName}`}
          className={`${callButtonBase} ${
            isAvailable && allowsAudio
              ? "border-pink-500/30 bg-[#1a0b16] text-pink-400 hover:bg-[#2b1024]"
              : "cursor-not-allowed border-white/10 bg-white/5 text-gray-400 opacity-50"
          }`}
        >
          <Phone className="h-4 w-4 fill-current" />
        </button>

        <button
          type="button"
          onClick={(event) => handleCall(event, "video")}
          aria-disabled={!isAvailable || !allowsVideo}
          title={`Video call ${hostName} again`}
          aria-label={`Video call ${hostName}`}
          className={`${callButtonBase} ${
            isAvailable && allowsVideo
              ? "border-cyan-500/30 bg-[#081b2a] text-cyan-400 hover:bg-[#0c2a42]"
              : "cursor-not-allowed border-white/10 bg-white/5 text-gray-400 opacity-50"
          }`}
        >
          <Video className="h-4 w-4 fill-current" />
        </button>
      </div>
    </div>
  );
}
