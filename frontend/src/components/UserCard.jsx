
import React from "react";
import { Phone, Video } from "lucide-react";
import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
} from "../utils/imageUpload";

export default function UserCard({
  user = {},
  onVoiceCall,
  onVideoCall,
  onSelectUser,
  showToast,
}) {
  const { callPricing } = useRoseSparkeStore();
  const isOnline = Boolean(
    user.isOnline !== undefined ? user.isOnline : user.online
  );

  const isBusy = isOnline && Boolean(user.isBusy);
  const isOffline = !isOnline;
  const isAvailable = isOnline && !isBusy;

  const rawPref = String(
    user.servicePreference || user.serviceType || "Both"
  ).toLowerCase();

  const hasAudioPref = rawPref.includes("audio") || rawPref.includes("voice");
  const hasVideoPref = rawPref.includes("video");
  const isBoth = rawPref.includes("both") || (!hasAudioPref && !hasVideoPref);

  const allowsAudio = isBoth || hasAudioPref;
  const allowsVideo = isBoth || hasVideoPref;

  const languages = Array.isArray(user.languages)
    ? user.languages.filter(Boolean).join(", ")
    : typeof user.languages === "string"
      ? user.languages
      : "";

  const audioRate = callPricing?.audioCoinsPerMinute || "...";
  const videoRate = callPricing?.videoCoinsPerMinute || "...";

  const handleCall = (event, type) => {
    event.stopPropagation();
    triggerHaptic(15);

    const isAudio = type === "audio";
    const allowed = isAudio ? allowsAudio : allowsVideo;
    const callback = isAudio ? onVoiceCall : onVideoCall;

    if (isOffline) {
      showToast?.(`${user.name || "Host"} is currently offline.`, "warning");
      return;
    }

    if (!allowed) {
      showToast?.(
        `${user.name || "Host"} is currently accepting ${
          isAudio ? "Video" : "Audio"
        } calls only.`,
        "warning"
      );
      return;
    }

    if (isBusy) {
      showToast?.("Host is currently on another call.", "warning");
      return;
    }

    if (typeof callback !== "function") return;

    callback(user);
  };

  const getButtonClass = (allowed, color) => {
    const base =
      "flex-1 min-w-0 flex items-center justify-center gap-1 py-1.5 sm:py-2 px-1 rounded-xl sm:rounded-2xl border backdrop-blur-md transition-all duration-300 ease-out active:scale-95";

    if (isOffline || !allowed) {
      return `${base} opacity-40 grayscale bg-white/[0.03] border-white/10 cursor-not-allowed`;
    }

    if (isBusy) {
      return `${base} opacity-60 bg-amber-500/10 border-amber-500/30 cursor-not-allowed`;
    }

    return `${base} bg-white/[0.08] ${color} cursor-pointer hover:brightness-125 hover:-translate-y-0.5`;
  };

  const getStatusClass = () => {
    if (isAvailable) {
      return "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)] animate-pulse";
    }

    if (isBusy) {
      return "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)] animate-pulse";
    }

    return "bg-gray-400";
  };

  return (
    <div
      onClick={() => {
        if (typeof onSelectUser === "function") {
          triggerHaptic(10);
          onSelectUser(user);
        }
      }}
      role={typeof onSelectUser === "function" ? "button" : undefined}
      tabIndex={typeof onSelectUser === "function" ? 0 : undefined}
      onKeyDown={
        typeof onSelectUser === "function"
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                triggerHaptic(10);
                onSelectUser(user);
              }
            }
          : undefined
      }
      className={`group relative overflow-hidden rounded-3xl bg-[#0F0F22] border border-white/10 hover:border-cyan-500/30 shadow-xl transition-all duration-300 ease-out active:scale-[0.98] ${
        typeof onSelectUser === "function" ? "cursor-pointer" : ""
      }`}
    >
      <div className="relative w-full aspect-[4/5] overflow-hidden bg-[#121226]">
        <img
          src={resolveAvatarSrc(user.image || user.avatar)}
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = DEFAULT_APP_AVATAR;
          }}
          alt={user.name || "Profile"}
          loading="lazy"
          className={`w-full h-full object-cover object-top transition-all duration-500 group-hover:scale-105 ${
            isOffline ? "grayscale-[45%] opacity-75" : ""
          }`}
        />

        {/* Status Indicator */}
        <div
          className="absolute top-3 left-3 z-10"
          aria-label={
            isAvailable ? "Available" : isBusy ? "Busy" : "Offline"
          }
          title={isAvailable ? "Available" : isBusy ? "Busy" : "Offline"}
        >
          <span className="relative flex h-3 w-3">
            {isAvailable && (
              <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
            )}
            <span
              className={`relative inline-flex h-3 w-3 rounded-full transition-colors duration-300 ${getStatusClass()}`}
            />
          </span>
        </div>

        {/* Bottom Gradient */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F22] via-[#0F0F22]/55 to-transparent pointer-events-none" />

        {/* Profile Details */}
        <div className="absolute bottom-0 inset-x-0 z-10 p-2 sm:p-2.5 flex flex-col gap-2">
          <div className="text-left min-w-0">
            <h3 className="text-white text-base font-bold tracking-wide drop-shadow-md truncate">
              {user.name || ""}
              {user.age != null && user.age !== "" ? `, ${user.age}` : ""}
            </h3>

            {languages && (
              <p className="text-[11px] text-indigo-300/90 font-medium truncate mt-0.5">
                {languages}
              </p>
            )}
          </div>

          {/* Call Actions */}
          <div className="flex items-center gap-1.5 w-full">
            {/* Audio Call */}
            <button
              type="button"
              onClick={(event) => handleCall(event, "audio")}
              aria-label={`Audio call - ${audioRate} coins per minute`}
              aria-disabled={isOffline || !allowsAudio || isBusy}
              title={`${audioRate}c / min`}
              className={`${getButtonClass(
                allowsAudio,
                "border-pink-500/40 hover:bg-pink-500/20 hover:border-pink-500/70 shadow-[0_2px_12px_rgba(236,72,153,0.18)]"
              )} text-pink-200`}
            >
              <Phone
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-300 ${
                  isOffline || !allowsAudio
                    ? "text-gray-500"
                    : isBusy
                      ? "text-amber-400"
                      : "fill-current text-pink-400 group-hover:scale-110"
                }`}
              />
              <span className="text-[10px] sm:text-[11px] font-bold whitespace-nowrap">
                {audioRate}c / min
              </span>
            </button>

            {/* Video Call */}
            <button
              type="button"
              onClick={(event) => handleCall(event, "video")}
              aria-label={`Video call - ${videoRate} coins per minute`}
              aria-disabled={isOffline || !allowsVideo || isBusy}
              title={`${videoRate}c / min`}
              className={`${getButtonClass(
                allowsVideo,
                "border-cyan-500/40 hover:bg-cyan-500/20 hover:border-cyan-500/70 shadow-[0_2px_12px_rgba(0,194,255,0.18)]"
              )} text-cyan-200`}
            >
              <Video
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-300 ${
                  isOffline || !allowsVideo
                    ? "text-gray-500"
                    : isBusy
                      ? "text-amber-400"
                      : "text-cyan-400 group-hover:scale-110"
                }`}
              />
              <span className="text-[10px] sm:text-[11px] font-bold whitespace-nowrap">
                {videoRate}c / min
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
