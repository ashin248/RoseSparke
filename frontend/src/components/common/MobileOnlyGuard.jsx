import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Smartphone, Laptop, Check } from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";

/**
 * Pure device detection helper function.
 * Evaluates mobile OS, iPadOS, and touch/viewport criteria.
 * Safely handles SSR/non-browser environments.
 *
 * @returns {boolean}
 */
function detectIsMobileDevice() {
  if (typeof window === "undefined") return false;

  const userAgent =
    navigator.userAgent || navigator.vendor || window.opera || "";

  // Mobile OS check (smartphones and tablets)
  const isMobileUA =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      userAgent
    );

  // iPadOS Safari desktop mode detection (reports MacIntel with multi-touch)
  const isIPadOS =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;

  // Primary touch input (touch screens)
  const hasTouch =
    (navigator.maxTouchPoints || 0) > 0 || "ontouchstart" in window;

  // Coarse pointer query (indicates touch finger as primary pointer, not desktop mouse)
  const hasCoarsePointer =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;

  // Responsive viewport check for mobile/handheld devices
  const isMobileViewport = window.innerWidth <= 840;

  // Allowed as mobile:
  // 1. Mobile OS User Agent (Phones & Tablets)
  // 2. iPadOS
  // 3. Or touch device with mobile viewport and coarse pointer
  return Boolean(
    isMobileUA ||
    isIPadOS ||
    (hasTouch && isMobileViewport && hasCoarsePointer)
  );
}

/**
 * RoseSparke Mobile-Only Security Guard & Access Restriction Screen
 *
 * Restricts caller and host workflows to supported mobile devices.
 * Displays a premium, branded restriction screen on desktop, laptop,
 * and unsupported screens matching the canonical RoseSparke mobile-only design.
 */
export default function MobileOnlyGuard({ children }) {
  const location = useLocation();
  const store = useRoseSparkeStore();
  const mobileOnlyMode = Boolean(store?.mobileOnlyMode);
  const [isMobile, setIsMobile] = useState(() => detectIsMobileDevice());

  const normalizedPath =
    String(location.pathname || "/")
      .toLowerCase()
      .replace(/\/+$/, "") || "/";
  const isAuthenticatedClient = Boolean(
    store?.authUser?.id && store.authUser.isBanned !== true
  );
  const isExemptRoute =
    normalizedPath.startsWith("/admin") ||
    (normalizedPath === "/" && !isAuthenticatedClient) ||
    normalizedPath === "/welcome" ||
    normalizedPath === "/about" ||
    normalizedPath === "/contact" ||
    normalizedPath === "/refund-policy" ||
    normalizedPath === "/faq" ||
    normalizedPath === "/help" ||
    normalizedPath === "/terms" ||
    normalizedPath === "/privacy" ||
    normalizedPath === "/grievance" ||
    normalizedPath === "/report-abuse";

  useEffect(() => {
    if (!mobileOnlyMode) return;

    const checkDevice = () => {
      setIsMobile(detectIsMobileDevice());
    };

    window.addEventListener("resize", checkDevice);
    window.addEventListener("orientationchange", checkDevice);

    return () => {
      window.removeEventListener("resize", checkDevice);
      window.removeEventListener("orientationchange", checkDevice);
    };
  }, [mobileOnlyMode]);

  // Allow access across desktop/mobile unless backend enforces mobile-only mode
  if (!mobileOnlyMode) {
    return children;
  }

  // Admin routes, statutory legal/grievance pages, and authorized mobile devices render normally
  if (isExemptRoute || isMobile) {
    return children;
  }

  // ============================================================================
  // MOBILE-ONLY ACCESS RESTRICTION SCREEN (PRESERVED FOR PRODUCTION LAUNCH)
  // ============================================================================
  return (
    <div className="h-screen w-full bg-[#05020c] text-white flex flex-col justify-between items-center relative overflow-hidden font-sans selection:bg-rose-500 selection:text-white">
      {/* Background ambient neon lighting matching reference image */}
      <div className="fixed -top-28 -left-28 w-[500px] h-[500px] rounded-full bg-purple-700/25 blur-[140px] pointer-events-none" />
      <div className="fixed top-1/4 -right-28 w-[500px] h-[500px] rounded-full bg-fuchsia-600/20 blur-[150px] pointer-events-none" />
      <div className="fixed -bottom-28 -right-28 w-[550px] h-[550px] rounded-full bg-rose-600/20 blur-[160px] pointer-events-none" />

      {/* Header - Brand Identity Only (No admin links, no buttons) */}
      <header className="w-full max-w-6xl flex items-center justify-between px-6 py-4 sm:px-8 sm:py-5 md:px-10 z-20 shrink-0">
        <div className="flex items-center gap-3">
          <img
            src="/rosesparke.logoMain.png"
            alt="RoseSparke"
            className="h-8 w-8 sm:h-9 sm:w-9 object-contain drop-shadow-[0_0_15px_rgba(244,63,94,0.7)]"
          />
          <span className="text-xl sm:text-2xl font-black tracking-tight">
            <span className="text-white">Rose</span>
            <span className="text-[#ff2a6d]">Sparke</span>
          </span>
        </div>
      </header>

      {/* Main Restriction Centerpiece */}
      <main className="w-full max-w-2xl px-6 flex flex-col items-center text-center my-auto z-10 space-y-4 sm:space-y-5">
        {/* Phone & No-Laptop Visual Illustration */}
        <div className="relative flex items-center justify-center my-1 select-none">
          {/* Ambient backlight behind phone */}
          <div className="absolute w-52 h-64 sm:w-60 sm:h-72 rounded-full bg-gradient-to-tr from-purple-600/35 via-fuchsia-600/30 to-pink-600/35 blur-2xl pointer-events-none" />

          {/* Sparkle / radiance accent lines to the left of phone */}
          <div className="absolute -left-5 sm:-left-3 top-12 sm:top-14 flex flex-col gap-2.5 pointer-events-none z-10">
            <div className="w-4 h-1.5 rounded-full bg-fuchsia-400 -rotate-45 shadow-[0_0_10px_rgba(232,121,249,0.9)] opacity-90" />
            <div className="w-5 h-1.5 rounded-full bg-fuchsia-400 -rotate-12 shadow-[0_0_12px_rgba(232,121,249,0.9)] ml-1 opacity-90" />
            <div className="w-3.5 h-1.5 rounded-full bg-fuchsia-400 rotate-25 shadow-[0_0_8px_rgba(232,121,249,0.9)] opacity-80" />
          </div>

          {/* Smartphone Mockup (Angled & Styled) */}
          <div className="relative w-40 sm:w-46 md:w-48 h-[270px] sm:h-[305px] md:h-[320px] rounded-[36px] sm:rounded-[40px] p-2 bg-gradient-to-b from-[#3a2858] via-[#23143c] to-[#120822] shadow-[0_20px_45px_rgba(0,0,0,0.9),0_0_30px_rgba(168,85,247,0.25)] border-[2px] border-purple-400/30 -rotate-12 transition-transform duration-500 hover:rotate-[-8deg]">
            {/* Left Edge Volume Buttons */}
            <div className="absolute -left-[5px] top-16 w-[3px] h-6 bg-[#4a3470] rounded-l-sm" />
            <div className="absolute -left-[5px] top-25 w-[3px] h-8 bg-[#4a3470] rounded-l-sm" />
            <div className="absolute -left-[5px] top-36 w-[3px] h-8 bg-[#4a3470] rounded-l-sm" />

            {/* Right Edge Power Button */}
            <div className="absolute -right-[5px] top-20 w-[3px] h-10 bg-[#4a3470] rounded-r-sm" />

            {/* Glossy Inner Screen */}
            <div className="relative w-full h-full rounded-[30px] sm:rounded-[34px] bg-gradient-to-b from-[#1c0a32] via-[#0d0319] to-[#140624] overflow-hidden flex flex-col items-center justify-between p-2.5 border border-white/10">
              {/* Screen Glass Glare Sheen */}
              <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.05] to-transparent pointer-events-none" />

              {/* Dynamic Island Pill */}
              <div className="relative z-10 w-14 sm:w-16 h-3.5 bg-black rounded-full flex items-center justify-end px-1 border border-white/5 shadow-inner">
                <div className="w-1.5 h-1.5 rounded-full bg-[#12122b] border border-blue-900/60" />
              </div>

              {/* Glowing Rose Emblem in Center of Screen */}
              <div className="relative my-auto flex items-center justify-center">
                <div className="absolute w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-r from-pink-500/35 via-purple-500/40 to-rose-500/35 blur-xl animate-pulse" />
                <img
                  src="/rosesparke.logoMain.png"
                  alt="RoseSparke Emblem"
                  className="relative z-10 w-16 h-16 sm:w-20 sm:h-20 object-contain drop-shadow-[0_0_20px_rgba(244,63,94,0.95)] drop-shadow-[0_0_35px_rgba(192,38,211,0.75)]"
                />
              </div>

              {/* Bottom Home Indicator Bar */}
              <div className="w-16 sm:w-20 h-1 bg-white/20 rounded-full mb-0.5" />
            </div>
          </div>

          {/* Prohibited Laptop Symbol (Red Circular Ring Overlaid) */}
          <div className="absolute -right-4 sm:-right-5 top-8 sm:top-10 z-20 flex items-center justify-center">
            <div className="relative w-22 h-22 sm:w-26 sm:h-26 md:w-28 md:h-28 rounded-full bg-[#14020a]/95 border-[4.5px] sm:border-[5.5px] border-[#ff2a55] shadow-[0_0_35px_rgba(255,42,85,0.85),inset_0_0_15px_rgba(255,42,85,0.4)] flex items-center justify-center overflow-hidden backdrop-blur-md">
              {/* Laptop Icon */}
              <Laptop className="w-11 h-11 sm:w-13 sm:h-13 md:w-14 md:h-14 text-white stroke-[2.2] drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]" />

              {/* Red Diagonal Prohibition Slash Across Whole Ring */}
              <div className="absolute w-[125%] h-[4.5px] sm:h-[5.5px] bg-[#ff2a55] shadow-[0_0_15px_rgba(255,42,85,1)] rotate-45 rounded-full" />
            </div>
          </div>
        </div>

        {/* Mobile Devices Only Pill Badge */}
        <div className="inline-flex items-center gap-2 px-4 py-1.5 sm:px-5 sm:py-2 rounded-full border border-pink-500/40 bg-gradient-to-r from-purple-950/40 via-pink-950/30 to-purple-950/40 backdrop-blur-md shadow-[0_0_20px_rgba(236,72,153,0.15)]">
          <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-300" />
          <span className="text-xs sm:text-sm font-semibold text-white tracking-wide">
            Mobile Devices Only
          </span>
        </div>

        {/* Main Heading */}
        <div className="space-y-2">
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-center">
            <span className="text-white">Access </span>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#ff2a6d] via-[#ff3b82] to-[#ff2a6d] drop-shadow-[0_0_30px_rgba(255,42,109,0.5)]">
              Restricted
            </span>
          </h1>

          {/* Supporting Text */}
          <p className="text-xs sm:text-sm md:text-base text-slate-300 font-medium text-center max-w-md mx-auto leading-relaxed">
            RoseSparke is designed to work exclusively{" "}
            <span className="block sm:inline">
              on <span className="text-[#e879f9] font-bold">mobile devices.</span>
            </span>
          </p>
        </div>

        {/* Highlighted Information Panel at the Bottom */}
        <div className="w-full max-w-md sm:max-w-lg mx-auto py-3 px-4 sm:py-3.5 sm:px-5 rounded-2xl sm:rounded-3xl border border-purple-500/50 bg-gradient-to-r from-[#170a33]/90 via-[#100528]/90 to-[#170a33]/90 backdrop-blur-xl shadow-[0_0_35px_rgba(168,85,247,0.2)] flex items-center gap-3.5 sm:gap-4 text-left">
          {/* Smartphone with checkmark badge */}
          <div className="relative shrink-0 flex items-center justify-center">
            <Smartphone className="w-8 h-8 sm:w-9 sm:h-9 text-white stroke-[2]" />
            <div className="absolute -bottom-1 -right-1 w-4.5 h-4.5 rounded-full bg-[#a855f7] border-2 border-[#100528] flex items-center justify-center text-white shadow-[0_0_10px_rgba(168,85,247,0.8)]">
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </div>
          </div>

          {/* Vertical Divider */}
          <div className="h-8 w-[1px] bg-white/15 shrink-0" />

          {/* Text Instructions */}
          <div>
            <p className="text-white font-bold text-xs sm:text-sm md:text-base leading-snug tracking-tight">
              Please use a smartphone or tablet
            </p>
            <p className="text-purple-200/70 text-[11px] sm:text-xs md:text-sm mt-0.5">
              to access RoseSparke.
            </p>
          </div>
        </div>
      </main>

      {/* Public & Legal Footer Links (Accessible on Desktop) */}
      <footer className="w-full px-6 py-4 shrink-0 z-20 border-t border-white/5 bg-[#05020c]/70 backdrop-blur-md">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] sm:text-xs text-slate-400">
          <Link
            to={isAuthenticatedClient ? "/welcome" : "/"}
            className="hover:text-white transition-colors"
          >
            Home
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/about" className="hover:text-white transition-colors">
            About Us
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/faq" className="hover:text-white transition-colors">
            FAQ
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/terms" className="hover:text-white transition-colors">
            Terms
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/privacy" className="hover:text-white transition-colors">
            Privacy
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/refund-policy" className="hover:text-white transition-colors">
            Refund Policy
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/contact" className="hover:text-white transition-colors">
            Contact Us
          </Link>
          <span className="text-white/20">•</span>
          <Link to="/grievance" className="text-rose-300 hover:text-rose-200 transition-colors">
            Grievance Portal
          </Link>
        </div>
      </footer>
    </div>
  );
}
