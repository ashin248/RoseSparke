import { useState, useEffect, useRef, useContext } from "react";
import { RoseSparkeContext } from "../context/RoseSparkeStore";

// Module-level ref count & saved browser APIs so concurrent mounts never corrupt restoration
let activeOverrideCount = 0;
let savedGetDisplayMedia = undefined;
let hasSavedGetDisplayMedia = false;
let savedMediaCaptureStream = undefined;
let savedCanvasCaptureStream = undefined;

function isScreenShieldExemptRoute(isAuthenticatedClient = false) {
  if (typeof window === "undefined") return false;
  const path =
    String(window.location?.pathname || "/")
      .toLowerCase()
      .replace(/\/+$/, "") || "/";
  if (path === "/" && !isAuthenticatedClient) {
    return true;
  }
  return (
    path.startsWith("/admin") ||
    path.startsWith("/auth") ||
    path.startsWith("/login") ||
    path.startsWith("/register") ||
    path.startsWith("/host/login") ||
    path.startsWith("/host/join") ||
    path === "/welcome" ||
    path === "/about" ||
    path === "/contact" ||
    path === "/refund-policy" ||
    path === "/faq" ||
    path === "/help" ||
    path.startsWith("/terms") ||
    path.startsWith("/privacy") ||
    path.startsWith("/grievance") ||
    path.startsWith("/report-abuse")
  );
}

function acquireCaptureApiOverrides() {
  activeOverrideCount += 1;
  if (activeOverrideCount > 1) return;

  try {
    if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      hasSavedGetDisplayMedia = "getDisplayMedia" in navigator.mediaDevices;
      savedGetDisplayMedia = navigator.mediaDevices.getDisplayMedia;
      navigator.mediaDevices.getDisplayMedia = () =>
        Promise.reject(
          new DOMException(
            "Screen recording is blocked on RoseSparke for privacy & security.",
            "NotAllowedError"
          )
        );
    }
  } catch {}

  try {
    if (typeof HTMLMediaElement !== "undefined" && HTMLMediaElement.prototype.captureStream) {
      savedMediaCaptureStream = HTMLMediaElement.prototype.captureStream;
      HTMLMediaElement.prototype.captureStream = function () {
        throw new DOMException("Stream capture disabled", "SecurityError");
      };
    }
    if (typeof HTMLCanvasElement !== "undefined" && HTMLCanvasElement.prototype.captureStream) {
      savedCanvasCaptureStream = HTMLCanvasElement.prototype.captureStream;
      HTMLCanvasElement.prototype.captureStream = function () {
        throw new DOMException("Canvas capture disabled", "SecurityError");
      };
    }
  } catch {}
}

function releaseCaptureApiOverrides() {
  activeOverrideCount = Math.max(0, activeOverrideCount - 1);
  if (activeOverrideCount > 0) return;

  try {
    if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      if (hasSavedGetDisplayMedia && savedGetDisplayMedia) {
        navigator.mediaDevices.getDisplayMedia = savedGetDisplayMedia;
      } else if (!hasSavedGetDisplayMedia) {
        delete navigator.mediaDevices.getDisplayMedia;
      }
    }
  } catch {}

  try {
    if (typeof HTMLMediaElement !== "undefined" && savedMediaCaptureStream) {
      HTMLMediaElement.prototype.captureStream = savedMediaCaptureStream;
    }
  } catch {}

  try {
    if (typeof HTMLCanvasElement !== "undefined" && savedCanvasCaptureStream) {
      HTMLCanvasElement.prototype.captureStream = savedCanvasCaptureStream;
    }
  } catch {}

  savedGetDisplayMedia = undefined;
  hasSavedGetDisplayMedia = false;
  savedMediaCaptureStream = undefined;
  savedCanvasCaptureStream = undefined;
}

/**
 * Screen Capture & Privacy Protection Hook
 * Driven dynamically by backend GET /api/config/pricing (`screenProtectionEnabled`).
 */
export function useScreenProtection(enabledOverride = undefined) {
  const storeContext = useContext(RoseSparkeContext);
  const screenProtectionEnabled =
    enabledOverride !== undefined
      ? Boolean(enabledOverride)
      : Boolean(storeContext?.screenProtectionEnabled);

  const isAuthenticatedClientRef = useRef(false);
  isAuthenticatedClientRef.current = Boolean(
    storeContext?.authUser?.id && storeContext.authUser.isBanned !== true
  );

  const [isProtected, setIsProtected] = useState(false);
  const [protectionReason, setProtectionReason] = useState("");
  const timeoutRef = useRef(null);

  useEffect(() => {
    if (!screenProtectionEnabled) {
      setIsProtected(false);
      setProtectionReason("");
      return;
    }

    const checkExempt = () =>
      isScreenShieldExemptRoute(isAuthenticatedClientRef.current);

    const triggerShield = (reason = "Screen capture blocked", duration = 3000) => {
      if (checkExempt()) return;
      setIsProtected(true);
      setProtectionReason(reason);

      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (duration > 0) {
        timeoutRef.current = setTimeout(() => {
          if (document.hasFocus() && !document.hidden) {
            setIsProtected(false);
          }
        }, duration);
      }
    };

    const handleVisibilityChange = () => {
      if (checkExempt()) {
        setIsProtected(false);
        return;
      }
      if (document.hidden || document.visibilityState === "hidden") {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
        setIsProtected(true);
        setProtectionReason("Screen hidden for privacy");
      } else {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
        timeoutRef.current = setTimeout(() => {
          if (!document.hidden) {
            setIsProtected(false);
          }
        }, 600);
      }
    };

    const handleMultiTouch = (e) => {
      if (checkExempt()) return;
      if (e.touches && e.touches.length >= 3) {
        e.preventDefault();
        e.stopPropagation();
        triggerShield("Multi-finger screenshot gesture blocked", 3500);
      }
    };

    const handleKeyDown = (e) => {
      if (checkExempt()) return;
      const isPrintScreen =
        e.key === "PrintScreen" || e.code === "PrintScreen" || e.keyCode === 44;
      const isDevTools =
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) &&
          e.shiftKey &&
          ["i", "c", "j"].includes(String(e.key || "").toLowerCase())) ||
        ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "u");
      const isPrintOrSave =
        (e.ctrlKey || e.metaKey) &&
        ["p", "s"].includes(String(e.key || "").toLowerCase());
      const isMacScreenShot =
        e.metaKey && e.shiftKey && (e.key === "3" || e.key === "4" || e.key === "5");

      if (isPrintScreen || isDevTools || isPrintOrSave || isMacScreenShot) {
        e.preventDefault();
        e.stopPropagation();
        triggerShield(
          isPrintScreen
            ? "Screenshot attempt detected & blocked"
            : isDevTools
            ? "Developer inspection blocked"
            : "Screen capture prohibited",
          3500
        );
        return false;
      }
    };

    const handleKeyUp = (e) => {
      if (checkExempt()) return;
      if (e.key === "PrintScreen" || e.code === "PrintScreen" || e.keyCode === 44) {
        e.preventDefault();
        triggerShield("Screenshot shortcut blocked", 3500);
      }
    };

    const handleContextMenu = (e) => {
      if (checkExempt()) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();
      return false;
    };

    const handleDragStart = (e) => {
      if (checkExempt()) return;
      e.preventDefault();
      return false;
    };

    const handleCopyCut = (e) => {
      if (
        checkExempt() ||
        e.target?.tagName === "INPUT" ||
        e.target?.tagName === "TEXTAREA"
      ) {
        return;
      }
      e.preventDefault();
      return false;
    };

    acquireCaptureApiOverrides();

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    document.addEventListener("contextmenu", handleContextMenu, true);
    document.addEventListener("dragstart", handleDragStart, true);
    document.addEventListener("copy", handleCopyCut, true);
    document.addEventListener("cut", handleCopyCut, true);
    window.addEventListener("touchstart", handleMultiTouch, { passive: false, capture: true });
    window.addEventListener("touchmove", handleMultiTouch, { passive: false, capture: true });

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("dragstart", handleDragStart, true);
      document.removeEventListener("copy", handleCopyCut, true);
      document.removeEventListener("cut", handleCopyCut, true);
      window.removeEventListener("touchstart", handleMultiTouch, { capture: true });
      window.removeEventListener("touchmove", handleMultiTouch, { capture: true });
      releaseCaptureApiOverrides();
    };
  }, [screenProtectionEnabled]);

  return { isProtected, protectionReason };
}

export default useScreenProtection;
