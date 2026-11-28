/**
 * RoseSparke Host Status Hook
 * Manages host online/offline state, service modes (Audio, Video, Both),
 * standby preferences, and availability feedback notifications.
 */

import { useState, useMemo, useCallback } from "react";
import { triggerHaptic } from "../../utils/haptics";
import hostSocket from "../../services/host/hostSocket";

export function useHostStatus({ activeHost, activeCallEvent, updateHostStatus } = {}) {
  const [availabilityFeedback, setAvailabilityFeedback] = useState(null);
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);

  // Standby View Toggle for "Both" Mode ('video' | 'audio')
  const [standbyCallType, setStandbyCallType] = useState(() => {
    return String(activeHost?.serviceType || activeHost?.servicePreference || "")
      .toLowerCase()
      .includes("audio")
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
    setAvailabilityFeedback(feedback);
    if (duration > 0) {
      setTimeout(() => {
        setAvailabilityFeedback((current) => (current === feedback ? null : current));
      }, duration);
    }
  }, []);

  // Online / Offline Master Toggle
  const handleToggleOnline = useCallback((forceValue) => {
    if (!activeHost?.id) return;
    triggerHaptic(15);
    const newOnline = forceValue !== undefined
      ? Boolean(forceValue)
      : !(activeHost.online ?? activeHost.isOnline ?? false);

    if (updateHostStatus) {
      updateHostStatus(activeHost.id, { online: newOnline, isOnline: newOnline });
    }

    hostSocket.updateStatus(activeHost, { online: newOnline, isOnline: newOnline });

    showFeedback({
      message: newOnline
        ? "🟢 Workstation is Online • Discover visibility active & ready to receive calls"
        : "⚪ Workstation is Offline (DND / Away) • Hidden from Discover & incoming calls blocked",
      type: newOnline ? "online" : "offline",
    });
  }, [activeHost, updateHostStatus, showFeedback]);

  // Interactive Service Mode Switcher ("Audio Call" | "Video Call" | "Both")
  const handleSelectServiceMode = useCallback((mode) => {
    if (!activeHost?.id) return;
    triggerHaptic(15);
    const normalizedMode = mode.toLowerCase().includes("audio")
      ? "Audio Call"
      : mode.toLowerCase().includes("video")
      ? "Video Call"
      : "Both";

    const typeMode = normalizedMode === "Audio Call" ? "audio" : normalizedMode === "Video Call" ? "video" : "both";

    if (typeMode === "audio") {
      setStandbyCallType("audio");
    } else if (typeMode === "video") {
      setStandbyCallType("video");
    }

    const isCurrentOnline = Boolean(activeHost.online ?? activeHost.isOnline ?? false);
    if (updateHostStatus) {
      updateHostStatus(activeHost.id, {
        servicePreference: normalizedMode,
        serviceType: typeMode,
      });
    }

    hostSocket.updateStatus(activeHost, {
      online: isCurrentOnline,
      isOnline: isCurrentOnline,
      servicePreference: normalizedMode,
      serviceType: typeMode,
    });
  }, [activeHost, updateHostStatus]);

  return {
    isHostOnline,
    standbyCallType,
    setStandbyCallType,
    isAudioExperience,
    statusDropdownOpen,
    setStatusDropdownOpen,
    availabilityFeedback,
    setAvailabilityFeedback: showFeedback,
    handleToggleOnline,
    handleSelectServiceMode,
  };
}

export default useHostStatus;
