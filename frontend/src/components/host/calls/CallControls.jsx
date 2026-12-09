
/**
 * RoseSparke Call Controls
 *
 * Floating call controls for:
 * - Offline
 * - Ringing
 * - Connected
 * - Standby
 */

import React from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  PhoneOff,
  PhoneCall,
  Volume2,
  Volume1,
  MoreHorizontal,
  ShieldAlert,
} from "lucide-react";

import { triggerHaptic } from "../../../utils/haptics";

export function CallControls({
  isAudioExperience = false,
  isHostOnline = false,
  activeCallEvent = null,
  isMuted = false,
  isVideoOff = false,
  isFrontCamera = true,
  isSpeakerOn = true,
  moreMenuOpen = false,
  setMoreMenuOpen,
  moreMenuRef,
  onToggleMute,
  onToggleVideo,
  onFlipCamera,
  onToggleSpeaker,
  onAcceptCall,
  onDeclineCall,
  onEndCall,
  onOpenReportModal,
  onOpenBlockModal,
}) {
  const isRinging = activeCallEvent?.status === "ringing";
  const isConnected = activeCallEvent?.status === "connected";

  const closeMoreMenu = () => {
    setMoreMenuOpen?.(false);
  };

  const toggleMoreMenu = () => {
    triggerHaptic(10);
    setMoreMenuOpen?.((previous) => !previous);
  };

  const handleAction = (callback, closeMenu = false) => {
    callback?.();

    if (closeMenu) {
      closeMoreMenu();
    }
  };

  const handleReportCategory = (category) => {
    triggerHaptic(15);
    closeMoreMenu();
    onOpenBlockModal?.(category);
  };

  const renderControlButton = ({
    onClick,
    title,
    icon,
    active = false,
    activeClassName = "",
    inactiveClassName = "",
    size = "normal",
    disabled = false,
  }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={`flex items-center justify-center rounded-full shadow-lg transition-all active:scale-95 ${
        size === "large"
          ? "h-14 w-14 border-2 sm:h-16 sm:w-16"
          : "h-12 w-12 border"
      } ${
        active
          ? activeClassName
          : inactiveClassName
      } ${
        disabled
          ? "cursor-not-allowed opacity-50"
          : "cursor-pointer"
      }`}
    >
      {icon}
    </button>
  );

  const renderMuteControl = () => (
    <div className="flex flex-col items-center gap-1">
      {renderControlButton({
        onClick: () => handleAction(onToggleMute),
        title: isMuted ? "Unmute Microphone" : "Mute Microphone",
        active: isMuted,
        activeClassName:
          "border-2 border-rose-500 bg-rose-600/90 text-white shadow-[0_0_15px_rgba(244,63,94,0.5)]",
        inactiveClassName:
          "border-white/25 bg-black/60 text-white backdrop-blur-md hover:border-white/50",
        icon: isMuted ? (
          <MicOff className="h-5 w-5 text-white" />
        ) : (
          <Mic className="h-5 w-5 text-gray-200" />
        ),
      })}

      <span className="text-[11px] font-bold tracking-tight text-gray-200">
        {isMuted ? "Unmute" : "Mute"}
      </span>
    </div>
  );

  const renderVideoToggleControl = () => (
    <div className="flex flex-col items-center gap-1">
      {renderControlButton({
        onClick: () => handleAction(onToggleVideo),
        title: isVideoOff ? "Turn Camera On" : "Turn Camera Off",
        active: isVideoOff,
        activeClassName:
          "border-2 border-rose-500 bg-rose-600/90 text-white shadow-[0_0_15px_rgba(244,63,94,0.5)]",
        inactiveClassName:
          "border-white/25 bg-black/60 text-white backdrop-blur-md hover:border-white/50",
        icon: isVideoOff ? (
          <VideoOff className="h-5 w-5 text-white" />
        ) : (
          <Video className="h-5 w-5 text-gray-200" />
        ),
      })}

      <span className="text-[11px] font-bold tracking-tight text-gray-200">
        {isVideoOff ? "Cam Off" : "Camera"}
      </span>
    </div>
  );

  const renderCameraFlipControl = () => (
    <div className="flex flex-col items-center gap-1">
      {renderControlButton({
        onClick: () => handleAction(onFlipCamera),
        title: `Rotate Camera (${isFrontCamera ? "Front" : "Back"})`,
        inactiveClassName:
          "border-white/25 bg-black/60 text-white backdrop-blur-md hover:border-white/50",
        icon: (
          <SwitchCamera className="h-5 w-5 text-gray-200 transition-transform group-hover:text-white active:rotate-180" />
        ),
      })}

      <span className="text-[11px] font-bold tracking-tight text-gray-200">
        Rotate
      </span>
    </div>
  );

  const renderEndCallControl = ({
    ringing = false,
  } = {}) => (
    <div className="flex flex-col items-center gap-1">
      {renderControlButton({
        onClick: () =>
          handleAction(ringing ? onDeclineCall : onEndCall),
        title: ringing ? "Decline Call" : "End Call",
        size: "large",
        inactiveClassName:
          "border-rose-300/80 bg-gradient-to-tr from-rose-600 via-pink-600 to-red-500 text-white shadow-[0_0_30px_rgba(244,63,94,0.85)] hover:scale-105",
        icon: (
          <PhoneOff className="h-6 w-6 sm:h-7 sm:w-7" />
        ),
      })}

      <span className="text-[11px] font-black tracking-tight text-rose-300">
        {ringing ? "Decline" : "End"}
      </span>
    </div>
  );

  const renderAcceptControl = () => (
    <div className="flex flex-col items-center gap-1">
      {renderControlButton({
        onClick: () => handleAction(onAcceptCall),
        title: "Accept Call",
        size: "large",
        inactiveClassName:
          "border-emerald-100 bg-gradient-to-tr from-emerald-500 via-teal-400 to-green-400 text-white shadow-[0_0_35px_rgba(16,185,129,0.9)] animate-bounce hover:scale-105",
        icon: (
          <PhoneCall className="h-6 w-6 sm:h-7 sm:w-7" />
        ),
      })}

      <span className="animate-pulse text-[11px] font-black tracking-tight text-emerald-300">
        Accept
      </span>
    </div>
  );

  const renderSpeakerControl = () => (
    <div className="flex flex-col items-center gap-1">
      {renderControlButton({
        onClick: () => handleAction(onToggleSpeaker),
        title: isSpeakerOn
          ? "Loudspeaker active"
          : "Normal sound active",
        active: isSpeakerOn,
        activeClassName:
          "border-2 border-cyan-400 bg-cyan-500/20 text-cyan-300 shadow-[0_0_22px_rgba(6,182,212,0.6)]",
        inactiveClassName:
          "border-white/25 bg-black/60 text-gray-200 backdrop-blur-md hover:border-white/50",
        icon: isSpeakerOn ? (
          <Volume2 className="h-5 w-5 text-cyan-300" />
        ) : (
          <Volume1 className="h-5 w-5 text-gray-200" />
        ),
      })}

      <span
        className={`text-[11px] font-bold tracking-tight ${
          isSpeakerOn ? "text-cyan-300" : "text-gray-200"
        }`}
      >
        {isSpeakerOn ? "Speaker" : "Normal"}
      </span>
    </div>
  );

  const renderMoreMenuButton = () => (
    <div
      className="relative flex flex-col items-center gap-1"
      ref={moreMenuRef}
    >
      {renderControlButton({
        onClick: toggleMoreMenu,
        title: "More Options",
        inactiveClassName:
          "border-white/25 bg-black/60 text-white backdrop-blur-md hover:border-white/50",
        icon: (
          <MoreHorizontal className="h-5 w-5 text-gray-200" />
        ),
      })}

      <span className="text-[11px] font-bold tracking-tight text-gray-200">
        More
      </span>

      {moreMenuOpen && renderMoreMenu()}
    </div>
  );

  const renderReportButton = () => (
    <button
      type="button"
      onClick={() => handleAction(onOpenReportModal, true)}
      className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-rose-300 transition-colors hover:bg-rose-500/20"
    >
      <ShieldAlert className="h-4 w-4 text-rose-400" />
      <span>General Safety Report</span>
    </button>
  );

  const renderMoreMenu = () => (
    <div className="absolute bottom-full right-0 z-40 mb-3 w-60 space-y-1 rounded-2xl border border-blue-500/50 bg-[#090616]/95 p-2 text-xs shadow-2xl backdrop-blur-2xl sm:w-64">
      {!isAudioExperience && (
        <button
          type="button"
          onClick={() => handleReportCategory("nudity")}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/10"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-rose-500 bg-rose-500/15">
            <span className="text-[10px] font-black leading-none text-rose-400">
              18
            </span>
          </span>

          <span className="text-xs font-bold tracking-wide text-white">
            Block &amp; Report: Nudity
          </span>
        </button>
      )}

      <button
        type="button"
        onClick={() => handleReportCategory("sexual_talking")}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/10"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
          <svg
            className="h-4 w-4 fill-current text-purple-200"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M20 2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14l4 4V4c0-1.1-.9-2-2-2zM8 11a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z" />
          </svg>
        </span>

        <span className="text-xs font-bold tracking-wide text-yellow-400">
          Block &amp; Report: Sexual Conduct
        </span>
      </button>

      <button
        type="button"
        onClick={() => handleReportCategory("abuse")}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/10"
      >
        <ShieldAlert className="h-4 w-4 shrink-0 text-rose-500" />

        <span className="text-xs font-bold tracking-wide text-white">
          Block &amp; Report: Abuse
        </span>
      </button>

      <div className="my-1 border-t border-white/10" />

      {renderReportButton()}
    </div>
  );

  const renderRingingMenu = () => (
    <div className="absolute bottom-full right-0 z-40 mb-3 w-56 space-y-1 rounded-2xl border border-blue-500/50 bg-[#090616]/95 p-2 text-xs shadow-2xl backdrop-blur-2xl sm:w-60">
      <button
        type="button"
        onClick={() => handleAction(onOpenReportModal, true)}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-rose-300 transition-colors hover:bg-rose-500/20"
      >
        <ShieldAlert className="h-4 w-4 text-rose-400" />
        <span className="font-bold">Report Caller</span>
      </button>
    </div>
  );

  const renderOfflineState = () => (
    <div className="pointer-events-auto relative z-20 flex items-center justify-center bg-gradient-to-t from-black/85 via-black/35 to-transparent px-4 pb-4 pt-10">
      <div className="flex items-center gap-2 rounded-full border border-zinc-700/60 bg-zinc-900/90 px-4 py-2 text-xs font-semibold text-zinc-400 shadow-lg">
        <span className="h-2 w-2 rounded-full bg-zinc-500" />
        <span>
          Workstation Offline • Turn Online to receive calls
        </span>
      </div>
    </div>
  );

  // 1. Offline
  if (!isHostOnline) {
    return renderOfflineState();
  }

  // 2. Ringing
  if (isRinging) {
    return (
      <div className="pointer-events-auto relative z-20 flex items-end justify-center gap-2 bg-gradient-to-t from-black/90 via-black/40 to-transparent px-2 pb-3 pt-10 sm:gap-3.5 sm:px-4 sm:pb-4">
        {renderMuteControl()}

        {!isAudioExperience && renderCameraFlipControl()}

        {renderEndCallControl({ ringing: true })}

        {renderAcceptControl()}

        <div
          className="relative flex flex-col items-center gap-1"
          ref={moreMenuRef}
        >
          {renderControlButton({
            onClick: toggleMoreMenu,
            title: "More Options",
            inactiveClassName:
              "border-white/25 bg-black/60 text-white backdrop-blur-md hover:border-white/50",
            icon: (
              <MoreHorizontal className="h-5 w-5 text-gray-200" />
            ),
          })}

          <span className="text-[11px] font-bold tracking-tight text-gray-200">
            More
          </span>

          {moreMenuOpen && renderRingingMenu()}
        </div>
      </div>
    );
  }

  // 3. Connected
  if (isConnected) {
    return (
      <div className="pointer-events-auto relative z-20 flex items-end justify-center gap-2 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-2 pb-3 pt-12 sm:gap-3 sm:px-4 sm:pb-4">
        {renderMuteControl()}

        {!isAudioExperience && typeof onToggleVideo === "function" && renderVideoToggleControl()}

        {!isAudioExperience && renderCameraFlipControl()}

        {renderEndCallControl()}

        {renderSpeakerControl()}

        {renderMoreMenuButton()}
      </div>
    );
  }

  // 4. Standby (hide caller report/block menu when no caller is connected)
  return (
    <div className="pointer-events-auto relative z-20 flex items-center justify-between gap-3 px-3 pb-3 sm:px-6">
      {renderMuteControl()}

      <div className="flex items-center gap-2 rounded-full border border-teal-500/35 bg-[#121630]/90 px-4 py-2 text-xs font-bold text-teal-300 shadow-[0_0_15px_rgba(20,184,166,0.2)] backdrop-blur-md">
        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />

        <span>
          Waiting for {isAudioExperience ? "Audio" : "Video"} Calls...
        </span>
      </div>

      {!isAudioExperience && typeof onToggleVideo === "function" ? (
        renderVideoToggleControl()
      ) : (
        <div className="w-12" aria-hidden="true" />
      )}
    </div>
  );
}

export default CallControls;
