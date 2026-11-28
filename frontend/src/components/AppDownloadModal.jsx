import React, { useState } from "react";
import { CheckCircle2, ChevronRight, Download, X } from "lucide-react";
import { triggerHaptic } from "../utils/haptics";

/**
 * Mobile Add to Home Screen (PWA standalone app) modal.
 * Uses the browser's native install prompt when available and otherwise
 * displays platform-specific installation instructions.
 */
export default function AppDownloadModal({
  isOpen,
  onClose,
  installPrompt,
  showToast,
}) {
  const [helperHint, setHelperHint] = useState("");
  const [isInstalling, setIsInstalling] = useState(false);

  if (!isOpen) return null;

  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.navigator?.standalone === true);

  const handlePWAInstall = async () => {
    triggerHaptic(15);
    setHelperHint("");

    if (isStandalone) {
      showToast?.("RoseSparke is already installed on this device!", "info");
      onClose?.();
      return;
    }

    const activePrompt =
      installPrompt ||
      (typeof window !== "undefined"
        ? window.__deferredInstallPrompt
        : null);

    if (activePrompt) {
      try {
        setIsInstalling(true);
        await activePrompt.prompt();

        const choice = await activePrompt.userChoice;

        if (choice?.outcome === "accepted") {
          if (typeof window !== "undefined") {
            window.__deferredInstallPrompt = null;
          }

          showToast?.("RoseSparke has been added to your device!", "info");
          onClose?.();
        }
      } catch (error) {
        console.warn("PWA installation failed:", error);
        showToast?.("Unable to start installation. Please try again.", "error");
      } finally {
        setIsInstalling(false);
      }

      return;
    }

    const userAgent =
      typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
    const isIOS = /iPhone|iPad|iPod/i.test(userAgent);

    const hint = isIOS
      ? 'Tap the Share button in Safari, then choose “Add to Home Screen”.'
      : 'Open your browser menu (⋮), then choose “Install app” or “Add to Home screen”.';

    setHelperHint(hint);
    showToast?.(hint, "info");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md animate-in fade-in duration-200 select-none"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      role="presentation"
    >
      <div
        className="relative w-full max-w-[385px] space-y-6 overflow-hidden rounded-[32px] border border-white/10 bg-[#0f1016] p-7 text-white shadow-[0_25px_60px_rgba(0,0,0,0.9),0_0_50px_rgba(147,51,234,0.12)] animate-in zoom-in-95 duration-200 sm:p-8"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-download-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[22px] border border-rose-500/20 bg-gradient-to-br from-[#201538] to-[#120f22] p-2.5 shadow-lg shadow-black/50">
              <img
                src="/app_logo.png"
                alt="RoseSparke app logo"
                className="h-full w-full object-contain drop-shadow-[0_4px_14px_rgba(244,63,94,0.45)]"
              />
            </div>

            <h2
              id="app-download-title"
              className="text-2xl font-bold leading-[1.15] tracking-tight text-white sm:text-[26px]"
            >
              Add App to
              <br />
              Home Screen
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="-mr-0.5 -mt-0.5 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/5 bg-white/[0.06] text-zinc-400 transition-colors hover:bg-white/[0.12] hover:text-white active:scale-95"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={handlePWAInstall}
          disabled={isInstalling}
          className="flex w-full cursor-pointer items-center justify-between rounded-2xl bg-gradient-to-r from-[#2563eb] via-[#8b5cf6] to-[#ec4899] px-5 py-3.5 text-sm font-semibold text-white shadow-[0_8px_25px_rgba(37,99,235,0.35)] transition-all hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 sm:text-base"
        >
          <span className="flex items-center gap-2.5">
            {isStandalone ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" />
            ) : (
              <Download className="h-5 w-5 shrink-0 animate-download-bob text-white" />
            )}

            <span>
              {isStandalone
                ? "App Installed"
                : isInstalling
                  ? "Installing..."
                  : "Install App"}
            </span>
          </span>

          <ChevronRight className="h-5 w-5 shrink-0 text-white" />
        </button>

        {helperHint && (
          <p className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-center text-xs leading-relaxed text-zinc-300">
            {helperHint}
          </p>
        )}
      </div>
    </div>
  );
}
