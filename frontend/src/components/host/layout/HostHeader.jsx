
/**
 * RoseSparke Host Header Component
 *
 * Displays:
 * - Host profile and avatar
 * - Online / offline status
 * - Host name and languages
 * - Home navigation
 * - Logout action
 */

import React from "react";
import { LogOut, Home, Zap } from "lucide-react";

import { DEFAULT_APP_AVATAR } from "../../../utils/imageUpload";
import { triggerHaptic } from "../../../utils/haptics";

export function HostHeader({
  activeHost,
  activeHostAvatar,
  onOpenPhotoModal,
  onOpenWalletSheet,
  onSwitchSection,
  onLogout,
  showHomeButton = true,
}) {
  const hostName = activeHost?.name || "Host";
  const balanceNum = Number(activeHost?.walletBalance ?? activeHost?.earningsPending ?? 0);
  const formattedShortBalance = Math.floor(
    Number.isFinite(balanceNum) && balanceNum > 0 ? balanceNum : 0
  ).toLocaleString("en-IN");

  const isOnline = Boolean(
    activeHost?.online ?? activeHost?.isOnline ?? false
  );

  const cleanLanguages = Array.isArray(activeHost?.languages)
    ? activeHost.languages
        .filter((language) => typeof language === "string" && language.trim())
        .map((language) => language.trim())
    : [];
  const extraLanguagesCount = Math.max(0, cleanLanguages.length - 2);
  const languages =
    cleanLanguages.length > 0
      ? `${cleanLanguages.slice(0, 2).join(", ")}${
          extraLanguagesCount > 0 ? ` +${extraLanguagesCount}` : ""
        }`
      : "";

  const handleOpenPhoto = () => {
    if (typeof onOpenPhotoModal !== "function") {
      return;
    }

    triggerHaptic(10);
    onOpenPhotoModal();
  };

  const handleHome = () => {
    if (typeof onSwitchSection !== "function") {
      return;
    }

    triggerHaptic(10);
    onSwitchSection("calls");
  };

  const handleLogout = () => {
    if (typeof onLogout !== "function") {
      return;
    }

    triggerHaptic(10);
    onLogout();
  };

  return (
    <header className="shrink-0 bg-[#070712]/95 backdrop-blur-xl border-b border-white/10 px-3.5 py-2.5 w-full z-40">
      <div className="w-full flex items-center justify-between gap-2">
        {/* Host Profile */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleOpenPhoto}
            disabled={typeof onOpenPhotoModal !== "function"}
            className="relative shrink-0 cursor-pointer group disabled:cursor-default"
            title="Change Profile Photo"
            aria-label="Change profile photo"
          >
            <img
              src={activeHostAvatar || DEFAULT_APP_AVATAR}
              alt={`${hostName} profile`}
              className="w-9 h-9 rounded-full object-cover ring-2 ring-fuchsia-500/60 shadow-md group-hover:opacity-85 transition-opacity"
              onError={(event) => {
                event.currentTarget.onerror = null;
                event.currentTarget.src = DEFAULT_APP_AVATAR;
              }}
            />

            <span
              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[#070712] ${
                isOnline
                  ? "bg-emerald-400 shadow-[0_0_8px_#10b981] animate-pulse"
                  : "bg-zinc-500"
              }`}
              aria-label={isOnline ? "Online" : "Offline"}
            />
          </button>

          <div className="min-w-0">
            <span className="font-extrabold text-sm text-white truncate block max-w-[120px]">
              {hostName}
            </span>

            <p className="text-[10px] text-gray-400 truncate">
              {languages}
            </p>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {typeof onOpenWalletSheet === "function" && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(12);
                onOpenWalletSheet();
              }}
              aria-label="Open instant payout wallet"
              title="Instant Payout Wallet"
              className="py-1 px-2.5 rounded-full text-xs font-black border border-emerald-400/45 bg-emerald-950/75 hover:bg-emerald-900/80 text-emerald-200 flex items-center gap-1 shadow-[0_0_12px_rgba(16,185,129,0.28)] active:scale-95 transition-all cursor-pointer"
            >
              <span>₹{formattedShortBalance}</span>
              <Zap className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" aria-hidden="true" />
            </button>
          )}

          {showHomeButton &&
            typeof onSwitchSection === "function" && (
              <button
                type="button"
                onClick={handleHome}
                className="py-1 px-3 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95 bg-gradient-to-r from-purple-950/90 via-violet-950/90 to-purple-950/90 hover:from-purple-900/90 hover:to-violet-900/90 text-purple-200 border-purple-500/50 shadow-[0_0_12px_rgba(168,85,247,0.35)]"
                title="Back to Call Workstation (Home)"
              >
                <Home
                  className="w-3.5 h-3.5 text-purple-300"
                  aria-hidden="true"
                />
                <span>Home</span>
              </button>
            )}

          {/* Logout */}
          {typeof onLogout === "function" && (
            <button
              type="button"
              onClick={handleLogout}
              className="py-1 px-3 rounded-full bg-[#2d1245] hover:bg-[#3c175d] text-purple-200 border border-purple-500/40 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
              title="Logout from Host Workstation"
            >
              <LogOut
                className="w-3.5 h-3.5 text-purple-300"
                aria-hidden="true"
              />
              <span>Logout</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

export default HostHeader;
