import { useState, useEffect, useRef, useContext } from "react";
import { RoseSparkeContext } from "../context/RoseSparkeStore";

/**
 * Advanced Screen Capture & Privacy Protection Hook
 *
 * Driven dynamically by backend GET /api/config/pricing (`screenProtectionEnabled`).
 */
export const SCREEN_PROTECTION_ENABLED = false;

export function useScreenProtection(enabledOverride = undefined) {
  const storeContext = useContext(RoseSparkeContext);
  const screenProtectionEnabled =
    enabledOverride !== undefined
      ? Boolean(enabledOverride)
      : Boolean(storeContext?.screenProtectionEnabled);

  const [isProtected, setIsProtected] = useState(false);
  const [protectionReason, setProtectionReason] = useState("");
  const timeoutRef = useRef(null);

  useEffect(() => {
    if (!screenProtectionEnabled) {
      setIsProtected(false);
      setProtectionReason("");
      return;
    }

    // Helper to trigger temporary or sustained blackout
    const triggerShield = (reason = "Screen capture blocked", duration = 3000) => {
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

    // Helper to immediately wipe clipboard content if a screenshot key was triggered
    const wipeClipboard = async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText("🔒 RoseSparke Privacy Protected: Screenshots and screen recordings are strictly prohibited.");
        }
      } catch {
        // Ignore clipboard permission errors
      }
    };

    // 1. Window Blur & Visibility Change (Snipping tools / OBS / Notification drawer)
    const handleBlur = () => {
      // When window loses focus (e.g. Snipping tool overlay or mobile notification drawer active)
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setIsProtected(true);
      setProtectionReason("Screen capture protection: Window focus lost");
    };

    const handleFocus = () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (!document.hidden) {
        // Enforce sustained delay to ensure OS screenshot overlay completes on black screen
        timeoutRef.current = setTimeout(() => {
          if (document.hasFocus() && !document.hidden) {
            setIsProtected(false);
          }
        }, 1200);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === "hidden") {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
        setIsProtected(true);
        setProtectionReason("Screen hidden for privacy");
      } else if (document.hasFocus()) {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
        timeoutRef.current = setTimeout(() => {
          if (document.hasFocus() && !document.hidden) {
            setIsProtected(false);
          }
        }, 800);
      }
    };

    // Mobile Multi-Finger (3-Finger Swipe Down) Screenshot Gesture Interceptor
    // Android (MIUI / HyperOS, OxygenOS, ColorOS, OneUI) commonly uses 3-finger swipe for screenshots
    const handleMultiTouch = (e) => {
      if (e.touches && e.touches.length >= 3) {
        e.preventDefault();
        e.stopPropagation();
        triggerShield("Multi-finger screenshot gesture blocked", 3500);
      }
    };

    // 2. Keyboard Screenshot & Inspection Shortcut Interceptor
    const handleKeyDown = (e) => {
      const isPrintScreen = e.key === "PrintScreen" || e.code === "PrintScreen" || e.keyCode === 44;
      const isDevTools =
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "I" || e.key === "i" || e.key === "C" || e.key === "c" || e.key === "J" || e.key === "j")) ||
        ((e.ctrlKey || e.metaKey) && (e.key === "U" || e.key === "u")); // View source
      const isPrintOrSave =
        (e.ctrlKey || e.metaKey) && (e.key === "P" || e.key === "p" || e.key === "S" || e.key === "s");
      const isMacScreenShot =
        (e.metaKey && e.shiftKey && (e.key === "3" || e.key === "4" || e.key === "5"));

      if (isPrintScreen || isDevTools || isPrintOrSave || isMacScreenShot) {
        e.preventDefault();
        e.stopPropagation();
        wipeClipboard();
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
      if (e.key === "PrintScreen" || e.code === "PrintScreen" || e.keyCode === 44) {
        e.preventDefault();
        wipeClipboard();
        triggerShield("Screenshot blocked: Clipboard sanitized", 3500);
      }
    };

    // 3. Disable Context Menu (Right Click & Mobile Long-Press)
    const handleContextMenu = (e) => {
      e.preventDefault();
      return false;
    };

    // 4. Disable Dragging & Copying
    const handleDragStart = (e) => {
      e.preventDefault();
      return false;
    };

    const handleCopyCut = (e) => {
      if (
        window.location.pathname.startsWith("/admin") ||
        e.target?.tagName === "INPUT" ||
        e.target?.tagName === "TEXTAREA"
      ) {
        return;
      }

      e.preventDefault();
      wipeClipboard();
      return false;
    };

    // 5. Hard Override on Screen Recording APIs (Browser / Extension Recorders)
    const originalGetDisplayMedia =
      typeof navigator !== "undefined" ? navigator.mediaDevices?.getDisplayMedia : undefined;
    const originalMediaCaptureStream =
      typeof HTMLMediaElement !== "undefined"
        ? HTMLMediaElement.prototype.captureStream
        : undefined;
    const originalCanvasCaptureStream =
      typeof HTMLCanvasElement !== "undefined"
        ? HTMLCanvasElement.prototype.captureStream
        : undefined;

    if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      try {
        navigator.mediaDevices.getDisplayMedia = () =>
          Promise.reject(
            new DOMException(
              "Screen recording is strictly blocked on RoseSparke for privacy & security.",
              "NotAllowedError"
            )
          );
      } catch {}
    }

    // Override canvas and media stream capture
    try {
      if (typeof HTMLMediaElement !== "undefined" && HTMLMediaElement.prototype.captureStream) {
        HTMLMediaElement.prototype.captureStream = function () {
          throw new DOMException("Stream capture disabled", "SecurityError");
        };
      }
      if (typeof HTMLCanvasElement !== "undefined" && HTMLCanvasElement.prototype.captureStream) {
        HTMLCanvasElement.prototype.captureStream = function () {
          throw new DOMException("Canvas capture disabled", "SecurityError");
        };
      }
    } catch {}

    // Event Listeners
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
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
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("dragstart", handleDragStart, true);
      document.removeEventListener("copy", handleCopyCut, true);
      document.removeEventListener("cut", handleCopyCut, true);
      window.removeEventListener("touchstart", handleMultiTouch, { capture: true });
      window.removeEventListener("touchmove", handleMultiTouch, { capture: true });

      // Cleanly restore overridden browser APIs
      try {
        if (typeof navigator !== "undefined" && navigator.mediaDevices) {
          if (originalGetDisplayMedia) {
            navigator.mediaDevices.getDisplayMedia = originalGetDisplayMedia;
          } else {
            delete navigator.mediaDevices.getDisplayMedia;
          }
        }
      } catch {}

      try {
        if (typeof HTMLMediaElement !== "undefined" && originalMediaCaptureStream) {
          HTMLMediaElement.prototype.captureStream = originalMediaCaptureStream;
        }
      } catch {}

      try {
        if (typeof HTMLCanvasElement !== "undefined" && originalCanvasCaptureStream) {
          HTMLCanvasElement.prototype.captureStream = originalCanvasCaptureStream;
        }
      } catch {}
    };
  }, [screenProtectionEnabled]);

  return { isProtected, protectionReason };
}

export default useScreenProtection;
