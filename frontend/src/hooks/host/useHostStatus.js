/**
 * RoseSparke Host Status Hook
 * Manages host online/offline state, service modes (Audio, Video, Both),
 * standby preferences, and availability feedback notifications.
 */

import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { triggerHaptic } from "../../utils/haptics";
import { unlockAudioContext } from "../../utils/soundEffects";
import hostApi from "../../services/host/hostApi";
import hostSocket from "../../services/host/hostSocket";

export function useHostStatus({ activeHost, activeCallEvent, updateHostStatus } = {}) {
  const [availabilityFeedback, setAvailabilityFeedback] = useState(null);
  const feedbackTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Standby View Toggle for "Both" Mode ('video' | 'audio')
  const [standbyCallType, setStandbyCallType] = useState(() => {
    const raw = String(activeHost?.serviceType || activeHost?.servicePreference || "").toLowerCase();
    return raw.includes("audio") && !raw.includes("both") && !raw.includes("video")
      ? "audio"
      : "video";
  });

  // Master Host Online / Discoverable Status
  const isHostOnline = Boolean(activeHost?.online ?? activeHost?.isOnline ?? false);

  // Determine if active call or standby mode is Audio View vs Video View
  const isAudioExperience = useMemo(() => {
    if (activeCallEvent) {
      return activeCallEvent.type === "audio" || activeCallEvent.type === "voice";
    }
    const pref = String(activeHost?.servicePreference || activeHost?.serviceType || "").toLowerCase();
    if (pref === "audio call" || pref === "audio") return true;
    if (pref === "video call" || pref === "video") return false;
    return standbyCallType === "audio";
  }, [activeCallEvent, activeHost?.servicePreference, activeHost?.serviceType, standbyCallType]);

  const showFeedback = useCallback((feedback, duration = 3500) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setAvailabilityFeedback(feedback);
    if (duration > 0) {
      feedbackTimerRef.current = setTimeout(() => {
        if (!isMountedRef.current) return;
        setAvailabilityFeedback((current) => (current === feedback ? null : current));
        feedbackTimerRef.current = null;
      }, duration);
    }
  }, []);

  // Online / Offline Master Toggle (persisted via HTTP API + real-time Socket.IO)
  const handleToggleOnline = useCallback(
    async (forceValue) => {
      if (!activeHost?.id) return;
      triggerHaptic(15);
      const prevOnline = Boolean(activeHost.online ?? activeHost.isOnline ?? false);
      const newOnline = forceValue !== undefined ? Boolean(forceValue) : !prevOnline;

      // Unlock Web Audio + request browser Notification permission synchronously on "Go Online" gesture
      if (newOnline) {
        unlockAudioContext();
        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          window.Notification?.permission === "default"
        ) {
          try {
            const permissionPromise = window.Notification.requestPermission();
            if (permissionPromise && typeof permissionPromise.catch === "function") {
              permissionPromise.catch(() => {});
            }
          } catch {
            // Ignore browsers that block or do not support Notification permission prompts
          }
        }
      }

      if (updateHostStatus) {
        updateHostStatus(activeHost.id, { online: newOnline, isOnline: newOnline });
      }

      try {
        const res = await hostApi.updateStatus(activeHost.id, {
          online: newOnline,
          isOnline: newOnline,
        });
        if (!res?.success) {
          throw new Error(res?.message || "Unable to update availability on server.");
        }

        hostSocket.updateStatus(activeHost, { online: newOnline, isOnline: newOnline });

        showFeedback({
          message: newOnline
            ? "🟢 Workstation is Online • Discover visibility active & ready to receive calls"
            : "⚪ Workstation is Offline (DND / Away) • Hidden from Discover & incoming calls blocked",
          type: newOnline ? "online" : "offline",
        });
      } catch (err) {
        if (updateHostStatus) {
          updateHostStatus(activeHost.id, { online: prevOnline, isOnline: prevOnline });
        }
        showFeedback({
          message: err?.message || "Failed to update availability status. Please try again.",
          type: "reported",
        });
      }
    },
    [activeHost, updateHostStatus, showFeedback]
  );

  // Interactive Service Mode Switcher ("Audio Call" | "Video Call" | "Both")
  const handleSelectServiceMode = useCallback(
    async (mode) => {
      if (!activeHost?.id) return;
      triggerHaptic(15);
      const lower = String(mode || "").toLowerCase();
      const normalizedMode =
        lower.includes("both") || (lower.includes("audio") && lower.includes("video"))
          ? "Both"
          : lower.includes("audio")
          ? "Audio Call"
          : lower.includes("video")
          ? "Video Call"
          : "Both";

      const typeMode =
        normalizedMode === "Audio Call"
          ? "audio"
          : normalizedMode === "Video Call"
          ? "video"
          : "both";

      const prevPref = activeHost.servicePreference || "Both";
      const prevType = activeHost.serviceType || "both";
      const prevStandby = standbyCallType;

      if (typeMode === "audio") {
        setStandbyCallType("audio");
      } else {
        setStandbyCallType("video");
      }

      const isCurrentOnline = Boolean(activeHost.online ?? activeHost.isOnline ?? false);
      if (updateHostStatus) {
        updateHostStatus(activeHost.id, {
          servicePreference: normalizedMode,
          serviceType: typeMode,
        });
      }

      try {
        const res = await hostApi.updateStatus(activeHost.id, {
          online: isCurrentOnline,
          isOnline: isCurrentOnline,
          servicePreference: normalizedMode,
          serviceType: typeMode,
        });
        if (!res?.success) {
          throw new Error(res?.message || "Unable to save service mode on server.");
        }

        hostSocket.updateStatus(activeHost, {
          online: isCurrentOnline,
          isOnline: isCurrentOnline,
          servicePreference: normalizedMode,
          serviceType: typeMode,
        });
      } catch (err) {
        setStandbyCallType(prevStandby);
        if (updateHostStatus) {
          updateHostStatus(activeHost.id, {
            servicePreference: prevPref,
            serviceType: prevType,
          });
        }
        showFeedback({
          message: err?.message || "Failed to update service mode. Please try again.",
          type: "reported",
        });
      }
    },
    [activeHost, standbyCallType, updateHostStatus, showFeedback]
  );

  return {
    isHostOnline,
    standbyCallType,
    setStandbyCallType,
    isAudioExperience,
    availabilityFeedback,
    setAvailabilityFeedback: showFeedback,
    handleToggleOnline,
    handleSelectServiceMode,
  };
}

export default useHostStatus;
