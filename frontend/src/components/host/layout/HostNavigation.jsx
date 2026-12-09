
import React from "react";
import { PhoneCall, Video, Zap } from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";

/**
 * RoseSparke Host Navigation Component
 *
 * Bottom navigation and service mode selector
 * for Audio Call, Video Call, and Both modes.
 */
export function HostNavigation({
  activeHost,
  activeSection,
  onSelectServiceMode,
  onSwitchSection,
}) {
  const currentPref = String(
    activeHost?.servicePreference ||
      activeHost?.serviceType ||
      "both"
  ).toLowerCase();

  const hasAudio = currentPref.includes("audio") || currentPref.includes("voice");
  const hasVideo = currentPref.includes("video");
  const isBothActive =
    currentPref.includes("both") || (hasAudio && hasVideo) || (!hasAudio && !hasVideo);
  const isAudioActive = !isBothActive && hasAudio;
  const isVideoActive = !isBothActive && hasVideo;

  const handleModeSelect = (mode) => {
    triggerHaptic(15);

    onSelectServiceMode?.(mode);

    if (activeSection !== "calls") {
      onSwitchSection?.("calls");
    }
  };

  const modes = [
    {
      id: "audio",
      label: "Audio Call",
      value: "Audio Call",
      icon: PhoneCall,
      active: isAudioActive,
      className:
        "bg-gradient-to-r from-cyan-500 via-blue-600 to-purple-600 text-white shadow-[0_0_20px_rgba(6,182,212,0.6)] border border-cyan-400/50",
      iconClassName: "",
    },
    {
      id: "video",
      label: "Video Call",
      value: "Video Call",
      icon: Video,
      active: isVideoActive,
      className:
        "bg-gradient-to-r from-fuchsia-600 via-pink-600 to-purple-600 text-white shadow-[0_0_20px_rgba(217,70,239,0.6)] border border-fuchsia-400/50",
      iconClassName: "",
    },
    {
      id: "both",
      label: "Both",
      value: "Both",
      icon: Zap,
      active: isBothActive,
      className:
        "bg-gradient-to-r from-purple-600 via-fuchsia-600 to-pink-600 text-white shadow-[0_0_22px_rgba(217,70,239,0.65)] border border-fuchsia-400/60",
      iconClassName: "text-amber-300 fill-current",
    },
  ];

  return (
    <footer
      className={`z-40 w-full shrink-0 border-t border-white/10 bg-[#070712] pb-safe ${
        activeSection === "calls"
          ? "px-[1px] py-1"
          : "px-3.5 py-2"
      }`}
    >
      <div
        className={`mx-auto w-full rounded-full border border-white/10 bg-[#090a18]/90 p-1.5 shadow-2xl backdrop-blur-xl sm:rounded-2xl ${
          activeSection === "calls" ? "max-w-none" : "max-w-md"
        }`}
      >
        <div className="grid grid-cols-3 gap-1.5">
          {modes.map((mode) => {
            const Icon = mode.icon;

            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => handleModeSelect(mode.value)}
                aria-label={`Select ${mode.label} mode`}
                aria-pressed={mode.active}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-2.5 text-xs font-bold transition-all active:scale-95 ${
                  mode.active
                    ? mode.className
                    : "text-gray-400 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${mode.iconClassName}`}
                  aria-hidden="true"
                />

                <span className="truncate">
                  {mode.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </footer>
  );
}

export default HostNavigation;
