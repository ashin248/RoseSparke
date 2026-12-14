
import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  Check,
  Globe,
  Smartphone,
  Download,
  LogOut,
  Edit3,
  ShieldCheck,
  FileText,
  ShieldAlert,
  User,
  Wallet,
} from "lucide-react";

import { GoldCoin } from "./CoinIcon";
import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import EditNicknameModal from "./EditNicknameModal";
import { DEFAULT_APP_AVATAR } from "../utils/imageUpload";

export default function Header({
  activeTab,
  setActiveTab,
  coinBalance,
  currentUser,
  currentLanguage,
  setCurrentLanguage,
  availableLanguages = [],
  onOpenStore,
  onDownloadApp,
  onNicknameUpdated,
}) {
  const navigate = useNavigate();
  const { logoutUser } = useRoseSparkeStore();

  const [langDropdownOpen, setLangDropdownOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [showEditNicknameModal, setShowEditNicknameModal] = useState(false);

  const langRef = useRef(null);
  const profileRef = useRef(null);

  const formattedBalance = Number(coinBalance || 0).toLocaleString();

  const userName = currentUser?.name || currentUser?.nickname || "User";
  const userCode = currentUser?.userCode || "";
  const userEmail = currentUser?.email || "";
  const languageLabel =
    currentLanguage?.label || currentLanguage?.name || "All Languages";
  const languageCode =
    !currentLanguage || currentLanguage.code === "ALL"
      ? "ALL"
      : (currentLanguage.code || "EN").slice(0, 2).toUpperCase();
  const isVerifiedAccount = Boolean(
    currentUser?.isVerified || currentUser?.emailVerified
  );

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        langRef.current &&
        !langRef.current.contains(event.target)
      ) {
        setLangDropdownOpen(false);
      }

      if (
        profileRef.current &&
        !profileRef.current.contains(event.target)
      ) {
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleLogout = async () => {
    triggerHaptic(15);
    setProfileMenuOpen(false);

    try {
      await logoutUser();
      navigate("/auth", { replace: true });
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  const handleSelectLang = (language) => {
    triggerHaptic(10);
    setCurrentLanguage?.(language);
    setLangDropdownOpen(false);
  };

  const handleOpenDownload = () => {
    triggerHaptic(10);
    onDownloadApp?.();
  };

  const handleOpenStore = () => {
    triggerHaptic(10);
    onOpenStore?.();
  };

  const handleBackToDiscover = () => {
    triggerHaptic(10);
    setActiveTab?.("discover");
  };

  const handleOpenNicknameModal = () => {
    triggerHaptic(10);
    setProfileMenuOpen(false);
    setShowEditNicknameModal(true);
  };

  const toggleProfileMenu = () => {
    triggerHaptic(10);
    setProfileMenuOpen((previous) => !previous);
    setLangDropdownOpen(false);
  };

  const toggleLanguageMenu = () => {
    triggerHaptic(10);
    setLangDropdownOpen((previous) => !previous);
    setProfileMenuOpen(false);
  };

  const renderBrand = (imageClassName, titleClassName, title) => (
    <div className="flex items-center gap-2">
      <img
        src="/rosesparke.logoMain.png"
        alt="RoseSparke Emblem"
        className={imageClassName}
      />
      <h1 className={titleClassName}>{title}</h1>
    </div>
  );

  const renderProfileMenu = () => (
    <div className="relative" ref={profileRef}>
      <button
        type="button"
        onClick={toggleProfileMenu}
        title="My Profile & Account"
        aria-label="My Profile & Account"
        aria-expanded={profileMenuOpen}
        className="relative shrink-0 cursor-pointer rounded-full p-0.5 ring-2 ring-cyan-500/40 transition-transform hover:ring-pink-500/60 active:scale-95"
      >
        <img
          src={DEFAULT_APP_AVATAR}
          alt={userName}
          className="h-7 w-7 rounded-full object-cover shadow-md sm:h-8 sm:w-8"
        />

        <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full border-2 border-[#070712] bg-cyan-400 shadow-[0_0_6px_#00c2ff] sm:h-2.5 sm:w-2.5" />
      </button>

      {profileMenuOpen && (
        <div className="absolute right-0 z-50 mt-2 w-56 rounded-2xl border border-white/15 bg-[#0F0F22]/98 py-2 shadow-2xl backdrop-blur-2xl">
          <div className="border-b border-white/10 px-3 pb-2">
            {isVerifiedAccount ? (
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                <ShieldCheck className="h-3 w-3 shrink-0 text-cyan-400" />
                Verified Account
              </span>
            ) : (
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Member Account
              </span>
            )}

            <span className="mt-0.5 block truncate text-sm font-bold text-white">
              {userName}
            </span>

            {userCode && (
              <span className="block truncate text-[10px] font-mono font-semibold text-teal-400">
                ID: {userCode}
              </span>
            )}

            {userEmail && (
              <span className="block truncate text-[11px] text-gray-400">
                {userEmail}
              </span>
            )}

            <button
              type="button"
              onClick={handleOpenNicknameModal}
              className="mt-2 flex w-full cursor-pointer items-center justify-between rounded-xl border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-300 transition-all hover:bg-cyan-500/20"
            >
              <span className="flex items-center gap-1.5">
                <Edit3 className="h-3 w-3" />
                Edit Nickname
              </span>

              <span className="text-[10px] text-gray-400">Change</span>
            </button>
          </div>

          <div className="mt-1 space-y-0.5 border-t border-white/5 pt-1">
            <Link
              to="/profile"
              onClick={() => setProfileMenuOpen(false)}
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/5"
            >
              <User className="h-4 w-4 shrink-0 text-cyan-400" />
              <span>My Profile &amp; Settings</span>
            </Link>

            <Link
              to="/wallet"
              onClick={() => setProfileMenuOpen(false)}
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/10 hover:text-amber-200"
            >
              <Wallet className="h-4 w-4 shrink-0 text-amber-400" />
              <span>Wallet &amp; History</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen(false);
                handleOpenDownload();
              }}
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/10 hover:text-white"
            >
              <Smartphone className="h-4 w-4 shrink-0 text-rose-400" />
              <span>Install RoseSparke App</span>
            </button>

            <Link
              to="/terms"
              onClick={() => setProfileMenuOpen(false)}
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-gray-300 transition-colors hover:bg-white/5 hover:text-white"
            >
              <FileText className="h-4 w-4 shrink-0 text-purple-400" />
              <span>Terms &amp; Guidelines</span>
            </Link>

            <Link
              to="/grievance"
              onClick={() => setProfileMenuOpen(false)}
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-gray-300 transition-colors hover:bg-white/5 hover:text-white"
            >
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              <span>Safety &amp; Grievance</span>
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4 shrink-0 text-rose-400" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <header className="z-30 w-full shrink-0 border-b border-white/10 bg-[#070712]/98 px-2.5 pb-2 pt-safe backdrop-blur-xl transition-all duration-300 sm:px-3.5">
        {activeTab === "discover" && (
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            {/* App Download */}
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={handleOpenDownload}
                title="Download RoseSparke App"
                className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-rose-500/30 bg-gradient-to-r from-rose-500/20 via-pink-500/20 to-amber-500/20 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm transition-all hover:from-rose-500/30 hover:to-amber-500/30 active:scale-95 sm:px-3"
              >
                <Download className="h-3.5 w-3.5 shrink-0 animate-download-bob text-cyan-400" />
                <span>App</span>
              </button>
            </div>

            {/* Profile, Language and Coins */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Profile Menu */}
              {renderProfileMenu()}

              {/* Language Filter Selector */}
              <div className="relative" ref={langRef}>
                <button
                  type="button"
                  onClick={toggleLanguageMenu}
                  title={`Language Filter: ${languageLabel}`}
                  aria-expanded={langDropdownOpen}
                  className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-white/10 bg-[#121226]/90 px-2 py-1 text-xs font-semibold text-gray-200 shadow-sm transition-all hover:bg-[#1a1a33] sm:gap-1.5 sm:px-2.5 sm:py-1.5"
                >
                  <Globe className="h-3.5 w-3.5 shrink-0 text-cyan-400" />

                  <span className="text-[10px] font-bold uppercase text-gray-200 sm:hidden">
                    {languageCode}
                  </span>

                  <span className="hidden max-w-[92px] truncate text-xs text-gray-200 sm:inline">
                    {languageLabel}
                  </span>

                  <ChevronDown
                    className={`h-3 w-3 shrink-0 text-gray-400 transition-transform duration-200 ${
                      langDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {langDropdownOpen && (
                  <div className="absolute right-0 z-50 mt-2 max-h-72 w-56 overflow-y-auto rounded-2xl border border-white/15 bg-[#0F0F22]/98 py-1.5 shadow-2xl backdrop-blur-2xl">
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/5 bg-[#0F0F22] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      <span>Filter by Language</span>
                      <span className="font-mono text-cyan-400">
                        ({availableLanguages.length})
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectLang(null)}
                      className={`flex w-full cursor-pointer items-center justify-between px-3.5 py-2 text-left text-xs transition-colors ${
                        !currentLanguage || currentLanguage.code === "ALL"
                          ? "bg-cyan-500/20 font-bold text-white"
                          : "text-gray-300 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <span>All Languages</span>
                      {(!currentLanguage || currentLanguage.code === "ALL") && (
                        <Check className="ml-1 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                      )}
                    </button>

                    {availableLanguages.length === 0 ? (
                      <div className="px-3.5 py-3 text-center text-[11px] text-gray-500">
                        No online host languages yet
                      </div>
                    ) : (
                      availableLanguages.map((language) => {
                        const isSelected =
                          currentLanguage?.name?.toLowerCase() ===
                          language.name?.toLowerCase();

                        return (
                          <button
                            key={language.name}
                            type="button"
                            onClick={() => handleSelectLang(language)}
                            className={`flex w-full cursor-pointer items-center justify-between px-3.5 py-2 text-left text-xs transition-colors ${
                              isSelected
                                ? "bg-cyan-500/20 font-bold text-white"
                                : "text-gray-300 hover:bg-white/5 hover:text-white"
                            }`}
                          >
                            <span className="truncate">
                              {language.label || language.name}
                            </span>

                            {isSelected && (
                              <Check className="ml-1 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Coin Balance */}
              <button
                type="button"
                onClick={handleOpenStore}
                title="Open Coin Store"
                className="group flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-400/40 bg-black/60 px-2 py-1 shadow-md transition-all hover:border-amber-400/70 hover:bg-black/80 sm:gap-1.5 sm:px-2.5 sm:py-1.5"
              >
                <GoldCoin className="h-4 w-4 shrink-0 transform transition-transform group-hover:scale-110 sm:h-4.5 sm:w-4.5" />

                <span className="text-xs font-bold tracking-wide text-white sm:text-sm">
                  {formattedBalance}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* History Header (keeps Profile & Account menu accessible!) */}
        {activeTab === "history" && (
          <div className="flex items-center justify-between py-1">
            <button
              type="button"
              onClick={handleBackToDiscover}
              title="Back to Discover"
              aria-label="Back to Discover"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-gray-300 transition-all hover:bg-white/10 hover:text-white active:scale-95"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            {renderBrand(
              "h-6 w-6 object-contain drop-shadow-[0_1px_4px_rgba(244,63,94,0.3)]",
              "text-lg font-bold tracking-tight text-white",
              "Call History"
            )}

            <div className="flex items-center gap-1.5">{renderProfileMenu()}</div>
          </div>
        )}

        {/* Coin Store Header (keeps Profile & Account menu accessible alongside Coin Balance!) */}
        {activeTab === "store" && (
          <div className="flex items-center justify-between px-0.5 py-1">
            <button
              type="button"
              onClick={handleBackToDiscover}
              title="Back to Discover"
              aria-label="Back to Discover"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/5 bg-white/[0.08] text-white transition-all hover:bg-white/[0.15] active:scale-95"
            >
              <ArrowLeft className="h-4 w-4 text-white" />
            </button>

            {renderBrand(
              "h-5 w-5 object-contain drop-shadow-[0_1px_4px_rgba(244,63,94,0.4)]",
              "text-[17px] font-bold tracking-tight text-white",
              "Coin Store"
            )}

            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-[#181412] px-2.5 py-1 shadow-sm">
                <GoldCoin className="h-4 w-4" />

                <span className="text-xs font-extrabold tracking-wide text-white sm:text-sm">
                  {formattedBalance}
                </span>
              </div>
              {renderProfileMenu()}
            </div>
          </div>
        )}
      </header>

      {showEditNicknameModal && (
        <EditNicknameModal
          onClose={() => setShowEditNicknameModal(false)}
          onSuccess={onNicknameUpdated}
        />
      )}
    </>
  );
}
