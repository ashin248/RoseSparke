import { useCallback, useEffect, useRef } from "react";
import { DEFAULT_APP_AVATAR } from "../../utils/imageUpload";

const LEGACY_CALL_LOCK_STORAGE_KEY = "rosesparke_call_locks_v1";
const RINGING_LOCK_TTL_MS = 60 * 1000;
const CONNECTED_LOCK_TTL_MS = 2 * 60 * 60 * 1000;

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
  callPricing,
  isUserBanned,
  isUserBlockedByHost,
}) {
  const activeLocksRef = useRef({});
  const activeCallEventRef = useRef(activeCallEvent);
  useEffect(() => {
    activeCallEventRef.current = activeCallEvent;
  }, [activeCallEvent]);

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

      const callerId = callerInfo?.callerId || callerInfo?.id || "";
      if (callerId && (isUserBanned(callerId) || isUserBlockedByHost(hostId, callerId))) {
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

      const isOnline = Boolean(
        targetHost?.isOnline !== undefined ? targetHost?.isOnline : targetHost?.online
      );
      if (targetHost && !isOnline) {
        return {
          success: false,
          locked: false,
          reason: "offline",
          message: `${targetHost.name || "Host"} is currently offline.`,
          warning: `${targetHost.name || "Host"} is currently offline.`,
        };
      }

      const now = Date.now();
      const activeLocks = pruneExpiredLocks(now);
      const hasInMemoryLock = Boolean(activeLocks[String(hostId)]);
      const currentEvent = activeCallEventRef.current;

      const isHostAlreadyBusy = Boolean(
        targetHost?.isBusy ||
          hasInMemoryLock ||
          (currentEvent &&
            String(currentEvent.hostId) === String(hostId) &&
            (currentEvent.status === "ringing" || currentEvent.status === "connected"))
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

      const callType =
        callerInfo?.type === "audio" || callerInfo?.type === "voice" ? "audio" : "video";
      const dynamicCoinsRate =
        callType === "video"
          ? Number(callPricing?.videoCoinsPerMinute) || 0
          : Number(callPricing?.audioCoinsPerMinute) || 0;
      const dynamicHostRateINR =
        callType === "video"
          ? Number(callPricing?.videoHostPerMinute) || 0
          : Number(callPricing?.audioHostPerMinute) || 0;
      const hostEarningsPerMin =
        Number.isFinite(dynamicHostRateINR) && dynamicHostRateINR > 0
          ? Number(dynamicHostRateINR.toFixed(2))
          : 0;

      const newCallEvent = {
        callId: callerInfo?.callId || `call_${now}_${Math.random().toString(36).slice(2, 8)}`,
        callerId: callerId || "",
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
          expiresAt: now + RINGING_LOCK_TTL_MS,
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
      callPricing,
      isUserBanned,
      isUserBlockedByHost,
      pruneExpiredLocks,
      setHosts,
      setCurrentHost,
      setActiveCallEvent,
    ]
  );

  // 2. Release Call Lock / Free Line (scoped strictly to targetHostId)
  const releaseCallLock = useCallback(
    (hostId) => {
      const targetId = hostId || activeCallEventRef.current?.hostId || null;

      if (targetId) {
        const idStr = String(targetId);
        setHosts((prev) =>
          prev.map((h) =>
            String(h.id) === idStr ? { ...h, isBusy: false, callStatus: null } : h
          )
        );
        setCurrentHost((prev) =>
          prev && String(prev.id) === idStr
            ? { ...prev, isBusy: false, callStatus: null }
            : prev
        );
        const nextLocks = pruneExpiredLocks(Date.now());
        if (nextLocks[idStr]) {
          delete nextLocks[idStr];
          activeLocksRef.current = nextLocks;
        }
      }

      setActiveCallEvent(null);
      return { success: true, released: true };
    },
    [pruneExpiredLocks, setHosts, setCurrentHost, setActiveCallEvent]
  );

  const answerIncomingCall = useCallback(() => {
    const currentEvent = activeCallEventRef.current;
    const hostId = currentEvent?.hostId;

    setActiveCallEvent((prev) =>
      prev ? { ...prev, status: "connected", callStatus: "connected" } : null
    );
    if (hostId) {
      const hostKey = String(hostId);
      setHosts((prev) =>
        prev.map((h) =>
          String(h.id) === hostKey
            ? { ...h, isBusy: true, callStatus: "connected" }
            : h
        )
      );
      setCurrentHost((prev) =>
        prev && String(prev.id) === hostKey
          ? { ...prev, isBusy: true, callStatus: "connected" }
          : prev
      );

      const now = Date.now();
      const activeLocks = pruneExpiredLocks(now);
      if (activeLocks[hostKey]) {
        activeLocksRef.current = {
          ...activeLocks,
          [hostKey]: {
            ...activeLocks[hostKey],
            status: "connected",
            expiresAt: now + CONNECTED_LOCK_TTL_MS,
          },
        };
      }
    }
  }, [pruneExpiredLocks, setActiveCallEvent, setHosts, setCurrentHost]);

  const declineIncomingCall = useCallback(
    (hostId) => {
      const targetId = hostId || activeCallEventRef.current?.hostId;
      return releaseCallLock(targetId);
    },
    [releaseCallLock]
  );

  const endIncomingCall = useCallback(
    (hostId) => {
      const targetId = hostId || activeCallEventRef.current?.hostId;
      return releaseCallLock(targetId);
    },
    [releaseCallLock]
  );

  return {
    acquireCallLock,
    releaseCallLock,
    answerIncomingCall,
    declineIncomingCall,
    endIncomingCall,
  };
}

export default useCallLockActions;
