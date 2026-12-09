import { useCallback, useEffect, useRef } from "react";
import { callPricing } from "../../config/pricing";
import { DEFAULT_APP_AVATAR } from "../../utils/imageUpload";

const LEGACY_CALL_LOCK_STORAGE_KEY = "rosesparke_call_locks_v1";
const CALL_LOCK_TTL_MS = 60 * 1000;

/**
 * Custom hook for in-memory Call Locking UI state.
 * Authoritative concurrency locking & busy enforcement are handled on the backend signaling server.
 */
export function useCallLockActions({
  hosts,
  setHosts,
  currentHost,
  setCurrentHost,
  activeCallEvent,
  setActiveCallEvent,
  isUserBanned,
  isUserBlockedByHost,
}) {
  const activeLocksRef = useRef({});

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(LEGACY_CALL_LOCK_STORAGE_KEY);
      } catch {}
    }
  }, []);

  const pruneExpiredLocks = useCallback((now = Date.now()) => {
    const nextLocks = {};
    for (const [hostKey, entry] of Object.entries(activeLocksRef.current || {})) {
      if (entry && typeof entry === "object" && Number(entry.expiresAt) > now) {
        nextLocks[hostKey] = entry;
      }
    }
    activeLocksRef.current = nextLocks;
    return nextLocks;
  }, []);

  // 1. Atomic UI Lock Acquisition
  const acquireCallLock = useCallback(
    (targetHostIdOrParams, callerInfoParam) => {
      let hostId = targetHostIdOrParams;
      let callerInfo = callerInfoParam;

      if (typeof targetHostIdOrParams === "object" && targetHostIdOrParams !== null) {
        hostId = targetHostIdOrParams.hostId;
        callerInfo = targetHostIdOrParams;
      }

      if (!hostId) {
        return { success: false, locked: false, message: "Missing hostId" };
      }

      const callerId = callerInfo?.callerId || callerInfo?.id || "user";
      if (isUserBanned(callerId) || isUserBlockedByHost(hostId, callerId)) {
        return {
          success: false,
          locked: false,
          reason: "blocked",
          message: "You have been blocked from calling this host.",
          warning: "You have been blocked from calling this host.",
        };
      }

      const targetHost =
        hosts.find((h) => String(h.id) === String(hostId)) ||
        (currentHost && String(currentHost.id) === String(hostId) ? currentHost : null);

      const isOnline = Boolean(targetHost?.isOnline !== undefined ? targetHost?.isOnline : targetHost?.online);
      if (targetHost && !isOnline) {
        return {
          success: false,
          locked: false,
          reason: "offline",
          message: `${targetHost.name || "Host"} is currently offline (DND / Away).`,
          warning: `${targetHost.name || "Host"} is currently offline (DND / Away).`,
        };
      }

      const now = Date.now();
      const activeLocks = pruneExpiredLocks(now);
      const hasInMemoryLock = Boolean(activeLocks[String(hostId)]);

      const isHostAlreadyBusy = Boolean(
        targetHost?.isBusy ||
          hasInMemoryLock ||
          (activeCallEvent &&
            String(activeCallEvent.hostId) === String(hostId) &&
            (activeCallEvent.status === "ringing" || activeCallEvent.status === "connected"))
      );

      if (isHostAlreadyBusy) {
        return {
          success: false,
          locked: false,
          reason: "busy",
          message: "Host is currently on another call (Line Busy).",
          warning: "Host is currently on another call (Line Busy).",
        };
      }

      const callType = callerInfo?.type === "audio" || callerInfo?.type === "voice" ? "audio" : "video";
      const dynamicCoinsRate =
        callType === "video" ? callPricing.videoCoinsPerMinute : callPricing.audioCoinsPerMinute;
      const dynamicHostRateINR =
        callType === "video" ? callPricing.videoHostPerMinute : callPricing.audioHostPerMinute;
      const hostEarningsPerMin = Number.isFinite(Number(dynamicHostRateINR)) && Number(dynamicHostRateINR) > 0
        ? Number(Number(dynamicHostRateINR).toFixed(2))
        : 0;

      const newCallEvent = {
        callId: callerInfo?.callId || `call_${now}_${Math.random().toString(36).slice(2, 8)}`,
        callerId: callerInfo?.callerId || callerInfo?.id || "user",
        callerName: callerInfo?.callerName || callerInfo?.name || "Caller",
        callerImage: DEFAULT_APP_AVATAR,
        callerVip: callerInfo?.callerVip || "",
        callerVipLevel: callerInfo?.callerVipLevel || "",
        ratePerMin: callerInfo?.ratePerMin || dynamicCoinsRate,
        coinsPerMin: callerInfo?.coinsPerMin || dynamicCoinsRate,
        hostEarningsPerMin: callerInfo?.hostEarningsPerMin ?? hostEarningsPerMin,
        hostId: hostId,
        type: callType,
        status: "ringing",
        callStatus: "ringing",
        startedAt: now,
      };

      setHosts((prev) =>
        prev.map((h) =>
          String(h.id) === String(hostId)
            ? { ...h, isBusy: true, callStatus: "ringing" }
            : h
        )
      );

      setCurrentHost((prev) =>
        prev && String(prev.id) === String(hostId)
          ? { ...prev, isBusy: true, callStatus: "ringing" }
          : prev
      );

      setActiveCallEvent(newCallEvent);

      activeLocksRef.current = {
        ...activeLocks,
        [String(hostId)]: {
          callId: newCallEvent.callId,
          hostId: String(hostId),
          status: "ringing",
          lockedAt: now,
          expiresAt: now + CALL_LOCK_TTL_MS,
        },
      };

      return {
        success: true,
        locked: true,
        callEvent: newCallEvent,
      };
    },
    [
      hosts,
      currentHost,
      activeCallEvent,
      isUserBanned,
      isUserBlockedByHost,
      pruneExpiredLocks,
      setHosts,
      setCurrentHost,
      setActiveCallEvent,
    ]
  );

  // 2. Release Call Lock / Free Line
  const releaseCallLock = useCallback(
    (hostId) => {
      setHosts((prev) =>
        prev.map((h) => {
          if (!hostId || String(h.id) === String(hostId)) {
            return { ...h, isBusy: false, callStatus: null };
          }
          return h;
        })
      );

      setCurrentHost((prev) => {
        if (prev && (!hostId || String(prev.id) === String(hostId))) {
          return { ...prev, isBusy: false, callStatus: null };
        }
        return prev;
      });

      setActiveCallEvent(null);

      if (!hostId) {
        activeLocksRef.current = {};
      } else {
        const nextLocks = pruneExpiredLocks(Date.now());
        if (nextLocks[String(hostId)]) {
          delete nextLocks[String(hostId)];
          activeLocksRef.current = nextLocks;
        }
      }

      return { success: true, released: true };
    },
    [pruneExpiredLocks, setHosts, setCurrentHost, setActiveCallEvent]
  );

  const triggerIncomingCall = useCallback(
    (callParams) => {
      const hostId = callParams?.hostId;
      if (!hostId) {
        return { success: false, error: "Missing hostId" };
      }
      return acquireCallLock(hostId, callParams);
    },
    [acquireCallLock]
  );

  const requestCallLock = acquireCallLock;

  const answerIncomingCall = useCallback(() => {
    setActiveCallEvent((prev) =>
      prev ? { ...prev, status: "connected", callStatus: "connected" } : null
    );
    setHosts((prev) =>
      prev.map((h) =>
        activeCallEvent && String(h.id) === String(activeCallEvent.hostId)
          ? { ...h, isBusy: true, callStatus: "connected" }
          : h
      )
    );
    setCurrentHost((prev) =>
      prev && activeCallEvent && String(prev.id) === String(activeCallEvent.hostId)
        ? { ...prev, isBusy: true, callStatus: "connected" }
        : prev
    );

    if (activeCallEvent?.hostId) {
      const hostKey = String(activeCallEvent.hostId);
      const now = Date.now();
      const activeLocks = pruneExpiredLocks(now);
      if (activeLocks[hostKey]) {
        activeLocksRef.current = {
          ...activeLocks,
          [hostKey]: {
            ...activeLocks[hostKey],
            status: "connected",
            expiresAt: now + CALL_LOCK_TTL_MS,
          },
        };
      }
    }
  }, [activeCallEvent, pruneExpiredLocks, setActiveCallEvent, setHosts, setCurrentHost]);

  const declineIncomingCall = useCallback(
    (hostId) => {
      const targetId = hostId || activeCallEvent?.hostId;
      return releaseCallLock(targetId);
    },
    [activeCallEvent, releaseCallLock]
  );

  const endIncomingCall = useCallback(
    (hostId) => {
      const targetId = hostId || activeCallEvent?.hostId;
      return releaseCallLock(targetId);
    },
    [activeCallEvent, releaseCallLock]
  );

  return {
    acquireCallLock,
    requestCallLock,
    releaseCallLock,
    triggerIncomingCall,
    answerIncomingCall,
    declineIncomingCall,
    endIncomingCall,
  };
}

export default useCallLockActions;
