
import React, { useState } from "react";
import { X, Phone, Video, Globe, Ban, Flag } from "lucide-react";
import { DEFAULT_APP_AVATAR, resolveAvatarSrc } from "../utils/imageUpload";
import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function UserProfileModal({
  user,
  onClose,
  onVoiceCall,
  onVideoCall,
  onBlockHost,
  onReportHost,
  showToast,
}) {
  const { callPricing } = useRoseSparkeStore();
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [isBlocking, setIsBlocking] = useState(false);

  if (!user) return null;

  const isOnline = Boolean(
    user.isOnline !== undefined ? user.isOnline : user.online
  );

  const isBusy = isOnline && Boolean(user.isBusy);
  const isOffline = !isOnline;

  const rawPref = String(
    user.servicePreference || user.serviceType || "Both"
  ).toLowerCase();

  const hasAudioPref = rawPref.includes("audio") || rawPref.includes("voice");
  const hasVideoPref = rawPref.includes("video");
  const isAudioOnly = hasAudioPref && !hasVideoPref && !rawPref.includes("both");
  const isVideoOnly = hasVideoPref && !hasAudioPref && !rawPref.includes("both");

  const allowsAudio = !isVideoOnly;
  const allowsVideo = !isAudioOnly;

  const languages = Array.isArray(user.languages)
    ? user.languages.filter(Boolean)
    : typeof user.languages === "string"
      ? user.languages.split(",").map((language) => language.trim()).filter(Boolean)
      : [];

  const statusLabel = isOffline
    ? user.lastSeen || "Offline"
    : isBusy
      ? "Busy"
      : "Online Now";

  const audioRate = callPricing?.audioCoinsPerMinute || "...";
  const videoRate = callPricing?.videoCoinsPerMinute || "...";

  const handleCall = (type) => {
    triggerHaptic(15);

    if (isOffline) {
      showToast?.(
        `${user.name || "Host"} is currently offline.`,
        "warning"
      );
      return;
    }

    if (isBusy) {
      showToast?.("Host is currently on another call.", "warning");
      return;
    }

    const isAudio = type === "audio";
    const allowed = isAudio ? allowsAudio : allowsVideo;

    if (!allowed) {
      showToast?.(
        `${user.name || "Host"} is currently accepting ${
          isAudio ? "Video" : "Audio"
        } calls only.`,
        "warning"
      );
      return;
    }

    const callback = isAudio ? onVoiceCall : onVideoCall;

    if (typeof callback !== "function") return;

    onClose?.();
    callback(user);
  };

  const callButtonClass =
    "flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm transition-all duration-200 active:scale-95";

  const disabledButtonClass =
    "opacity-40 grayscale cursor-not-allowed";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${user.name || "Host"} profile`}
        className="relative w-full max-w-sm max-h-[92%] overflow-y-auto rounded-3xl bg-[#0F0F22] border border-white/10 shadow-2xl flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="absolute top-4 right-4 z-20 w-8 h-8 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white/80 hover:text-white border border-white/10 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Profile Image */}
        <div className="relative w-full aspect-square bg-[#1a1a2e]">
          <img
            src={resolveAvatarSrc(user.image || user.avatar)}
            alt={user.name || "Profile"}
            loading="lazy"
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = DEFAULT_APP_AVATAR;
            }}
            className={`w-full h-full object-cover object-top transition-all duration-300 ${
              isOffline ? "grayscale-[40%] opacity-75" : ""
            }`}
          />

          <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F22] via-transparent to-black/30 pointer-events-none" />

          {/* Status */}
          <div className="absolute bottom-3 left-4 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-xs font-medium text-white">
            <span className="relative flex h-2.5 w-2.5">
              {isOnline && !isBusy && (
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-70 animate-ping" />
              )}

              <span
                className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                  isOffline
                    ? "bg-gray-400"
                    : isBusy
                      ? "bg-amber-400 animate-pulse"
                      : "bg-emerald-400"
                }`}
              />
            </span>

            <span>{statusLabel}</span>
          </div>
        </div>

        {/* Profile Information */}
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-2xl font-bold text-white">
              {user.name || ""}
              {user.age != null && user.age !== ""
                ? `, ${user.age}`
                : ""}
            </h3>

            {/* Languages */}
            {languages.length > 0 && (
              <div className="flex items-start gap-2 flex-wrap text-xs text-gray-300 mt-2">
                <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />

                <div className="flex gap-1.5 flex-wrap">
                  {languages.map((language, index) => (
                    <span
                      key={`${language}-${index}`}
                      className="px-2 py-0.5 rounded-full bg-white/5 text-gray-200 border border-white/5"
                    >
                      {language}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Bio */}
            {typeof user.bio === "string" && user.bio.trim() && (
              <p className="mt-2.5 text-xs text-gray-400 leading-relaxed line-clamp-3">
                {user.bio.trim()}
              </p>
            )}
          </div>

          {/* Call Buttons */}
          <div
            className={`grid ${
              allowsAudio && allowsVideo ? "grid-cols-2" : "grid-cols-1"
            } gap-3 pt-2`}
          >
            {allowsAudio && (
              <button
                type="button"
                onClick={() => handleCall("audio")}
                aria-disabled={isOffline || isBusy}
                aria-label={`Audio call - ${audioRate} coins per minute`}
                className={`${callButtonClass} ${
                  isOffline || isBusy
                    ? disabledButtonClass
                    : "bg-[#1a0b16] text-pink-400 border border-pink-500/30 hover:bg-[#2b1024] shadow-sm shadow-pink-950/40 cursor-pointer"
                }`}
              >
                <Phone className="w-4 h-4 fill-current" />
                <span>{audioRate}c / min</span>
              </button>
            )}

            {allowsVideo && (
              <button
                type="button"
                onClick={() => handleCall("video")}
                aria-disabled={isOffline || isBusy}
                aria-label={`Video call - ${videoRate} coins per minute`}
                className={`${callButtonClass} ${
                  isOffline || isBusy
                    ? disabledButtonClass
                    : "bg-[#081b2a] text-cyan-400 border border-cyan-500/30 hover:bg-[#0c2a42] shadow-sm shadow-cyan-950/40 cursor-pointer"
                }`}
              >
                <Video className="w-4 h-4" />
                <span>{videoRate}c / min</span>
              </button>
            )}
          </div>

          {/* Safety Actions: Block & Report Host */}
          {(typeof onBlockHost === "function" || typeof onReportHost === "function") && (
            <div className="border-t border-white/10 pt-3">
              {confirmBlock ? (
                <div className="space-y-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-center">
                  <p className="text-[11px] text-rose-200">
                    Block <strong>{user.name || "this host"}</strong>? They will be hidden from Discover.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isBlocking}
                      onClick={() => setConfirmBlock(false)}
                      className="flex-1 cursor-pointer rounded-xl bg-white/10 py-1.5 text-[11px] font-semibold text-gray-200 hover:bg-white/15"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isBlocking}
                      onClick={async () => {
                        setIsBlocking(true);
                        try {
                          await onBlockHost?.(user.id || user._id);
                          onClose?.();
                        } finally {
                          setIsBlocking(false);
                          setConfirmBlock(false);
                        }
                      }}
                      className="flex-1 cursor-pointer rounded-xl bg-rose-600 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      {isBlocking ? "Blocking..." : "Confirm Block"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {typeof onBlockHost === "function" && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setConfirmBlock(true);
                      }}
                      className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-semibold text-gray-300 transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>Block Host</span>
                    </button>
                  )}

                  {typeof onReportHost === "function" && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        onClose?.();
                        onReportHost(user);
                      }}
                      className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-semibold text-gray-300 transition-colors hover:border-amber-500/30 hover:bg-amber-500/10 hover:text-amber-300"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>Report Host</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
