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
  const [ringingCountdown, setRingingCountdown] = useState(30);
  const [callSummaryModal, setCallSummaryModal] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipPosition, setPipPosition] = useState({ x: 16, y: 76 });

  const videoCardRef = useRef(null);
  const callTimerRef = useRef(null);
  const ringingIntervalRef = useRef(null);
  const ringingTimeoutIntervalRef = useRef(null);
  const wakeLockSentinelRef = useRef(null);
  const isDraggingPipRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const handleTimeoutMissedCallRef = useRef(null);
  const isEndingCallRef = useRef(false);
  const isAcceptingRef = useRef(false);

  useEffect(() => {
    isEndingCallRef.current = false;
    isAcceptingRef.current = false;
  }, [activeCallEvent?.callId]);

  // Live in-call billing derived from the 4-way split computed by computeCallBilling
  const currentBillingOnCall = useMemo(() => {
    return computeCallBilling(activeCallEvent?.type || "video", callSeconds);
  }, [callSeconds, activeCallEvent?.type]);

  const currentEarnedOnCall = currentBillingOnCall.providerAmount;

  // 30-Second Auto-Timeout Missed Call Handler
  const handleTimeoutMissedCall = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(0);
    }
    if (wakeLockSentinelRef.current) {
      wakeLockSentinelRef.current.release().catch(() => {});
      wakeLockSentinelRef.current = null;
    }

    const callerName = activeCallEvent?.callerName || "Caller";
    const callerImage = activeCallEvent?.callerImage || "";
    const callType = activeCallEvent?.type || "video";
    const callId = activeCallEvent?.callId || `call_${Date.now()}`;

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
  }, [activeCallEvent, activeHost?.id, endIncomingCall, onCallLedgerUpdate, showFeedback]);

  useEffect(() => {
    handleTimeoutMissedCallRef.current = handleTimeoutMissedCall;
  }, [handleTimeoutMissedCall]);

  // Ringing audio loop, vibration, wakeLock & 30s timeout
  useEffect(() => {
    if (activeCallEvent?.status === "ringing") {
      const isOnline = Boolean(activeHost?.online ?? activeHost?.isOnline ?? false);
      if (!isOnline) {
        if (endIncomingCall) endIncomingCall(activeHost?.id);
        return;
      }

      setRingingCountdown(30);
      playCallSound();

      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([300, 200, 300]);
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
        setRingingCountdown((prev) => {
          if (prev <= 1) {
            if (handleTimeoutMissedCallRef.current) {
              handleTimeoutMissedCallRef.current();
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (ringingIntervalRef.current) clearInterval(ringingIntervalRef.current);
      if (ringingTimeoutIntervalRef.current) clearInterval(ringingTimeoutIntervalRef.current);
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(0);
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
      if (wakeLockSentinelRef.current) {
        wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
    };
  }, [activeCallEvent?.status, activeHost?.online, activeHost?.isOnline, activeHost?.id, endIncomingCall]);

  // Live call timer counting seconds when connected
  useEffect(() => {
    if (activeCallEvent?.status === "connected") {
      playConnectedSound();
      triggerHaptic(20);
      const startMs = Date.now();
      callTimerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startMs) / 1000);
        setCallSeconds(elapsed);
      }, 1000);
    } else {
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      setCallSeconds(0);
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

      const callerId = activeCallEvent?.callerId || "user";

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

    const callerId = activeCallEvent?.callerId || "user";
    hostSocket.rejectCall({ toCallerId: callerId, reason: "Host is busy" });

    if (cleanupCallWebRTC) {
      cleanupCallWebRTC();
    }

    const callerName = activeCallEvent?.callerName || "Caller";
    const callerImage = activeCallEvent?.callerImage || "";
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
    const nowIso = new Date().toISOString();

    triggerHaptic([20, 50, 20]);
    const earned = currentBillingOnCall.providerAmount;
    const durationFormatted = formatTimerDisplay(callSeconds);
    const callId = activeCallEvent?.callId || `call_${Date.now()}`;
    const callerName = activeCallEvent?.callerName || "Caller";
    const callerAvatar = activeCallEvent?.callerImage || "";
    const callType = activeCallEvent?.type || "video";

    const newRecord = {
      id: callId,
      callId,
      callerName,
      callerAvatar,
      time: "Today, Just now",
      timestamp: nowIso,
      type: callType,
      duration: `${durationFormatted} mins`,
      durationSec: callSeconds,
      earnings: earned,
      status: "completed",
    };

    if (onCallLedgerUpdate) {
      onCallLedgerUpdate(newRecord);
    }

    // Signal call end to caller and finalize server session (when initiated locally)
    if (!isRemoteEnd) {
      const callerId = activeCallEvent?.callerId || "user";
      hostSocket.endCall({ to: callerId, callId });
    }

    if (cleanupCallWebRTC) {
      cleanupCallWebRTC();
    }

    if (endIncomingCall) {
      endIncomingCall(activeHost?.id);
    }

    playCoinPurchaseSound();
    setCallSummaryModal({
      callerName: newRecord.callerName,
      duration: newRecord.duration,
      earned,
    });
  }, [
    activeCallEvent,
    activeHost,
    callSeconds,
    currentBillingOnCall,
    onCallLedgerUpdate,
    cleanupCallWebRTC,
    endIncomingCall,
  ]);

  // PiP Dragging Handlers
  const handlePipMouseDown = useCallback((e) => {
    isDraggingPipRef.current = true;
    dragOffsetRef.current = {
      x: e.clientX - pipPosition.x,
      y: e.clientY - pipPosition.y,
    };
  }, [pipPosition]);

  const handlePipTouchStart = useCallback((e) => {
    if (e.touches && e.touches[0]) {
      isDraggingPipRef.current = true;
      dragOffsetRef.current = {
        x: e.touches[0].clientX - pipPosition.x,
        y: e.touches[0].clientY - pipPosition.y,
      };
    }
  }, [pipPosition]);

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDraggingPipRef.current) return;
      const newX = Math.max(10, Math.min(window.innerWidth - 130, e.clientX - dragOffsetRef.current.x));
      const newY = Math.max(65, Math.min(window.innerHeight - 190, e.clientY - dragOffsetRef.current.y));
      setPipPosition({ x: newX, y: newY });
    };

    const handleTouchMove = (e) => {
      if (!isDraggingPipRef.current || !e.touches || !e.touches[0]) return;
      const newX = Math.max(10, Math.min(window.innerWidth - 130, e.touches[0].clientX - dragOffsetRef.current.x));
      const newY = Math.max(65, Math.min(window.innerHeight - 190, e.touches[0].clientY - dragOffsetRef.current.y));
      setPipPosition({ x: newX, y: newY });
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
