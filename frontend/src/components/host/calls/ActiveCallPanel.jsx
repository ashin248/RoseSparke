
/**
 * RoseSparke Active Call Panel
 *
 * Unified workstation for audio and video calls.
 * Includes host menu, camera preview, draggable PiP, and fullscreen mode.
 */

import React, { useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  Zap,
  MoreVertical,
  Moon,
  Video,
  VideoOff,
  Camera,
  Maximize2,
  Minimize2,
  Wallet,
  LogOut,
  ChevronRight,
  KeyRound,
  Radio,
  Clock,
  Building2,
  User,
  ShieldAlert,
  Settings,
} from "lucide-react";

import { DEFAULT_APP_AVATAR } from "../../../utils/imageUpload";

import { triggerHaptic } from "../../../utils/haptics";
import { useRoseSparkeStore } from "../../../context/RoseSparkeStore";
import { formatDurationHHMMSS } from "../../../services/host/hostCallService";

export function ActiveCallPanel({
  isAudioExperience,
  isHostOnline,
  activeHost,
  activeHostAvatar,
  activeCallEvent,
  callSeconds,
  ringingCountdown = 30,

  // WebRTC & Media
  localVideoRef,
  localStreamRef,
  remoteCallerVideoRef,
  attachRemoteCallerVideo = null,
  cameraActive,
  cameraInUseConflict,
  hasRemoteCallerStream,
  hasRemoteCallerVideo = null,
  isReconnecting = false,
  isVideoOff,
  isFrontCamera,
  startCamera,
  stopCamera,

  // Fullscreen & PiP
  isFullscreen,
  videoCardRef,
  toggleFullscreen,
  pipPosition,
  handlePipMouseDown,
  handlePipTouchStart,

  // Host Menu & Wallet
  hostTopMenuOpen,
  setHostTopMenuOpen,
  hostTopMenuRef,
  onSwitchSection,
  onToggleOnline,
  onOpenWalletSheet,
  onOpenPhotoModal,
  onOpenChangePinModal,
  onLogout,

  // Bottom Controls
  children,
}) {
  const { callPricing } = useRoseSparkeStore();
  const hostName = activeHost?.name || "Host";
  const hostOnline = Boolean(isHostOnline);
  const callerName = activeCallEvent?.callerName || "Caller";
  const walletBalanceNum = Number(activeHost?.walletBalance);
  const safeWalletBalance =
    Number.isFinite(walletBalanceNum) && walletBalanceNum > 0 ? walletBalanceNum : 0;
  const formattedWalletBalance = safeWalletBalance.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const formattedShortWalletBalance = Math.floor(safeWalletBalance).toLocaleString("en-IN");
  const hasPin = activeHost?.hasPin !== false;

  const avatarSrc =
    activeHostAvatar || DEFAULT_APP_AVATAR;

  const attachPipLocalVideo = useCallback(
    (element) => {
      const stream = localStreamRef?.current;
      if (element && stream && element.srcObject !== stream) {
        element.srcObject = stream;
        element.play()?.catch(() => {});
      }
    },
    [localStreamRef]
  );

  const safeCountdown = Math.max(0, Math.min(30, Number(ringingCountdown) || 0));
  const countdownPct = Math.round((safeCountdown / 30) * 100);
  const countdownUrgencyClass =
    safeCountdown <= 5
      ? "border-rose-400/60 bg-rose-500/20 text-rose-200 animate-pulse"
      : safeCountdown <= 10
      ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
      : "border-cyan-400/40 bg-cyan-500/15 text-cyan-200";

  const callDuration =
    activeCallEvent?.status === "connected"
      ? formatDurationHHMMSS(callSeconds)
      : activeCallEvent?.status === "ringing"
        ? `Ringing • ${safeCountdown}s`
        : "00:00";

  const closeHostMenu = () => {
    setHostTopMenuOpen(false);
  };

  const handleMenuToggle = () => {
    triggerHaptic(10);
    setHostTopMenuOpen((previous) => !previous);
  };

  const handleGoOnline = () => {
    onToggleOnline?.(true);
  };

  const handleToggleOnline = () => {
    triggerHaptic(15);
    onToggleOnline?.(!hostOnline);
  };

  const handleWalletClick = () => {
    triggerHaptic(10);
    closeHostMenu();
    onSwitchSection?.("about");
  };

  const handlePhotoClick = () => {
    triggerHaptic(10);
    closeHostMenu();
    onOpenPhotoModal?.();
  };

  const handlePinClick = () => {
    triggerHaptic(10);
    closeHostMenu();
    onOpenChangePinModal?.();
  };

  const handleLogout = () => {
    triggerHaptic(10);
    closeHostMenu();
    onLogout?.();
  };

  const handleAvatarError = (event) => {
    event.currentTarget.onerror = null;
    event.currentTarget.src = DEFAULT_APP_AVATAR;
  };

  const renderHostTopMenu = () => (
    <div className="absolute right-0 top-full z-50 mt-2 w-48 space-y-1 rounded-2xl border border-fuchsia-500/80 bg-[#0e071e]/95 p-2 text-left shadow-[0_12px_40px_rgba(217,70,239,0.45),0_0_25px_rgba(0,0,0,0.9)] backdrop-blur-2xl sm:w-52">
      {/* Host Profile */}
      <div className="flex items-center gap-2.5 px-2.5 py-1.5">
        <div className="relative shrink-0">
          <img
            src={avatarSrc}
            alt={hostName}
            className="h-7 w-7 rounded-full object-cover ring-1 ring-fuchsia-400"
            onError={handleAvatarError}
          />

          <span
            className={`absolute bottom-0 right-0 h-2 w-2 rounded-full border border-[#0e071e] ${
              hostOnline
                ? "bg-emerald-400 shadow-[0_0_6px_#10b981]"
                : "bg-zinc-500"
            }`}
          />
        </div>

        <span className="truncate text-sm font-extrabold text-white">
          {hostName}
        </span>
      </div>

      <div className="my-1 border-t border-white/10" />

      {/* Wallet */}
      <button
        type="button"
        onClick={handleWalletClick}
        className="group flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
      >
        <div className="flex items-center gap-2.5 text-gray-200">
          <Wallet className="h-4 w-4 shrink-0 text-gray-300 transition-colors group-hover:text-emerald-400" />

          <span className="text-xs font-semibold">
            Wallet
          </span>
        </div>

        <span className="text-xs font-black tracking-tight text-[#10b981]">
          ₹{formattedWalletBalance}
        </span>
      </button>

      <div className="my-1 border-t border-white/10" />

      {/* Online Status */}
      <button
        type="button"
        onClick={handleToggleOnline}
        className="group flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
      >
        <div className="flex items-center gap-2.5 text-gray-200">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              hostOnline
                ? "animate-pulse bg-emerald-400 shadow-[0_0_8px_#10b981]"
                : "bg-zinc-500"
            }`}
          />

          <span className="text-xs font-semibold">
            {hostOnline
              ? "Online status"
              : "Offline status"}
          </span>
        </div>

        <ChevronRight className="h-4 w-4 text-gray-400 transition-colors group-hover:text-white" />
      </button>

      <div className="my-1 border-t border-white/10" />

      {/* Profile Photo */}
      <button
        type="button"
        onClick={handlePhotoClick}
        className="group flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
      >
        <div className="flex items-center gap-2.5 text-gray-200">
          <Camera className="h-4 w-4 shrink-0 text-fuchsia-400" />

          <span className="text-xs font-semibold">
            Profile Photo
          </span>
        </div>

        <ChevronRight className="h-4 w-4 text-gray-400 transition-colors group-hover:text-white" />
      </button>

      <div className="my-1 border-t border-white/10" />

      {/* Security PIN */}
      <button
        type="button"
        onClick={handlePinClick}
        className="group flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
      >
        <div className="flex items-center gap-2.5 text-gray-200">
          <KeyRound className="h-4 w-4 shrink-0 text-amber-400" />

          <span className="text-xs font-semibold">
            Security PIN
          </span>
        </div>

        <span className="rounded border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
          {hasPin ? "••••" : "Not Set"}
        </span>
      </button>

      <div className="my-1 border-t border-white/10" />

      {/* Direct Host Page Links */}
      {[
        { to: "/host/history", label: "Call History", icon: Clock, color: "text-purple-400" },
        { to: "/host/payouts", label: "Payouts & Bank", icon: Building2, color: "text-orange-400" },
        { to: "/host/profile", label: "Host Profile", icon: User, color: "text-fuchsia-400" },
        { to: "/host/safety", label: "Safety & Policy", icon: ShieldAlert, color: "text-rose-400" },
        { to: "/host/settings", label: "Settings", icon: Settings, color: "text-cyan-400" },
      ].map((navItem) => {
        const NavIcon = navItem.icon;
        return (
          <Link
            key={navItem.to}
            to={navItem.to}
            onClick={() => {
              triggerHaptic(10);
              closeHostMenu();
            }}
            className="group flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
          >
            <div className="flex items-center gap-2.5 text-gray-200">
              <NavIcon className={`h-4 w-4 shrink-0 ${navItem.color}`} />
              <span className="text-xs font-semibold">{navItem.label}</span>
            </div>
            <ChevronRight className="h-4 w-4 text-gray-400 transition-colors group-hover:text-white" />
          </Link>
        );
      })}

      <div className="my-1 border-t border-white/10" />

      {/* Logout */}
      <button
        type="button"
        onClick={handleLogout}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-rose-300 transition-colors hover:bg-rose-500/20"
      >
        <LogOut className="h-4 w-4 shrink-0 text-rose-400" />

        <span className="text-xs font-semibold">
          Logout
        </span>
      </button>
    </div>
  );

  const renderWalletBalancePill = () => (
    <button
      type="button"
      onClick={() => {
        triggerHaptic(12);
        onOpenWalletSheet?.();
      }}
      aria-label="Open instant payout wallet"
      title="Instant Payout Wallet"
      className="flex cursor-pointer items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-950/75 px-3 py-1.5 text-xs font-black text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.3)] backdrop-blur-md transition-all hover:bg-emerald-900/80 active:scale-95"
    >
      <span>₹{formattedShortWalletBalance}</span>
      <Zap className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" aria-hidden="true" />
    </button>
  );

  const renderHostMenuButton = () => (
    <div className="relative" ref={hostTopMenuRef}>
      <button
        type="button"
        onClick={handleMenuToggle}
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-fuchsia-500/60 bg-black/60 text-white shadow-lg backdrop-blur-md transition-all hover:border-fuchsia-400 active:scale-95 sm:h-10 sm:w-10"
        title="Host Options"
        aria-label="Host Options"
        aria-expanded={hostTopMenuOpen}
      >
        <MoreVertical className="h-5 w-5 text-white" />
      </button>

      {hostTopMenuOpen && renderHostTopMenu()}
    </div>
  );

  const renderCallStatus = (type) => (
    <div className="flex items-center gap-2 rounded-full border border-white/20 bg-black/60 px-3.5 py-1.5 text-xs font-bold text-white shadow-xl backdrop-blur-md">
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${
          hostOnline
            ? "animate-pulse bg-emerald-400 shadow-[0_0_8px_#10b981]"
            : "bg-zinc-500"
        }`}
      />

      {type === "audio" ? (
        <Activity className="h-3.5 w-3.5 text-teal-400" />
      ) : (
        <Video className="h-3.5 w-3.5 text-white" />
      )}

      <span className="tracking-wide">
        {type === "audio" ? "Audio Call" : "Video Call"}
      </span>

      <span className="text-white/30">•</span>

      <span className="font-mono font-extrabold tracking-wider text-emerald-300">
        {callDuration}
      </span>
    </div>
  );

  const renderOfflineScreen = (type) => (
    <div className="relative z-10 my-auto flex flex-col items-center justify-center space-y-4 py-4 text-center">
      <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-zinc-700/60 bg-zinc-900/90 shadow-xl">
        <Moon className="h-10 w-10 text-zinc-400" />
      </div>

      <div className="space-y-1">
        <h3 className="text-lg font-black text-white">
          {type === "audio"
            ? "Audio Workstation is Offline"
            : "Video Workstation is Offline"}
        </h3>

        <p className="mx-auto max-w-xs text-xs text-zinc-400">
          You are currently Offline. Turn Online to receive{" "}
          {type} calls from clients.
        </p>
      </div>

      <button
        type="button"
        onClick={handleGoOnline}
        className="flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(16,185,129,0.5)] transition-all hover:scale-105 active:scale-95"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
        <span>Go Online Now</span>
      </button>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      {isAudioExperience ? (
        /* AUDIO CALL WORKSTATION */
        <div className="relative flex h-full min-h-0 w-full flex-1 flex-col rounded-[28px] bg-gradient-to-br from-cyan-400 via-teal-400 to-fuchsia-500 p-[1.5px] shadow-[0_0_30px_rgba(6,182,212,0.3)]">
          <div className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[26.5px] bg-gradient-to-b from-[#080c1e] via-[#060814] to-[#04040a] p-4 transition-all select-none sm:p-5">
            {/* Ambient Background */}
            <div className="pointer-events-none absolute -left-12 top-1/4 h-64 w-64 rounded-full bg-cyan-500/15 blur-[85px]" />
            <div className="pointer-events-none absolute -right-12 bottom-1/4 h-64 w-64 rounded-full bg-fuchsia-600/15 blur-[85px]" />

            {/* Top Bar */}
            <div className="relative z-20 flex items-center justify-between">
              <div className="flex items-center gap-2 rounded-full border border-teal-500/35 bg-black/60 px-3.5 py-1.5 text-xs font-bold text-white shadow-xl backdrop-blur-md">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    hostOnline
                      ? "animate-pulse bg-emerald-400 shadow-[0_0_8px_#10b981]"
                      : "bg-zinc-500"
                  }`}
                />

                <Activity className="h-3.5 w-3.5 text-teal-400" />

                <span className="tracking-wide">
                  Audio Call
                </span>

                <span className="text-white/30">•</span>

                <span className="font-mono font-extrabold tracking-wider text-emerald-300">
                  {callDuration}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {renderWalletBalancePill()}
                {renderHostMenuButton()}
              </div>
            </div>

            {/* Audio Workstation Content */}
            {!hostOnline ? (
              renderOfflineScreen("audio")
            ) : (
              <div className="relative z-10 my-auto flex flex-col items-center justify-center space-y-3 py-2 text-center">
                {/* Host / Caller Avatar */}
                <div className="relative flex items-center justify-center">
                  <div className="pointer-events-none absolute -inset-14 rounded-full border border-teal-500/20 opacity-30 sm:-inset-16" />
                  <div className="pointer-events-none absolute -inset-8 rounded-full border border-cyan-400/25 opacity-40 sm:-inset-10" />
                  <div className="pointer-events-none absolute -inset-4 rounded-full border border-cyan-300/35 opacity-50 sm:-inset-5" />

                  <div className="relative z-10 rounded-full bg-gradient-to-tr from-cyan-400 via-blue-500 to-fuchsia-500 p-1.5 shadow-[0_0_40px_rgba(6,182,212,0.65)]">
                    <img
                      src={
                        activeCallEvent
                          ? DEFAULT_APP_AVATAR
                          : avatarSrc
                      }
                      alt={activeCallEvent ? callerName : hostName}
                      className="h-32 w-32 rounded-full object-cover sm:h-40 sm:w-40"
                      onError={handleAvatarError}
                    />
                  </div>
                </div>

                {/* Audio Waveform */}
                <div className="flex items-center justify-center gap-1.5 pb-1 pt-2">
                  {[4, 10, 16, 24, 18, 12, 28, 14, 8, 22, 16, 6].map(
                    (height, index) => (
                      <span
                        key={height + "-" + index}
                        className="w-1 animate-pulse rounded-full bg-gradient-to-t from-cyan-400 to-fuchsia-500"
                        style={{
                          height: `${
                            activeCallEvent?.status === "connected"
                              ? height
                              : Math.max(4, height / 3)
                          }px`,
                          animationDelay: `${index * 120}ms`,
                        }}
                      />
                    )
                  )}
                </div>

                {/* Caller Information */}
                <div className="space-y-1">
                  <h3 className="text-xl font-black tracking-tight text-white sm:text-2xl">
                    {activeCallEvent ? callerName : hostName}
                  </h3>

                  <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-black/40 px-3 py-1 text-xs font-semibold text-teal-300">
                    <Radio className="h-3.5 w-3.5 animate-pulse text-teal-400" />

                    <span>
                      {activeCallEvent?.status === "connected" && isReconnecting
                        ? "Reconnecting caller network..."
                        : activeCallEvent?.status === "connected"
                          ? "Audio Call in Progress"
                          : activeCallEvent?.status === "ringing"
                            ? "Incoming Audio Call"
                            : "Audio Line Active • Standby"}
                    </span>
                  </div>

                  {activeCallEvent?.status === "ringing" &&
                    (() => {
                      const inrRate = Number(
                        activeCallEvent.hostEarningsPerMin ?? callPricing?.audioHostPerMinute
                      );
                      const coinRate = Number(
                        activeCallEvent.coinsPerMin ??
                          activeCallEvent.ratePerMin ??
                          callPricing?.audioCoinsPerMinute
                      );
                      const hasInr = Number.isFinite(inrRate) && inrRate > 0;
                      const hasCoins = Number.isFinite(coinRate) && coinRate > 0;
                      if (!hasInr && !hasCoins) return null;
                      return (
                        <div className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-[11px] font-bold text-emerald-300">
                          {hasInr && <span>Earn ~₹{inrRate.toFixed(2)}/min</span>}
                          {hasInr && hasCoins && <span className="text-emerald-400/60">•</span>}
                          {hasCoins && <span className="text-amber-200">{coinRate}c/min</span>}
                        </div>
                      );
                    })()}

                  {activeCallEvent?.status === "ringing" && (
                    <div className="mt-2 flex flex-col items-center gap-1.5">
                      <div
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-mono font-extrabold ${countdownUrgencyClass}`}
                        aria-live="polite"
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>Auto-dismiss in {safeCountdown}s</span>
                      </div>
                      <div className="h-1.5 w-44 overflow-hidden rounded-full bg-white/10">
                        <div
                          className={`h-full rounded-full transition-all duration-1000 linear ${
                            safeCountdown <= 5
                              ? "bg-rose-500"
                              : safeCountdown <= 10
                              ? "bg-amber-400"
                              : "bg-gradient-to-r from-emerald-400 to-cyan-400"
                          }`}
                          style={{ width: `${countdownPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Bottom Controls */}
            {children}
          </div>
        </div>
      ) : (
        /* VIDEO CALL WORKSTATION */
        <div
          ref={videoCardRef}
          className={`relative h-full min-h-0 w-full flex-1 ${
            isFullscreen
              ? "fixed inset-0 z-50 h-screen max-h-none rounded-none border-none bg-black"
              : "flex flex-col rounded-[28px] bg-gradient-to-br from-cyan-400 via-teal-400 to-fuchsia-500 p-[1.5px] shadow-[0_0_30px_rgba(6,182,212,0.3)]"
          }`}
        >
          <div
            className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-black transition-all select-none ${
              isFullscreen ? "" : "rounded-[26.5px]"
            }`}
          >
            {/* Main Video Feed */}
            <div className="absolute inset-0 z-0 flex items-center justify-center overflow-hidden bg-black">
              {!hostOnline ? (
                <div className="flex h-full w-full flex-col items-center justify-center space-y-4 bg-gradient-to-b from-[#120722] via-[#080814] to-[#04040a] p-6 text-center">
                  <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-zinc-700/60 bg-zinc-900/90 shadow-xl">
                    <Moon className="h-10 w-10 text-zinc-400" />
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-base font-black text-white">
                      Video Workstation is Offline
                    </h4>

                    <p className="mx-auto max-w-xs text-xs text-zinc-400">
                      You are currently Offline. Turn Online to receive video calls from clients.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleGoOnline}
                    className="flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(16,185,129,0.5)] transition-all hover:scale-105 active:scale-95"
                  >
                    <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                    <span>Go Online Now</span>
                  </button>
                </div>
              ) : activeCallEvent?.status === "ringing" ? (
                /* Incoming Video Call */
                <div className="relative flex h-full w-full flex-col items-center justify-center space-y-4 bg-gradient-to-b from-[#180829] via-[#0d071b] to-[#06040e] p-6 text-center">
                  <div className="relative">
                    <div className="pointer-events-none absolute -inset-6 animate-ping rounded-full border-2 border-emerald-400/40" />
                    <div className="pointer-events-none absolute -inset-3 animate-pulse rounded-full border-2 border-teal-400/60" />

                    <img
                      src={DEFAULT_APP_AVATAR}
                      alt={callerName}
                      className="h-32 w-32 rounded-full object-cover shadow-[0_0_40px_rgba(16,185,129,0.7)] ring-4 ring-emerald-400"
                      onError={handleAvatarError}
                    />
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-xl font-black tracking-tight text-white">
                      {callerName}
                    </h4>

                    <p className="flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-300 animate-pulse">
                      <Video className="h-4 w-4 text-emerald-400" />
                      <span>Incoming Live Video Call</span>
                    </p>

                    {(() => {
                      const inrRate = Number(
                        activeCallEvent.hostEarningsPerMin ?? callPricing?.videoHostPerMinute
                      );
                      const coinRate = Number(
                        activeCallEvent.coinsPerMin ??
                          activeCallEvent.ratePerMin ??
                          callPricing?.videoCoinsPerMinute
                      );
                      const hasInr = Number.isFinite(inrRate) && inrRate > 0;
                      const hasCoins = Number.isFinite(coinRate) && coinRate > 0;
                      if (!hasInr && !hasCoins) return null;
                      return (
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-[11px] font-bold text-emerald-300">
                          {hasInr && <span>Earn ~₹{inrRate.toFixed(2)}/min</span>}
                          {hasInr && hasCoins && <span className="text-emerald-400/60">•</span>}
                          {hasCoins && <span className="text-amber-200">{coinRate}c/min</span>}
                        </div>
                      );
                    })()}

                    <div className="mt-2 flex flex-col items-center gap-1.5">
                      <div
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-mono font-extrabold ${countdownUrgencyClass}`}
                        aria-live="polite"
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>Auto-dismiss in {safeCountdown}s</span>
                      </div>
                      <div className="h-1.5 w-44 overflow-hidden rounded-full bg-white/10">
                        <div
                          className={`h-full rounded-full transition-all duration-1000 linear ${
                            safeCountdown <= 5
                              ? "bg-rose-500"
                              : safeCountdown <= 10
                              ? "bg-amber-400"
                              : "bg-gradient-to-r from-emerald-400 to-cyan-400"
                          }`}
                          style={{ width: `${countdownPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : activeCallEvent?.status === "connected" ? (
                /* Connected Remote Caller Video (always visible even when host pauses own camera) */
                <div className="relative h-full w-full">
                  <video
                    ref={attachRemoteCallerVideo || remoteCallerVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`h-full w-full object-cover transition-opacity duration-500 ${
                      (hasRemoteCallerVideo ?? hasRemoteCallerStream)
                        ? "opacity-100"
                        : "opacity-0"
                    }`}
                  />

                  {!(hasRemoteCallerVideo ?? hasRemoteCallerStream) && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center space-y-3 bg-gradient-to-b from-[#120722] via-[#080814] to-[#04040a]">
                      <div className="relative">
                        <div className="absolute -inset-4 animate-ping rounded-full border-2 border-fuchsia-500/40" />

                        <img
                          src={DEFAULT_APP_AVATAR}
                          alt={callerName}
                          className="h-28 w-28 rounded-full object-cover shadow-[0_0_30px_rgba(217,70,239,0.5)] ring-4 ring-fuchsia-500/60"
                          onError={handleAvatarError}
                        />
                      </div>

                      <p className="text-xs font-bold text-fuchsia-300 animate-pulse">
                        {hasRemoteCallerStream
                          ? "Caller audio connected • Waiting for camera..."
                          : "Connecting Live Video Call..."}
                      </p>
                    </div>
                  )}

                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/60" />
                </div>
              ) : isVideoOff ? (
                /* Standby Camera Privacy Mode */
                <div className="flex h-full w-full flex-col items-center justify-center space-y-3 bg-gradient-to-b from-[#120722] via-[#080814] to-[#04040a] p-6 text-center">
                  <div className="relative">
                    <img
                      src={avatarSrc}
                      alt={hostName}
                      className="h-28 w-28 rounded-full object-cover shadow-[0_0_30px_rgba(244,63,94,0.35)] ring-4 ring-rose-500/60"
                      onError={handleAvatarError}
                    />

                    <span className="absolute bottom-1 right-1 rounded-full bg-rose-600 p-1.5 text-white shadow-lg">
                      <VideoOff className="h-4 w-4" />
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <h4 className="text-sm font-black text-white">
                      {hostName}
                    </h4>

                    <p className="text-[11px] font-medium text-rose-300/80">
                      Camera Turned Off (Privacy Mode Active)
                    </p>
                  </div>
                </div>
              ) : (
                /* Local Camera Preview */
                <div className="relative h-full w-full">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`h-full w-full object-cover transition-transform duration-300 ${
                      isFrontCamera
                        ? "scale-x-[-1]"
                        : "scale-x-1"
                    } ${cameraActive ? "opacity-100" : "opacity-0"}`}
                  />

                  {cameraActive && typeof stopCamera === "function" && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        stopCamera();
                      }}
                      className="absolute bottom-20 right-3.5 z-30 flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3 py-1.5 text-[11px] font-bold text-gray-200 shadow-lg backdrop-blur-md transition-all hover:border-rose-400/50 hover:text-rose-300 cursor-pointer"
                      title="Turn off standby camera preview"
                    >
                      <VideoOff className="h-3.5 w-3.5 text-rose-400" />
                      <span>Turn Off Camera</span>
                    </button>
                  )}

                  {!cameraActive && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center space-y-4 bg-gradient-to-b from-[#0c0818] via-[#070510] to-[#04040a] p-6 text-center">
                      <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-pink-500/40 bg-gradient-to-tr from-pink-500/20 via-purple-500/20 to-cyan-500/20 shadow-[0_0_30px_rgba(236,72,153,0.3)]">
                        <Camera className="h-10 w-10 animate-pulse text-pink-400" />
                      </div>

                      <div className="space-y-1">
                        <h4 className="text-sm font-black text-white">
                          {cameraInUseConflict
                            ? "Camera In Use by Another Tab"
                            : "Live Camera Standby"}
                        </h4>

                        <p className="max-w-[240px] text-[11px] text-gray-400">
                          {cameraInUseConflict
                            ? "Camera is currently open in another browser tab or app. Close it there, then retry."
                            : "Camera is ready to accept incoming video calls from Discover."}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => startCamera?.(isFrontCamera)}
                        className="cursor-pointer rounded-full bg-gradient-to-r from-pink-500 to-purple-600 px-4 py-1.5 text-xs font-bold text-white shadow-lg shadow-pink-900/40 transition-all hover:scale-105 active:scale-95"
                      >
                        {cameraInUseConflict
                          ? "Retry Camera"
                          : "Enable Camera"}
                      </button>
                    </div>
                  )}

                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/60" />
                </div>
              )}
            </div>

            {/* Video Top Bar */}
            <div className="relative z-20 flex items-center justify-between p-3 sm:p-4">
              {renderCallStatus("video")}

              <div className="flex items-center gap-2">
                {activeCallEvent?.status === "connected" && isReconnecting && (
                  <span className="animate-pulse rounded-full border border-amber-500/40 bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold text-amber-300 backdrop-blur-md">
                    Reconnecting...
                  </span>
                )}
                {renderWalletBalancePill()}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/60 text-white shadow-lg backdrop-blur-md transition-all hover:border-white/40 active:scale-95 sm:h-10 sm:w-10"
                  title="Fullscreen Workstation"
                  aria-label={
                    isFullscreen
                      ? "Exit Fullscreen"
                      : "Enter Fullscreen"
                  }
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4 text-white" />
                  ) : (
                    <Maximize2 className="h-4 w-4 text-white" />
                  )}
                </button>

                {renderHostMenuButton()}
              </div>
            </div>

            {/* Picture-in-Picture (contained inside video card frame) */}
            {activeCallEvent?.status === "connected" && (
              <div
                onMouseDown={handlePipMouseDown}
                onTouchStart={handlePipTouchStart}
                style={pipPosition ? { left: `${pipPosition.x}px`, top: `${pipPosition.y}px` } : undefined}
                className={`${pipPosition ? "absolute" : "absolute right-3.5 top-14"} z-25 h-32 w-24 cursor-grab touch-none overflow-hidden rounded-2xl border-2 border-fuchsia-500/60 bg-black/90 shadow-2xl active:cursor-grabbing`}
                title="Drag self preview"
              >
                {isVideoOff ? (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#160b24] to-[#080812] p-2 text-center">
                    <div className="relative mb-1">
                      <img
                        src={avatarSrc}
                        alt={hostName}
                        className="h-12 w-12 rounded-full object-cover ring-2 ring-rose-500/70"
                        onError={handleAvatarError}
                      />

                      <span className="absolute -bottom-1 -right-1 rounded-full bg-rose-600 p-0.5 text-white shadow-sm">
                        <VideoOff className="h-2.5 w-2.5" />
                      </span>
                    </div>

                    <span className="text-[9px] font-bold text-rose-300">
                      Video Off
                    </span>

                    <div className="max-w-[80px] truncate text-[8px] text-gray-400">
                      {activeHost?.name?.split(" ")[0]}
                    </div>
                  </div>
                ) : (
                  <div className="relative h-full w-full">
                    <video
                      ref={attachPipLocalVideo}
                      autoPlay
                      playsInline
                      muted
                      className={`h-full w-full object-cover ${
                        isFrontCamera
                          ? "scale-x-[-1]"
                          : "scale-x-1"
                      }`}
                    />

                    <div className="absolute inset-x-1 bottom-1 rounded bg-black/60 py-0.5 text-center text-[9px] font-bold text-fuchsia-300 backdrop-blur-xs">
                      You ({activeHost?.name?.split(" ")[0] || "Host"})
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Bottom Controls */}
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

export default ActiveCallPanel;
