
/**
 * RoseSparke Host Status Card Component
 *
 * Features:
 * - Workstation online/offline status
 * - Online/offline toggle
 * - Active service preference
 */

import React from "react";
import { Activity } from "lucide-react";

import { triggerHaptic } from "../../../utils/haptics";

const formatServiceType = (rawType) => {
  const normalized = String(rawType ?? "both").trim().toLowerCase();

  if (
    normalized === "both" ||
    (normalized.includes("audio") && normalized.includes("video"))
  ) {
    return "Audio & Video";
  }

  if (
    normalized === "audio" ||
    normalized === "audio call" ||
    normalized === "voice"
  ) {
    return "Audio";
  }

  if (normalized === "video" || normalized === "video call") {
    return "Video";
  }

  return "Audio & Video";
};

export function HostStatusCard({
  activeHost,
  isHostOnline = false,
  onToggleOnline,
}) {
  const rawServiceType =
    activeHost?.serviceType || activeHost?.servicePreference || "both";
  const serviceLabel = formatServiceType(rawServiceType);

  const handleToggleOnline = () => {
    if (typeof onToggleOnline !== "function") {
      return;
    }

    triggerHaptic(15);
    onToggleOnline(!isHostOnline);
  };

  return (
    <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 shadow-lg flex items-center justify-between gap-3">
      {/* Workstation Status */}
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
            isHostOnline
              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
              : "bg-zinc-800/80 border-zinc-700/60 text-zinc-400"
          }`}
        >
          <Activity className="w-5 h-5" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm text-white">
              {isHostOnline
                ? "Workstation Online"
                : "Workstation Offline"}
            </span>

            <span
              className={`w-2 h-2 rounded-full ${
                isHostOnline
                  ? "bg-emerald-400 shadow-[0_0_8px_#10b981] animate-pulse"
                  : "bg-zinc-500"
              }`}
              aria-label={isHostOnline ? "Online" : "Offline"}
            />
          </div>

          <p className="text-[11px] text-gray-400 truncate">
            {isHostOnline
              ? `Ready for ${serviceLabel} calls`
              : "Hidden from Discover & client calls"}
          </p>
        </div>
      </div>

      {/* Online / Offline Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleToggleOnline}
          disabled={typeof onToggleOnline !== "function"}
          aria-pressed={isHostOnline}
          aria-label={
            isHostOnline
              ? "Take workstation offline"
              : "Bring workstation online"
          }
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm active:scale-95 ${
            isHostOnline
              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30"
              : "bg-zinc-800 text-zinc-300 border border-zinc-700 hover:bg-zinc-700"
          } ${
            typeof onToggleOnline === "function"
              ? "cursor-pointer"
              : "cursor-not-allowed opacity-50"
          }`}
        >
          {isHostOnline ? "Go Offline" : "Go Online"}
        </button>
      </div>
    </div>
  );
}

export default HostStatusCard;
