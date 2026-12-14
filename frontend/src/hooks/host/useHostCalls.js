/**
 * RoseSparke Host Calls Hook
 * Manages call lifecycle: ringing countdown, auto-timeout, answering/declining,
 * live duration timer, real-time earnings calculation, PiP positioning, and call summary.
 */

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { triggerHaptic } from "../../utils/haptics";
import {
  playCallSound,
  playConnectedSound,
  playCoinPurchaseSound,
} from "../../utils/soundEffects";
import {
  formatTimerDisplay,
  computeCallBilling,
} from "../../services/host/hostCallService";
import hostSocket from "../../services/host/hostSocket";
import { DEFAULT_APP_AVATAR } from "../../utils/imageUpload";

export function useHostCalls({
  activeHost,
  activeCallEvent,
  answerIncomingCall,
  declineIncomingCall,
  endIncomingCall,
  answerWebRTCCall,
  cleanupCallWebRTC,
  onCallLedgerUpdate,
  showFeedback,
} = {}) {
  const [callSeconds, setCallSeconds] = useState(0);
  const [liveServerEarnings, setLiveServerEarnings] = useState(null);
  const [ringingCountdown, setRingingCountdown] = useState(30);
  const [callSummaryModal, setCallSummaryModal] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipPosition, setPipPosition] = useState({ x: 16, y: 76 });

  const videoCardRef = useRef(null);
  const callTimerRef = useRef(null);
  const serverStartTimeRef = useRef(null);
  const ringingIntervalRef = useRef(null);
  const ringingTimeoutIntervalRef = useRef(null);
  const incomingNotificationRef = useRef(null);
  const wakeLockSentinelRef = useRef(null);
  const isDraggingPipRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const handleTimeoutMissedCallRef = useRef(null);
  const timeoutHandledCallIdRef = useRef(null);
  const endIncomingCallRef = useRef(endIncomingCall);
  endIncomingCallRef.current = endIncomingCall;
  const isEndingCallRef = useRef(false);
  const isAcceptingRef = useRef(false);

  useEffect(() => {
    isEndingCallRef.current = false;
    isAcceptingRef.current = false;
    timeoutHandledCallIdRef.current = null;
    setLiveServerEarnings(null);
    serverStartTimeRef.current = null;
  }, [activeCallEvent?.callId]);

  // Live in-call billing: prefer authoritative server earnings from call:earnings-updated / call:settled
  const currentBillingOnCall = useMemo(() => {
    return computeCallBilling(activeCallEvent?.type || "video", callSeconds);
  }, [callSeconds, activeCallEvent?.type]);

  const currentEarnedOnCall =
    liveServerEarnings !== null ? liveServerEarnings : currentBillingOnCall.providerAmount;

  const applyEarningsUpdate = useCallback((data) => {
    if (!data) return;
    if (
      data.callId &&
      activeCallEvent?.callId &&
      String(data.callId) !== String(activeCallEvent.callId)
    ) {
      return;
    }
    if (typeof data.hostEarningsRupees === "number" && Number.isFinite(data.hostEarningsRupees)) {
      setLiveServerEarnings(Number(data.hostEarningsRupees.toFixed(2)));
    }
    if (typeof data.serverStartTime === "number" && Number.isFinite(data.serverStartTime)) {
      serverStartTimeRef.current = data.serverStartTime;
    }
    if (typeof data.elapsedSeconds === "number" && Number.isFinite(data.elapsedSeconds)) {
      setCallSeconds(Math.max(0, Math.floor(data.elapsedSeconds)));
    }
  }, [activeCallEvent?.callId]);

  const applySettledCallUpdate = useCallback((data) => {
    if (!data) return;
    const settledEarned =
      typeof data.hostEarningsRupees === "number" && Number.isFinite(data.hostEarningsRupees)
        ? Number(data.hostEarningsRupees.toFixed(2))
        : null;
    const settledDurationSec =
      typeof data.durationSeconds === "number" && Number.isFinite(data.durationSeconds)
        ? Math.max(0, Math.floor(data.durationSeconds))
        : null;

    if (settledEarned !== null) {
      setLiveServerEarnings(settledEarned);
    }

    setCallSummaryModal((prev) => {
      if (!prev) return prev;
      if (data.callId && prev.callId && String(data.callId) !== String(prev.callId)) {
        return prev;
      }
      return {
        ...prev,
        earned: settledEarned !== null ? settledEarned : prev.earned,
        duration:
          settledDurationSec !== null
            ? formatTimerDisplay(settledDurationSec)
            : prev.duration,
      };
    });
  }, []);

  // 30-Second Auto-Timeout Missed Call Handler
  const handleTimeoutMissedCall = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(0);
    }
    if (wakeLockSentinelRef.current) {
      wakeLockSentinelRef.current.release().catch(() => {});
      wakeLockSentinelRef.current = null;
    }

    const callerId = activeCallEvent?.callerId || null;
    const callerName = activeCallEvent?.callerName || "Caller";
    const callerImage = DEFAULT_APP_AVATAR;
    const callType = activeCallEvent?.type || "video";
    const callId = activeCallEvent?.callId || `call_${Date.now()}`;

    if (callerId) {
      hostSocket.rejectCall({
        toCallerId: callerId,
        callId: activeCallEvent?.callId || null,
        reason: "Host did not answer",
      });
    }
    if (cleanupCallWebRTC) {
      cleanupCallWebRTC();
    }

    const missedEntry = {
      id: callId,
      callerName,
      callerAvatar: callerImage,
      type: callType,
      time: "Today, Just now",
      timestamp: new Date().toISOString(),
      duration: "00:00 (Missed - 30s Timeout)",
      durationSec: 0,
      earnings: 0,
      status: "missed",
    };

    if (onCallLedgerUpdate) {
      onCallLedgerUpdate(missedEntry);
    }

    if (endIncomingCall) {
      endIncomingCall(activeHost?.id);
    }

    if (showFeedback) {
      showFeedback({
        message: `Missed call from ${callerName} (Timeout 30s): Line freed for new callers. Logged to call ledger.`,
        type: "missed",
      }, 4000);
    }
  }, [activeCallEvent, activeHost?.id, cleanupCallWebRTC, endIncomingCall, onCallLedgerUpdate, showFeedback]);

  useEffect(() => {
    handleTimeoutMissedCallRef.current = handleTimeoutMissedCall;
  }, [handleTimeoutMissedCall]);

  // Ringing audio loop, vibration, wakeLock & 30s timeout
  useEffect(() => {
    if (activeCallEvent?.status === "ringing") {
      const isOnline = Boolean(activeHost?.online ?? activeHost?.isOnline ?? false);
      if (!isOnline) {
        endIncomingCallRef.current?.(activeHost?.id);
        return undefined;
      }

      setRingingCountdown(30);
      playCallSound();

      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([300, 200, 300]);
      }

      // Show a system/browser notification for incoming calls (especially helpful when tab is in background)
      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification?.permission === "granted" &&
        (typeof document === "undefined" || document.hidden)
      ) {
        try {
          if (incomingNotificationRef.current) {
            incomingNotificationRef.current.close();
          }
          const callKind =
            activeCallEvent?.type === "audio" || activeCallEvent?.type === "voice"
              ? "Audio"
              : "Video";
          const notif = new window.Notification(`Incoming ${callKind} Call`, {
            body: `${activeCallEvent?.callerName || "A caller"} is calling you on RoseSparke.`,
            icon: DEFAULT_APP_AVATAR,
            tag: "rosesparke-incoming-call",
            requireInteraction: true,
          });
          notif.onclick = () => {
            try {
              window.focus();
            } catch {
              // ignore
            }
            notif.close();
          };
          incomingNotificationRef.current = notif;
        } catch {
          // Ignore environments disallowing direct Notification constructor
        }
      }

      if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
        navigator.wakeLock.request("screen")
          .then((sentinel) => {
            wakeLockSentinelRef.current = sentinel;
          })
          .catch(() => {});
      }

      ringingIntervalRef.current = setInterval(() => {
        playCallSound();
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          navigator.vibrate([300, 200, 300]);
        }
      }, 2200);

      ringingTimeoutIntervalRef.current = setInterval(() => {
        setRingingCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
      }, 1000);
    } else {
      if (ringingIntervalRef.current) clearInterval(ringingIntervalRef.current);
      if (ringingTimeoutIntervalRef.current) clearInterval(ringingTimeoutIntervalRef.current);
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(0);
      }
      if (incomingNotificationRef.current) {
        try {
          incomingNotificationRef.current.close();
        } catch {
          // ignore
        }
        incomingNotificationRef.current = null;
      }
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
    }

    return () => {
      if (ringingIntervalRef.current) clearInterval(ringingIntervalRef.current);
      if (ringingTimeoutIntervalRef.current) clearInterval(ringingTimeoutIntervalRef.current);
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(0);
      }
      if (incomingNotificationRef.current) {
        try {
          incomingNotificationRef.current.close();
        } catch {
          // ignore
        }
        incomingNotificationRef.current = null;
      }
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
    };
  }, [
    activeCallEvent?.status,
    activeCallEvent?.callerName,
    activeCallEvent?.type,
    activeHost?.online,
    activeHost?.isOnline,
    activeHost?.id,
  ]);

  // Trigger missed call timeout strictly outside state updater (React StrictMode safe)
  useEffect(() => {
    if (activeCallEvent?.status !== "ringing" || ringingCountdown !== 0) return;
    const callKey = String(activeCallEvent?.callId || "ringing");
    if (timeoutHandledCallIdRef.current === callKey) return;
    timeoutHandledCallIdRef.current = callKey;
    handleTimeoutMissedCallRef.current?.();
  }, [activeCallEvent?.status, activeCallEvent?.callId, ringingCountdown]);

  // Live call timer counting seconds only after serverStartTime confirms real connected billing
  useEffect(() => {
    if (activeCallEvent?.status === "connected") {
      playConnectedSound();
      triggerHaptic(20);
      callTimerRef.current = setInterval(() => {
        if (serverStartTimeRef.current) {
          const elapsed = Math.max(0, Math.floor((Date.now() - serverStartTimeRef.current) / 1000));
          setCallSeconds(elapsed);
        }
      }, 1000);
    } else {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      setCallSeconds(0);
      setLiveServerEarnings(null);
      serverStartTimeRef.current = null;
    }

    return () => {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
    };
  }, [activeCallEvent?.status]);

  // Accept Incoming Call with WebRTC Answer
  const handleAcceptCall = useCallback(async (incomingOffer) => {
    if (isAcceptingRef.current || activeCallEvent?.status === "connected") {
      return;
    }
    isAcceptingRef.current = true;

    try {
      triggerHaptic([30, 60]);
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(0);
      }
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }

      const callerId = activeCallEvent?.callerId || null;
      if (!callerId) {
        throw new Error("Caller identity missing for this incoming call.");
      }

      if (answerWebRTCCall) {
        const answer = await answerWebRTCCall(
          callerId,
          incomingOffer,
          activeCallEvent?.callId,
          activeCallEvent?.type
        );
        if (incomingOffer && !answer) {
          throw new Error("Unable to establish WebRTC call connection.");
        }
        if (answer) {
          hostSocket.acceptCall({
            toCallerId: callerId,
            hostId: activeHost?.id,
            hostName: activeHost?.name,
            hostAvatar: activeHost?.image || activeHost?.avatar,
            answer,
            callId: activeCallEvent?.callId,
            callType: activeCallEvent?.type,
            waitForMediaConnected: true,
          });
        }
      }

      if (answerIncomingCall) {
        answerIncomingCall();
      }
    } catch (err) {
      console.warn("[HostCalls] Failed to accept incoming call:", err);
      if (cleanupCallWebRTC) {
        cleanupCallWebRTC();
      }
      if (showFeedback) {
        showFeedback(
          {
            message: err?.message || "Unable to connect call. Please try again.",
            type: "offline",
          },
          4000
        );
      }
    } finally {
      isAcceptingRef.current = false;
    }
  }, [activeCallEvent, activeHost, answerWebRTCCall, answerIncomingCall, cleanupCallWebRTC, showFeedback]);

  // Decline incoming call
  const handleDeclineCall = useCallback(() => {
    triggerHaptic(20);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(0);
    }
    if (wakeLockSentinelRef.current) {
      wakeLockSentinelRef.current.release().catch(() => {});
      wakeLockSentinelRef.current = null;
    }

    const callerId = activeCallEvent?.callerId || null;
    if (callerId) {
      hostSocket.rejectCall({
        toCallerId: callerId,
        callId: activeCallEvent?.callId || null,
        reason: "Host is busy",
      });
    }

    if (cleanupCallWebRTC) {
      cleanupCallWebRTC();
    }

    const callerName = activeCallEvent?.callerName || "Caller";
    const callerImage = DEFAULT_APP_AVATAR;
    const callType = activeCallEvent?.type || "video";
    const callId = activeCallEvent?.callId || `call_${Date.now()}`;

    const declinedEntry = {
      id: callId,
      callerName,
      callerAvatar: callerImage,
      type: callType,
      time: "Today, Just now",
      timestamp: new Date().toISOString(),
      duration: "00:00 (Declined - Busy)",
      durationSec: 0,
      earnings: 0,
      status: "declined",
    };

    if (onCallLedgerUpdate) {
      onCallLedgerUpdate(declinedEntry);
    }

    if (declineIncomingCall) {
      declineIncomingCall(activeHost?.id);
    }

    if (showFeedback) {
      showFeedback({
        message: "Call declined: Line freed for new callers. Logged to call ledger.",
        type: "declined",
      }, 4000);
    }
  }, [activeCallEvent, activeHost?.id, cleanupCallWebRTC, onCallLedgerUpdate, declineIncomingCall, showFeedback]);

  // End active connected call and credit wallet
  const handleEndActiveCall = useCallback((options) => {
    if (isEndingCallRef.current || !activeCallEvent) {
      return;
    }
    isEndingCallRef.current = true;

    const isRemoteEnd = options?.fromRemote === true;
    const isUnconnectedTimeout =
      options?.reason === "media_connect_timeout" ||
      (options?.reason === "cancelled" && liveServerEarnings === null && callSeconds === 0);
    const nowIso = new Date().toISOString();

    triggerHaptic([20, 50, 20]);
    const earned = isUnconnectedTimeout
      ? 0
      : liveServerEarnings !== null
      ? liveServerEarnings
      : callSeconds > 0
      ? currentBillingOnCall.providerAmount
      : 0;
    const durationFormatted = formatTimerDisplay(isUnconnectedTimeout ? 0 : callSeconds);
    const callId = activeCallEvent?.callId || `call_${Date.now()}`;
    const callerName = activeCallEvent?.callerName || "Caller";
    const callerAvatar = DEFAULT_APP_AVATAR;
    const callType = activeCallEvent?.type || "video";

    if (!isUnconnectedTimeout) {
      const newRecord = {
        id: callId,
        callId,
        callerName,
        callerAvatar,
        time: "Today, Just now",
        timestamp: nowIso,
        type: callType,
        duration: durationFormatted,
        durationSec: callSeconds,
        earnings: earned,
        status: "completed",
      };

      if (onCallLedgerUpdate) {
        onCallLedgerUpdate(newRecord);
      }
    }

    // Signal call end to caller and finalize server session (when initiated locally)
    if (!isRemoteEnd) {
      const callerId = activeCallEvent?.callerId || null;
      if (callerId || callId) {
        hostSocket.endCall({ to: callerId, callId });
      }
    }

    if (cleanupCallWebRTC) {
      cleanupCallWebRTC();
    }

    if (endIncomingCall) {
      endIncomingCall(activeHost?.id);
    }

    if (isUnconnectedTimeout) {
      return;
    }

    if (Number(earned) > 0) {
      playCoinPurchaseSound();
    }
    setCallSummaryModal({
      callId,
      callerName,
      duration: durationFormatted,
      earned,
    });
  }, [
    activeCallEvent,
    activeHost,
    callSeconds,
    liveServerEarnings,
    currentBillingOnCall,
    onCallLedgerUpdate,
    cleanupCallWebRTC,
    endIncomingCall,
  ]);

  // PiP Dragging Handlers (clamped within videoCardRef bounds)
  const handlePipMouseDown = useCallback((e) => {
    isDraggingPipRef.current = true;
    const containerRect = videoCardRef.current?.getBoundingClientRect();
    const relX = containerRect ? e.clientX - containerRect.left : e.clientX;
    const relY = containerRect ? e.clientY - containerRect.top : e.clientY;
    dragOffsetRef.current = {
      x: relX - pipPosition.x,
      y: relY - pipPosition.y,
    };
  }, [pipPosition]);

  const handlePipTouchStart = useCallback((e) => {
    if (e.touches && e.touches[0]) {
      isDraggingPipRef.current = true;
      const containerRect = videoCardRef.current?.getBoundingClientRect();
      const relX = containerRect
        ? e.touches[0].clientX - containerRect.left
        : e.touches[0].clientX;
      const relY = containerRect
        ? e.touches[0].clientY - containerRect.top
        : e.touches[0].clientY;
      dragOffsetRef.current = {
        x: relX - pipPosition.x,
        y: relY - pipPosition.y,
      };
    }
  }, [pipPosition]);

  useEffect(() => {
    const clampToContainer = (clientX, clientY) => {
      const containerRect = videoCardRef.current?.getBoundingClientRect();
      const maxWidth = containerRect ? containerRect.width : window.innerWidth;
      const maxHeight = containerRect ? containerRect.height : window.innerHeight;
      const relX = containerRect ? clientX - containerRect.left : clientX;
      const relY = containerRect ? clientY - containerRect.top : clientY;
      const newX = Math.max(8, Math.min(Math.max(8, maxWidth - 116), relX - dragOffsetRef.current.x));
      const newY = Math.max(56, Math.min(Math.max(56, maxHeight - 172), relY - dragOffsetRef.current.y));
      setPipPosition({ x: newX, y: newY });
    };

    const handleMouseMove = (e) => {
      if (!isDraggingPipRef.current) return;
      clampToContainer(e.clientX, e.clientY);
    };

    const handleTouchMove = (e) => {
      if (!isDraggingPipRef.current || !e.touches || !e.touches[0]) return;
      if (e.cancelable) e.preventDefault();
      clampToContainer(e.touches[0].clientX, e.touches[0].clientY);
    };

    const handleMouseUp = () => {
      isDraggingPipRef.current = false;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleMouseUp);
    };
  }, []);

  // Fullscreen Mode Toggle
  const toggleFullscreen = useCallback(() => {
    triggerHaptic(10);
    if (!document.fullscreenElement) {
      if (videoCardRef.current?.requestFullscreen) {
        videoCardRef.current.requestFullscreen().catch(() => {
          setIsFullscreen((prev) => !prev);
        });
      } else {
        setIsFullscreen((prev) => !prev);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      setIsFullscreen(false);
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  return {
    callSeconds,
    ringingCountdown,
    callSummaryModal,
    setCallSummaryModal,
    isFullscreen,
    videoCardRef,
    pipPosition,
    currentBillingOnCall,
    currentEarnedOnCall,
    applyEarningsUpdate,
    applySettledCallUpdate,
    handleAcceptCall,
    handleDeclineCall,
    handleEndActiveCall,
    handleTimeoutMissedCall,
    handlePipMouseDown,
    handlePipTouchStart,
    toggleFullscreen,
  };
}

export default useHostCalls;
