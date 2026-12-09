
/**
 * RoseSparke Incoming Call Modal Component
 *
 * Displays an incoming call overlay with:
 * - Caller identity and avatar
 * - Ringing pulse animations
 * - Audio/video call information
 * - Per-minute rate
 * - Auto-decline countdown
 * - Accept and decline actions
 */

import React from "react";
import { PhoneCall, PhoneOff, Video } from "lucide-react";

import { DEFAULT_APP_AVATAR } from "../../../utils/imageUpload";

import { triggerHaptic } from "../../../utils/haptics";
import { callPricing } from "../../../config/pricing";

export function IncomingCallModal({
  activeCallEvent,
  ringingCountdown = 30,
  onAcceptCall,
  onDeclineCall,
}) {
  // Show modal only for ringing calls.
  if (activeCallEvent?.status !== "ringing") {
    return null;
  }

  const isAudio =
    activeCallEvent.type === "audio" ||
    activeCallEvent.type === "voice";

  const callerName = activeCallEvent.callerName || "Incoming Caller";

  const hostInrRate = Number(
    activeCallEvent.hostEarningsPerMin ??
      (isAudio ? callPricing?.audioHostPerMinute : callPricing?.videoHostPerMinute)
  );
  const coinsRate = Number(
    activeCallEvent.coinsPerMin ??
      activeCallEvent.ratePerMin ??
      (isAudio ? callPricing?.audioCoinsPerMinute : callPricing?.videoCoinsPerMinute)
  );
  const hasInrRate = Number.isFinite(hostInrRate) && hostInrRate > 0;
  const hasCoinsRate = Number.isFinite(coinsRate) && coinsRate > 0;

  const countdown = Number.isFinite(Number(ringingCountdown))
    ? Math.max(0, Number(ringingCountdown))
    : 30;

  // Always show website logo DP for callers (never expose caller email/Google profile photo to hosts)
  const avatarSrc = DEFAULT_APP_AVATAR;

  const handleAvatarError = (event) => {
    event.currentTarget.onerror = null;
    event.currentTarget.src = DEFAULT_APP_AVATAR;
  };

  const handleDecline = () => {
    triggerHaptic(20);
    onDeclineCall?.();
  };

  const handleAccept = () => {
    triggerHaptic([30, 60]);
    onAcceptCall?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="incoming-call-title"
    >
      <div className="max-w-xs w-full bg-[#0a0718] border border-fuchsia-500/50 rounded-3xl p-6 text-center space-y-4 shadow-[0_12px_40px_rgba(217,70,239,0.35)] animate-in zoom-in-95 duration-200">

        {/* Caller Avatar with Ringing Pulse */}
        <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
          <div className="absolute -inset-4 rounded-full border-2 border-fuchsia-500/40 animate-ping pointer-events-none" />

          <div className="absolute -inset-2 rounded-full border-2 border-emerald-400/60 animate-pulse pointer-events-none" />

          <img
            src={avatarSrc}
            alt={callerName}
            onError={handleAvatarError}
            className="w-20 h-20 rounded-full object-cover ring-4 ring-emerald-400 shadow-xl"
          />
        </div>

        {/* Caller Details */}
        <div className="space-y-1">
          <h3
            id="incoming-call-title"
            className="text-xl font-black text-white tracking-tight"
          >
            {callerName}
          </h3>

          <p className="text-xs text-emerald-300 font-bold flex items-center justify-center gap-1.5 animate-pulse">
            {isAudio ? (
              <PhoneCall className="w-4 h-4 text-emerald-400" />
            ) : (
              <Video className="w-4 h-4 text-emerald-400" />
            )}

            <span>
              Incoming {isAudio ? "Audio" : "Video"} Call
            </span>
          </p>

          {(hasInrRate || hasCoinsRate) && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-bold text-emerald-300">
              {hasInrRate && <span>Earn ~₹{hostInrRate.toFixed(2)}/min</span>}
              {hasInrRate && hasCoinsRate && <span className="text-emerald-400/60">•</span>}
              {hasCoinsRate && <span className="text-amber-200">{coinsRate}c/min</span>}
            </div>
          )}
        </div>

        {/* Auto-Timeout Countdown */}
        <div
          className="text-[11px] font-mono text-gray-400"
          aria-live="polite"
        >
          Auto decline in{" "}
          <strong className="text-amber-400 font-bold">
            {countdown}s
          </strong>
        </div>

        {/* Accept and Decline Actions */}
        <div className="flex items-center justify-center gap-4 pt-2">

          {/* Decline Call */}
          <button
            type="button"
            onClick={handleDecline}
            className="w-14 h-14 rounded-full bg-gradient-to-tr from-rose-600 via-pink-600 to-red-500 text-white flex items-center justify-center shadow-lg shadow-rose-950/60 hover:scale-105 active:scale-95 transition-all cursor-pointer"
            title="Decline Call"
            aria-label="Decline incoming call"
          >
            <PhoneOff className="w-6 h-6" />
          </button>

          {/* Accept Call */}
          <button
            type="button"
            onClick={handleAccept}
            className="w-14 h-14 rounded-full bg-gradient-to-tr from-emerald-500 via-teal-400 to-green-400 text-white flex items-center justify-center shadow-lg shadow-emerald-950/60 hover:scale-105 active:scale-95 transition-all cursor-pointer animate-bounce"
            title="Accept Call"
            aria-label="Accept incoming call"
          >
            <PhoneCall className="w-6 h-6" />
          </button>

        </div>
      </div>
    </div>
  );
}

export default IncomingCallModal;
