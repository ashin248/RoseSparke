import crypto from "crypto";
import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { CallTransaction } from "../models/CallTransaction.js";
import {
  getCallCoinsForMinute,
  getCallCoinsForSeconds,
  getMinCoinsToStartCall,
  getMaxSecondsForCoins,
  calculateCombinedCallSplit,
  round2,
} from "../config/pricing.js";
import {
  deductUserCoinsAndNetValue,
  settleCallAtomically,
} from "../services/billingService.js";
import { authenticateSocket } from "./socketAuth.js";
import {
  DEFAULT_CLIENT_AVATAR,
  parseStrictBoolean,
  sanitizeSocketAvatarUrl,
} from "../utils/validationHelper.js";

/**
 * Unique server instance ID for clustering and restart crash recovery
 */
const SERVER_INSTANCE_ID =
  process.env.SERVER_INSTANCE_ID || `srv_${process.pid}_${Date.now()}`;

const MAX_SDP_PAYLOAD_BYTES = 65536; // 64KB max SDP offer/answer
const MAX_ICE_CANDIDATE_BYTES = 8192; // 8KB max ICE candidate
const MAX_BROADCAST_DATA_URI_LENGTH = 256 * 1024; // 256KB max matching MAX_SOCKET_AVATAR_LENGTH (supports 20-100KB compressed Base64 host avatars safely)

const round6 = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const r = Number(n.toFixed(6));
  return r === 0 ? 0 : r;
};

const getMediaConnectTimeoutMs = () =>
  Math.max(100, Number(process.env.WEBRTC_MEDIA_CONNECT_TIMEOUT_MS) || 15000);

const isValidSignalingObject = (payload, maxBytes) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return false;
  }
  try {
    return JSON.stringify(payload).length <= maxBytes;
  } catch {
    return false;
  }
};

const sanitizeBroadcastAvatar = (value) => {
  const sanitized = sanitizeSocketAvatarUrl(value);
  if (!sanitized) return "";
  if (sanitized.toLowerCase().startsWith("data:") && sanitized.length > MAX_BROADCAST_DATA_URI_LENGTH) {
    return "";
  }
  return sanitized;
};

const normalizeSocketServiceFields = (servicePreference, serviceType) => {
  const raw = String(servicePreference ?? serviceType ?? "Both").trim().toLowerCase();
  if (raw.includes("both") || (raw.includes("audio") && raw.includes("video"))) {
    return { servicePreference: "Both", serviceType: "both" };
  }
  if (raw.includes("audio") || raw.includes("voice")) {
    return { servicePreference: "Audio Call", serviceType: "audio" };
  }
  if (raw.includes("video")) {
    return { servicePreference: "Video Call", serviceType: "video" };
  }
  return { servicePreference: "Both", serviceType: "both" };
};

const isHostCompatibleWithCallType = (hostDoc, callType) => {
  const pref = String(hostDoc?.servicePreference || hostDoc?.serviceType || "both").toLowerCase();
  if (pref.includes("both") || (pref.includes("audio") && pref.includes("video"))) {
    return true;
  }
  const normalizedCall = String(callType || "").trim().toLowerCase();
  const isVideo = normalizedCall === "video" || normalizedCall === "videocall";
  if (isVideo) return pref.includes("video");
  return pref.includes("audio") || pref.includes("voice");
};

const findHostByIdentifier = async (identifier) => {
  if (!identifier) return null;
  if (mongoose.isValidObjectId(identifier)) {
    const byId = await Host.findById(identifier);
    if (byId) return byId;
  }
  return Host.findOne({ $or: [{ phone: String(identifier) }, { name: String(identifier) }] });
};

const getSocketAuth = (socket) => {
  const auth = socket?.data?.auth;
  if (auth?.authenticated === true && auth.userId) {
    return {
      authenticated: true,
      userId: String(auth.userId),
      role: auth.role || "client",
    };
  }
  return {
    authenticated: false,
    userId: null,
    role: "guest",
  };
};

/**
 * Server-Authoritative WebRTC Signaling & Per-Second Call Billing Session Manager
 */
export const initSignalingSocket = (io, { deferRecovery = false } = {}) => {
  if (
    typeof io?.use === "function" &&
    !io.__roseSparkeAuthAttached &&
    !io._fns?.includes?.(authenticateSocket) &&
    !io.sockets?._fns?.includes?.(authenticateSocket)
  ) {
    io.__roseSparkeAuthAttached = true;
    io.use(authenticateSocket);
  }

  // Multi-tab safe tracking: userId -> Set<socketId>, socketId -> user info, socketId -> socket instance
  const userSocketsMap = new Map();
  const socketUsers = new Map();
  const connectedSockets = new Map();

  const addUserSocket = (userId, socketId) => {
    const key = String(userId);
    let set = userSocketsMap.get(key);
    if (!set) {
      set = new Set();
      userSocketsMap.set(key, set);
    }
    // Re-insert to keep the latest socket as the newest entry
    set.delete(socketId);
    set.add(socketId);
  };

  const removeUserSocket = (userId, socketId) => {
    const key = String(userId);
    const set = userSocketsMap.get(key);
    if (!set) return 0;
    set.delete(socketId);
    if (set.size === 0) {
      userSocketsMap.delete(key);
      return 0;
    }
    return set.size;
  };

  const getPrimaryUserSocketId = (userId) => {
    if (!userId) return null;
    const set = userSocketsMap.get(String(userId));
    if (!set || set.size === 0) return null;
    let latest = null;
    for (const sid of set) {
      latest = sid;
    }
    return latest;
  };

  // Pending Calls Registry (initiated & ringing OR accepted_awaiting_media)
  // callId -> { callId, callerId, callerName, callerSocketId, hostId, hostName, hostSocketId, callType, state, createdAt, acceptedAt?, mediaTimeout? }
  const pendingCalls = new Map();

  // Server-Authoritative Active Call Sessions & Per-Second Billing Heartbeats
  // callId -> Session
  const activeCallSessions = new Map();
  // callId -> Promise (prevents concurrent start-session / call:accept double deduction)
  const startingCallSessions = new Map();
  // callIds that received call:end / disconnect / stopActiveCallSession while starting
  const cancelledStartingCalls = new Set();
  // userId -> callId (exclusive concurrency lock per caller & host)
  const userActiveCalls = new Map();
  // userId -> callId (exclusive startup lock while awaiting DB deduction)
  const userStartingCalls = new Map();

  // O(1) per-socket rate limiter stored on socket.data (auto-GC'd on disconnect)
  const isSocketRateLimited = (socket, bucket, maxEvents = 20, windowMs = 10000) => {
    if (!socket) return false;
    socket.data = socket.data || {};
    if (!(socket.data._rateBuckets instanceof Map)) {
      socket.data._rateBuckets = new Map();
    }
    const buckets = socket.data._rateBuckets;
    const now = Date.now();
    const cutoff = now - windowMs;
    let timestamps = buckets.get(bucket);
    if (!timestamps) {
      timestamps = [];
      buckets.set(bucket, timestamps);
    }
    while (timestamps.length > 0 && timestamps[0] < cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= maxEvents) {
      return true;
    }
    timestamps.push(now);
    return false;
  };

  const hasAcceptedPendingCallForHost = (hostId, excludeCallId = null) => {
    const hKey = String(hostId);
    for (const [cid, entry] of pendingCalls.entries()) {
      if (
        entry &&
        cid !== excludeCallId &&
        entry.hostId === hKey &&
        entry.state === "accepted_awaiting_media"
      ) {
        return true;
      }
    }
    return false;
  };

  const hasAcceptedPendingCallForCaller = (callerId, excludeCallId = null) => {
    const cKey = String(callerId);
    for (const [cid, entry] of pendingCalls.entries()) {
      if (
        entry &&
        cid !== excludeCallId &&
        entry.callerId === cKey &&
        entry.state === "accepted_awaiting_media"
      ) {
        return true;
      }
    }
    return false;
  };

  /**
   * Verifies that senderId and targetId are legitimate peers in a shared pending or active call.
   * Blocks arbitrary cross-user WebRTC SDP/ICE relay injection.
   */
  const areCallPeers = (senderId, targetId, callId = null) => {
    const sId = String(senderId || "");
    const tId = String(targetId || "");
    if (!sId || !tId || sId === tId) return false;

    const matchesSession = (sess) => {
      if (!sess) return false;
      const callerSet = new Set([sess.callerId, sess.resolvedCallerId].filter(Boolean).map(String));
      const hostStr = String(sess.hostId || "");
      return (
        (callerSet.has(sId) && hostStr === tId) ||
        (hostStr === sId && callerSet.has(tId))
      );
    };

    const matchesPending = (entry) => {
      if (!entry) return false;
      return (
        (entry.callerId === sId && entry.hostId === tId) ||
        (entry.hostId === sId && entry.callerId === tId)
      );
    };

    if (callId) {
      const cKey = String(callId);
      if (matchesSession(activeCallSessions.get(cKey))) return true;
      if (matchesPending(pendingCalls.get(cKey))) return true;
      return false;
    }

    const activeCid = userActiveCalls.get(sId);
    if (activeCid && matchesSession(activeCallSessions.get(activeCid))) {
      return true;
    }
    for (const entry of pendingCalls.values()) {
      if (matchesPending(entry)) return true;
    }
    for (const sess of activeCallSessions.values()) {
      if (matchesSession(sess)) return true;
    }
    return false;
  };

  const cleanupStalePendingCalls = () => {
    const cutoff = Date.now() - 2 * 60 * 1000;
    for (const [id, entry] of pendingCalls.entries()) {
      if (!entry || entry.createdAt < cutoff) {
        if (entry?.mediaTimeout) {
          clearTimeout(entry.mediaTimeout);
        }
        const wasAccepted = entry?.state === "accepted_awaiting_media";
        const hostId = entry?.hostId;
        pendingCalls.delete(id);
        if (wasAccepted && hostId) {
          releaseHostBusyState(hostId);
        }
      }
    }
  };

  const releaseHostBusyState = async (hostId) => {
    if (!hostId) return;
    try {
      if (mongoose.isValidObjectId(hostId)) {
        const updated = await Host.findByIdAndUpdate(
          hostId,
          { $set: { isBusy: false, currentCallWith: null } },
          { new: true }
        );
        io.emit("host:status-changed", {
          userId: String(hostId),
          hostId: String(hostId),
          isBusy: false,
          online: Boolean(updated?.online || updated?.isOnline),
          isOnline: Boolean(updated?.isOnline || updated?.online),
        });
      }
    } catch {}
  };

  const clearPendingCall = (callId, { releaseBusyIfAccepted = false } = {}) => {
    if (!callId) return null;
    const key = String(callId);
    const entry = pendingCalls.get(key);
    if (!entry) return null;
    if (entry.mediaTimeout) {
      clearTimeout(entry.mediaTimeout);
      entry.mediaTimeout = null;
    }
    pendingCalls.delete(key);
    if (releaseBusyIfAccepted && entry.state === "accepted_awaiting_media" && entry.hostId) {
      releaseHostBusyState(entry.hostId);
    }
    return entry;
  };

  const deleteSessionMappings = (callId, session) => {
    activeCallSessions.delete(callId);
    if (session) {
      if (session.callerId && userActiveCalls.get(session.callerId) === callId) {
        userActiveCalls.delete(session.callerId);
      }
      if (session.resolvedCallerId && userActiveCalls.get(session.resolvedCallerId) === callId) {
        userActiveCalls.delete(session.resolvedCallerId);
      }
      if (session.hostId && userActiveCalls.get(session.hostId) === callId) {
        userActiveCalls.delete(session.hostId);
      }
    }
  };

  const resolveCallerUser = async (callerId, resolvedCallerId = null) => {
    let callerUser = null;
    try {
      if (resolvedCallerId && mongoose.isValidObjectId(resolvedCallerId)) {
        callerUser = await User.findById(resolvedCallerId);
      }
      if (!callerUser && callerId && mongoose.isValidObjectId(callerId)) {
        callerUser = await User.findById(callerId);
      }
      if (!callerUser && callerId) {
        callerUser = await User.findOne({
          $or: [
            { email: String(callerId).toLowerCase().trim() },
            { nickname: String(callerId).trim() },
          ],
        });
      }
    } catch {
      callerUser = null;
    }
    return callerUser;
  };

  /**
   * Stale Call Session Recovery Worker:
   * Inspects MongoDB ONLY for genuinely stale/abandoned in-progress calls (never live sessions
   * tracked in `activeCallSessions` or `startingCallSessions`).
   */
  const recoverStaleCallSessions = async ({ isStartup = false } = {}) => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      const staleWindowMs =
        isStartup && !process.env.SERVER_INSTANCE_ID ? 15 * 1000 : 90 * 1000;
      const staleThreshold = new Date(Date.now() - staleWindowMs);
      const query = isStartup
        ? {
            status: "in-progress",
            isSettled: { $ne: true },
            $or: [
              { serverInstanceId: SERVER_INSTANCE_ID },
              { lastHeartbeat: { $lt: staleThreshold } },
            ],
          }
        : {
            status: "in-progress",
            isSettled: { $ne: true },
            lastHeartbeat: { $lt: staleThreshold },
          };

      const staleSessions = await CallTransaction.find(query);
      const trulyStale = staleSessions.filter(
        (s) =>
          s?.callId &&
          !activeCallSessions.has(String(s.callId)) &&
          !startingCallSessions.has(String(s.callId))
      );

      if (trulyStale.length > 0) {
        console.log(
          `[Session Recovery] Found ${trulyStale.length} stale/abandoned call session(s) to recover.`
        );
      }

      for (const session of trulyStale) {
        try {
          if (
            activeCallSessions.has(String(session.callId)) ||
            startingCallSessions.has(String(session.callId))
          ) {
            continue;
          }

          const lastHb = session.lastHeartbeat
            ? new Date(session.lastHeartbeat)
            : new Date(session.updatedAt);
          const start = session.startTime
            ? new Date(session.startTime)
            : new Date(session.createdAt);
          const elapsedFromHb = Math.max(1, Math.round((lastHb - start) / 1000));
          const durationSeconds = Math.max(
            Number(session.billedSeconds) || 0,
            Number(session.durationSeconds) || 0,
            elapsedFromHb
          );
          const billedSeconds = Math.max(
            Number(session.billedSeconds) || 0,
            Number(session.durationSeconds) || 0,
            1
          );
          const billedMinutes = Number((billedSeconds / 60).toFixed(2));
          const netSpentINR = round2(Math.max(0, Number(session.netBilledRupees) || 0));
          const rewardNetSpentINR = round2(
            Math.min(netSpentINR, Math.max(0, Number(session.rewardNetBilledRupees) || 0))
          );
          const paidNetSpentINR =
            session.paidNetBilledRupees !== undefined &&
            session.paidNetBilledRupees !== null &&
            (session.paidNetBilledRupees > 0 || rewardNetSpentINR > 0)
              ? round2(Math.max(0, Number(session.paidNetBilledRupees) || 0))
              : round2(Math.max(0, netSpentINR - rewardNetSpentINR));

          const coinsDeducted = Math.max(0, Number(session.coinsDeducted) || 0);
          const rewardCoinsDeducted = Math.max(0, Number(session.rewardCoinsDeducted) || 0);
          const paidCoinsDeducted =
            session.paidCoinsDeducted !== undefined &&
            session.paidCoinsDeducted !== null &&
            (session.paidCoinsDeducted > 0 || rewardCoinsDeducted > 0 || paidNetSpentINR <= 0)
              ? Math.max(0, Number(session.paidCoinsDeducted) || 0)
              : Math.max(0, coinsDeducted - rewardCoinsDeducted);

          const [callerUser, hostUser] = await Promise.all([
            resolveCallerUser(session.callerId, session.callerId),
            findHostByIdentifier(session.hostId).catch(() => null),
          ]);

          await settleCallAtomically({
            callId: session.callId,
            callerUser,
            callerId: session.callerId,
            callerName: session.callerName,
            host: hostUser,
            hostId: session.hostId,
            hostName: session.hostName,
            callType: session.callType,
            durationSeconds,
            billedSeconds,
            billedMinutes,
            billingMode: session.billingMode || "per-second",
            coinsDeducted,
            paidCoinsDeducted,
            rewardCoinsDeducted,
            netSpentINR,
            paidNetSpentINR,
            rewardNetSpentINR,
            status: "interrupted",
            settledBy: "recovery",
            io,
          });
        } catch (recItemErr) {
          console.error(
            `[Session Recovery] Error recovering ${session.callId}:`,
            recItemErr.message
          );
        }
      }
    } catch (err) {
      console.error("[Session Recovery Error]:", err.message);
    }
  };

  // Only auto-run startup crash recovery if DB is already connected and caller did not defer
  if (!deferRecovery && mongoose.connection.readyState === 1) {
    recoverStaleCallSessions({ isStartup: true });
  }

  // Periodic stale-call recovery interval every 60 seconds (never touches live activeCallSessions)
  const recoveryInterval = setInterval(() => {
    cleanupStalePendingCalls();
    recoverStaleCallSessions({ isStartup: false });
  }, 60000);
  recoveryInterval.unref?.();

  /**
   * Finalizes a per-second call session: stops heartbeat, awaits any in-flight tick,
   * deducts exact affordable final delta seconds (never stripping unspendable leftover coins),
   * settles Paid (70/25/5) + Reward (60/40/0) split once, updates Host earnings + PlatformLedger + Reward,
   * and emits `call:settled`.
   */
  const finalizeCallSession = async (
    session,
    endReason = "normal",
    { skipFinalDeduction = false, fromTick = false } = {}
  ) => {
    if (!session) return null;
    if (session.finalizing) return session.finalizePromise || null;
    session.finalizing = true;

    const finalizeWork = (async () => {
      if (session.timer) {
        clearInterval(session.timer);
        session.timer = null;
      }

      // Wait for any in-flight per-second DB tick (including its awaited heartbeat update) to complete
      if (!fromTick && session.tickPromise) {
        await session.tickPromise.catch(() => {});
      }

      const elapsedSeconds = Math.max(
        session.billedSeconds || 1,
        Math.floor((Date.now() - session.startTime) / 1000)
      );

      let callerUser = null;
      let hostUser = null;
      try {
        [callerUser, hostUser] = await Promise.all([
          resolveCallerUser(session.callerId, session.resolvedCallerId),
          findHostByIdentifier(session.hostId).catch(() => null),
        ]);
      } catch {
        // Proceed with cached session identifiers
      }

      // Check if REST already settled this call BEFORE deducting any additional delta coins!
      const alreadySettledTx = await CallTransaction.findOne({
        callId: session.callId,
        isSettled: true,
      })
        .select("_id isSettled")
        .lean()
        .catch(() => null);

      if (!alreadySettledTx && !skipFinalDeduction && callerUser?._id) {
        const callTypeKey = session.callType === "video" ? "video" : "voice";
        const currentCoins = Math.max(0, Number(callerUser.coinBalance) || 0);
        const alreadyDeducted = session.coinsDeducted || 0;
        const maxTotalAffordableSeconds = getMaxSecondsForCoins(
          alreadyDeducted + currentCoins,
          callTypeKey
        );
        const billableTargetSeconds = Math.min(
          elapsedSeconds,
          Math.max(session.billedSeconds || 1, maxTotalAffordableSeconds)
        );
        const targetTotalCoins = getCallCoinsForSeconds(callTypeKey, billableTargetSeconds);
        const remainingDelta = Math.max(0, targetTotalCoins - alreadyDeducted);

        if (remainingDelta > 0 && currentCoins >= remainingDelta) {
          try {
            const finalDed = await deductUserCoinsAndNetValue(callerUser._id, remainingDelta, {
              allowPartial: false,
              highPrecision: true,
            });
            if (finalDed.ok && finalDed.coinsDeducted > 0) {
              session.coinsDeducted += finalDed.coinsDeducted;
              session.paidCoinsDeducted += finalDed.paidCoinsDeducted || 0;
              session.rewardCoinsDeducted += finalDed.rewardCoinsDeducted || 0;
              session.paidNetSpentINR = round6(
                (session.paidNetSpentINR || 0) + (finalDed.paidNetSpentINR || 0)
              );
              session.rewardNetSpentINR = round6(
                (session.rewardNetSpentINR || 0) + (finalDed.rewardNetSpentINR || 0)
              );
              session.netSpentINR = round6(
                (session.paidNetSpentINR || 0) + (session.rewardNetSpentINR || 0)
              );
              session.estimatedRemainingCoins = finalDed.currentBalance;
            }
          } catch (finalDedErr) {
            console.error("[Finalize Final-Second Deduction Error]:", finalDedErr.message);
          }
        }

        const maxPaidSecs = getMaxSecondsForCoins(session.coinsDeducted || 0, callTypeKey);
        session.billedSeconds = Math.min(elapsedSeconds, Math.max(1, maxPaidSecs));
      } else {
        session.billedSeconds = Math.max(1, session.billedSeconds || elapsedSeconds);
      }

      const durationSeconds = Math.max(1, session.billedSeconds || elapsedSeconds);
      const billedMinutes = Number((durationSeconds / 60).toFixed(2));
      const finalPaidNetINR = round2(session.paidNetSpentINR || 0);
      const finalRewardNetINR = round2(session.rewardNetSpentINR || 0);
      const finalTotalNetINR = round2(finalPaidNetINR + finalRewardNetINR);

      console.log(
        `[Finalize Call Session] ID: ${session.callId} | Duration: ${durationSeconds}s | Coins: ${session.coinsDeducted} (paid:${session.paidCoinsDeducted || 0}, reward:${session.rewardCoinsDeducted || 0}) | NetINR: ${finalTotalNetINR} (paid:${finalPaidNetINR}, reward:${finalRewardNetINR}) | Reason: ${endReason}`
      );

      try {
        const settlement = await settleCallAtomically({
          callId: session.callId,
          callerUser,
          callerId: session.resolvedCallerId || session.callerId,
          callerName: session.callerName,
          host: hostUser,
          hostId: session.hostId,
          hostName: session.hostName,
          callType: session.callType,
          durationSeconds,
          billedSeconds: durationSeconds,
          billedMinutes,
          billingMode: "per-second",
          coinsDeducted: session.coinsDeducted || 0,
          paidCoinsDeducted: session.paidCoinsDeducted || 0,
          rewardCoinsDeducted: session.rewardCoinsDeducted || 0,
          netSpentINR: finalTotalNetINR,
          paidNetSpentINR: finalPaidNetINR,
          rewardNetSpentINR: finalRewardNetINR,
          status: "completed",
          settledBy: "socket",
          io,
          emitCallerIds: [session.callerId, session.resolvedCallerId],
        });

        if (settlement?.alreadySettled && hostUser) {
          await Host.findByIdAndUpdate(hostUser._id, {
            $set: { isBusy: false, currentCallWith: null },
          }).catch(() => {});
          io.emit("host:status-changed", {
            userId: String(hostUser._id),
            hostId: String(hostUser._id),
            isBusy: false,
            online: hostUser.online,
            isOnline: hostUser.isOnline,
          });
        }

        return settlement;
      } catch (err) {
        console.error("[Finalize Call Settlement Error]", err);
        return null;
      }
    })();

    session.finalizePromise = finalizeWork;
    return finalizeWork;
  };

  /**
   * Starts a server-authoritative per-second call session:
   * - Enforces exclusive caller & host concurrency locks
   * - Validates balance for at least 1 second (1 audio coin / 2 video coins)
   * - Deducts Second 1 atomically (reward -> free -> paid)
   * - Persists CallTransaction via create() (never overwrites historic settled CallTransactions)
   * - Guards against cancellation mid-startup (`cancelledStartingCalls`)
   */
  const startAuthoritativeCallSession = async ({
    callId,
    callerId,
    hostId,
    callType,
    callerName,
    hostName,
    callerSocket = null,
    callerSocketId = null,
    hostSocket = null,
    hostSocketId = null,
  }) => {
    if (!callId || !callerId || !hostId) {
      return { started: false, blocked: true, reason: "invalid_parameters" };
    }

    const normalizedCallId = String(callId);
    if (activeCallSessions.has(normalizedCallId)) {
      return { started: true, alreadyActive: true };
    }
    if (startingCallSessions.has(normalizedCallId)) {
      return startingCallSessions.get(normalizedCallId);
    }

    const hostKey = String(hostId);
    const initialCallerKey = String(callerId);

    // Exclusive per-host and per-caller concurrency locks prevent overlapping sessions
    const existingHostCall = userActiveCalls.get(hostKey) || userStartingCalls.get(hostKey);
    if (existingHostCall && existingHostCall !== normalizedCallId) {
      return { started: false, blocked: true, reason: "host_busy" };
    }
    const existingCallerCall =
      userActiveCalls.get(initialCallerKey) || userStartingCalls.get(initialCallerKey);
    if (existingCallerCall && existingCallerCall !== normalizedCallId) {
      return { started: false, blocked: true, reason: "caller_busy" };
    }

    userStartingCalls.set(hostKey, normalizedCallId);
    userStartingCalls.set(initialCallerKey, normalizedCallId);

    let lockedResolvedCallerId = null;

    const startPromise = (async () => {
      if (activeCallSessions.has(normalizedCallId)) {
        return { started: true, alreadyActive: true };
      }

      console.log(
        `[Call Session Starting] Call ID: ${normalizedCallId} | Caller: ${callerId} | Host: ${hostId} | Type: ${callType}`
      );

      const isVideo = ["video", "videocall"].includes(
        String(callType || "").trim().toLowerCase()
      );
      const callTypeKey = isVideo ? "video" : "voice";
      const ratePerMin = getCallCoinsForMinute(callTypeKey, 1);
      const firstSecondCoins = getMinCoinsToStartCall(callTypeKey);

      const user = await resolveCallerUser(callerId, callerId);

      const socketCallerId = String(callerId);
      const resolvedCallerId = user ? String(user._id) : socketCallerId;
      const resolvedCallerName =
        user?.nickname || user?.name || callerName || "Client";
      const activeCallerSocketId =
        callerSocket?.id ||
        callerSocketId ||
        getPrimaryUserSocketId(resolvedCallerId) ||
        getPrimaryUserSocketId(socketCallerId) ||
        null;
      const activeHostSocketId =
        hostSocket?.id ||
        hostSocketId ||
        getPrimaryUserSocketId(hostKey) ||
        null;

      if (resolvedCallerId !== initialCallerKey) {
        const existingResolvedCall =
          userActiveCalls.get(resolvedCallerId) || userStartingCalls.get(resolvedCallerId);
        if (existingResolvedCall && existingResolvedCall !== normalizedCallId) {
          return { started: false, blocked: true, reason: "caller_busy" };
        }
        userStartingCalls.set(resolvedCallerId, normalizedCallId);
        lockedResolvedCallerId = resolvedCallerId;
      }

      const emitToCaller = (event, payload) => {
        if (callerSocket) {
          callerSocket.emit(event, payload);
          if (typeof callerSocket.to === "function") {
            const callerRooms = Array.from(
              new Set([resolvedCallerId, socketCallerId].filter(Boolean).map((id) => `user:${id}`))
            );
            if (callerRooms.length > 0) {
              let broadcaster = callerSocket.to(callerRooms[0]);
              for (let i = 1; i < callerRooms.length && typeof broadcaster?.to === "function"; i++) {
                broadcaster = broadcaster.to(callerRooms[i]);
              }
              broadcaster?.emit?.(event, payload);
            }
          }
          return;
        }

        if (activeCallerSocketId) {
          io.to(activeCallerSocketId).emit(event, payload);
          const callerSockObj = connectedSockets.get(activeCallerSocketId);
          if (typeof callerSockObj?.to === "function") {
            const callerRooms = Array.from(
              new Set([resolvedCallerId, socketCallerId].filter(Boolean).map((id) => `user:${id}`))
            );
            if (callerRooms.length > 0) {
              let broadcaster = callerSockObj.to(callerRooms[0]);
              for (let i = 1; i < callerRooms.length && typeof broadcaster?.to === "function"; i++) {
                broadcaster = broadcaster.to(callerRooms[i]);
              }
              broadcaster?.emit?.(event, payload);
            }
          }
          return;
        }

        const distinctIds = Array.from(
          new Set([resolvedCallerId, socketCallerId].filter(Boolean).map(String))
        );
        if (distinctIds.length > 0) {
          io.to(`user:${distinctIds[0]}`).emit(event, payload);
        }
      };

      const emitToHost = (event, payload) => {
        const targetHostSocketId = activeHostSocketId || getPrimaryUserSocketId(hostKey);
        if (targetHostSocketId) {
          io.to(targetHostSocketId).emit(event, payload);
        } else if (hostSocket) {
          hostSocket.emit(event, payload);
        } else {
          io.to(`user:${hostKey}`).emit(event, payload);
        }
      };

      if (cancelledStartingCalls.has(normalizedCallId)) {
        return { started: false, blocked: true, reason: "cancelled_during_startup" };
      }

      if (!user) {
        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "insufficient_balance",
          message: "Insufficient coin balance to start this call.",
          currentBalance: 0,
        });
        emitToHost("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "caller_insufficient_balance",
          message: "Caller has insufficient coins. Call ended.",
        });
        return { started: false, blocked: true, reason: "insufficient_balance" };
      }

      if (user.isBanned || user.isDeleted || user.isWalletFrozen) {
        const isFrozen = Boolean(user.isWalletFrozen && !user.isBanned && !user.isDeleted);
        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: isFrozen ? "wallet_frozen" : "account_banned",
          message: isFrozen
            ? "Your wallet is temporarily frozen by moderation. Contact support."
            : "Your account is restricted and cannot continue calls.",
        });
        emitToHost("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "caller_restricted",
          message: "Caller account is restricted. Call ended.",
        });
        return {
          started: false,
          blocked: true,
          reason: isFrozen ? "wallet_frozen" : "account_banned",
        };
      }

      if ((Number(user.coinBalance) || 0) < firstSecondCoins) {
        console.warn(
          `[Call Session Blocked] Caller ${callerId} has insufficient coins (${user.coinBalance} < ${firstSecondCoins})`
        );

        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "insufficient_balance",
          message: "Insufficient coin balance to start this call.",
          currentBalance: user.coinBalance,
        });
        emitToHost("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "caller_insufficient_balance",
          message: "Caller has insufficient coins. Call ended.",
        });
        return { started: false, blocked: true, reason: "insufficient_balance" };
      }

      // Guard against replay/overwrite of an existing CallTransaction BEFORE deducting any coins
      const existingTx = await CallTransaction.exists({ callId: normalizedCallId }).catch(() => null);
      if (existingTx) {
        console.warn(`[Call Session Blocked] Duplicate callId rejected: ${normalizedCallId}`);
        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "duplicate_call_id",
          message: "Call session ID already exists. Please initiate a new call.",
        });
        return { started: false, blocked: true, reason: "duplicate_call_id" };
      }

      // Deduct Second 1 atomically (reward -> free -> paid) with high-precision INR tracking
      let deduction;
      try {
        deduction = await deductUserCoinsAndNetValue(user._id, firstSecondCoins, {
          allowPartial: false,
          highPrecision: true,
        });
      } catch (dedErr) {
        console.error("[Call Session Start] Atomic wallet deduction failed:", dedErr.message);
        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "billing_error",
          message: "Unable to verify wallet balance right now. Please try again.",
        });
        emitToHost("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "billing_error",
          message: "Call could not start due to a wallet verification error.",
        });
        return { started: false, blocked: true, reason: "billing_error" };
      }

      if (!deduction.ok) {
        const failReason = deduction.blocked
          ? deduction.reason || "account_banned"
          : "insufficient_balance";
        console.warn(
          `[Call Session Blocked] Caller ${callerId} failed atomic second-1 deduction (${failReason})`
        );
        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: failReason,
          message:
            failReason === "insufficient_balance"
              ? "Insufficient coin balance to start this call."
              : "Your account or wallet is restricted.",
          currentBalance: deduction.currentBalance,
        });
        emitToHost("call:force-disconnect", {
          callId: normalizedCallId,
          reason:
            failReason === "insufficient_balance"
              ? "caller_insufficient_balance"
              : "caller_restricted",
          message: "Caller cannot proceed with this call.",
        });
        return { started: false, blocked: true, reason: failReason };
      }

      const startMs = Date.now();
      const coinsDeducted = deduction.coinsDeducted;
      const paidCoinsDeducted = deduction.paidCoinsDeducted || 0;
      const rewardCoinsDeducted = deduction.rewardCoinsDeducted || 0;
      const paidNetSpentINR = deduction.paidNetSpentINR || 0;
      const rewardNetSpentINR = deduction.rewardNetSpentINR || 0;
      const netSpentINR = deduction.netSpentINR || 0;
      const remainingSeconds = getMaxSecondsForCoins(deduction.currentBalance, callTypeKey);

      const initialSplit = calculateCombinedCallSplit({
        paidNetSpentINR: round2(paidNetSpentINR),
        rewardNetSpentINR: round2(rewardNetSpentINR),
      });

      const initBalancePayload = {
        callId: normalizedCallId,
        billingMode: "per-second",
        serverStartTime: startMs,
        currentBalance: deduction.currentBalance,
        elapsedSeconds: 1,
        billedSeconds: 1,
        remainingSeconds,
        minuteIndex: 1,
        coinsDeducted,
        totalDeducted: coinsDeducted,
        minuteNetINR: round2(netSpentINR),
        totalNetSpentINR: round2(netSpentINR),
        paidNetSpentINR: round2(paidNetSpentINR),
        rewardNetSpentINR: round2(rewardNetSpentINR),
        hostEarningsRupees: initialSplit.hostEarningsRupees,
        adminCommissionRupees: initialSplit.adminCommissionRupees,
        rewardsRupees: initialSplit.rewardsRupees,
      };
      emitToCaller("call:balance-updated", initBalancePayload);
      emitToHost("call:earnings-updated", {
        callId: normalizedCallId,
        serverStartTime: startMs,
        elapsedSeconds: 1,
        billedSeconds: 1,
        hostEarningsRupees: initialSplit.hostEarningsRupees,
        coinsDeducted,
      });

      const nextSec2Needed = Math.max(
        0,
        getCallCoinsForSeconds(callTypeKey, 2) - coinsDeducted
      );
      const exhaustAtEndOfSecond =
        deduction.currentBalance < nextSec2Needed ? 1 : null;

      console.log(
        `[Call Session] Per-second billing started: ${coinsDeducted} coin(s) (₹${round2(netSpentINR)} net) deducted for 1s. Remaining: ${deduction.currentBalance} coins (~${remainingSeconds}s)`
      );

      // Construct server active call session
      const session = {
        callId: normalizedCallId,
        callerId: socketCallerId,
        resolvedCallerId,
        callerName: resolvedCallerName,
        callerSocketId: activeCallerSocketId,
        hostId: hostKey,
        hostName,
        hostSocketId: activeHostSocketId,
        callType: isVideo ? "video" : "audio",
        callTypeKey,
        ratePerMin,
        startTime: startMs,
        billedSeconds: 1,
        lastDbSyncSeconds: 1,
        minuteIndex: 1,
        coinsDeducted,
        paidCoinsDeducted,
        rewardCoinsDeducted,
        paidNetSpentINR,
        rewardNetSpentINR,
        netSpentINR,
        estimatedRemainingCoins: deduction.currentBalance,
        exhaustAtEndOfSecond,
        isTicking: false,
        tickPromise: null,
        finalizing: false,
        finalizePromise: null,
        timer: null,
      };

      // Persist active call session strictly via create() (never overwrite historical CallTransaction)
      const initialRate =
        coinsDeducted > 0
          ? Number((initialSplit.netSpentINR / coinsDeducted).toFixed(6))
          : 0;

      try {
        await CallTransaction.create({
          callId: normalizedCallId,
          callerId: resolvedCallerId,
          callerName: resolvedCallerName,
          hostId: hostKey,
          hostName: hostName || "Host",
          callType: session.callType,
          durationSeconds: 1,
          billedSeconds: 1,
          billedMinutes: Number((1 / 60).toFixed(2)),
          billingMode: "per-second",
          coinsDeducted,
          paidCoinsDeducted,
          rewardCoinsDeducted,
          paidNetBilledRupees: initialSplit.paidNetSpentINR,
          rewardNetBilledRupees: initialSplit.rewardNetSpentINR,
          netBilledRupees: initialSplit.netSpentINR,
          totalBilledRupees: initialSplit.netSpentINR,
          effectiveCoinRateINR: initialRate,
          hostEarningsRupees: initialSplit.hostEarningsRupees,
          adminCommissionRupees: initialSplit.adminCommissionRupees,
          rewardsRupees: initialSplit.rewardsRupees,
          gatewayRupees: 0,
          isSettled: false,
          hostCredited: false,
          ledgerCredited: false,
          status: "in-progress",
          serverInstanceId: SERVER_INSTANCE_ID,
          lastHeartbeat: new Date(),
          startTime: new Date(startMs),
          endTime: null,
        });
        io.to("admin").emit("admin:income-updated", {
          type: "call_started",
          callId: normalizedCallId,
          timestamp: new Date().toISOString(),
        });
      } catch (sessPersistErr) {
        console.error("[Session Persistence Error]:", sessPersistErr.message);
        // Settle the deducted 1s call cleanly or release busy state; never run an untracked session
        await releaseHostBusyState(hostKey);
        emitToCaller("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "session_init_failed",
          message: "Unable to initialize call session. Please try again.",
        });
        emitToHost("call:force-disconnect", {
          callId: normalizedCallId,
          reason: "session_init_failed",
          message: "Call session initialization failed.",
        });
        return { started: false, blocked: true, reason: "session_init_failed" };
      }

      // Check if peer hung up or disconnected during startup DB awaits (prevents zombie timers!)
      if (cancelledStartingCalls.has(normalizedCallId)) {
        await finalizeCallSession(session, "cancelled_during_startup", {
          skipFinalDeduction: true,
        });
        return { started: false, blocked: true, reason: "cancelled_during_startup" };
      }

      // Mark host as busy in DB and broadcast
      try {
        if (mongoose.isValidObjectId(hostKey)) {
          await Host.findByIdAndUpdate(hostKey, {
            isBusy: true,
            currentCallWith: resolvedCallerId,
          });
        }
      } catch {}

      io.emit("host:status-changed", {
        userId: hostKey,
        hostId: hostKey,
        online: true,
        isOnline: true,
        isBusy: true,
      });

      const emitCallerRoomEvent = (active, event, payload) => {
        const distinctIds = Array.from(
          new Set([active.resolvedCallerId, active.callerId].filter(Boolean).map(String))
        );
        const callerRooms = distinctIds.map((id) => `user:${id}`);
        if (callerRooms.length === 1) {
          io.to(callerRooms[0]).emit(event, payload);
        } else if (callerRooms.length > 1) {
          const firstTarget = io.to(callerRooms[0]);
          if (typeof firstTarget?.to === "function") {
            let chained = firstTarget;
            for (let i = 1; i < callerRooms.length; i++) {
              chained = chained.to(callerRooms[i]);
            }
            chained.emit(event, payload);
          } else {
            firstTarget.emit(event, payload);
            const primarySocketId = getPrimaryUserSocketId(distinctIds[0]);
            for (let i = 1; i < distinctIds.length; i++) {
              const secondarySocketId = getPrimaryUserSocketId(distinctIds[i]);
              if (secondarySocketId && secondarySocketId !== primarySocketId) {
                io.to(callerRooms[i]).emit(event, payload);
              }
            }
          }
        }
      };

      // 1-Second Precision Per-Second Billing Heartbeat (500ms poller avoids Node timer jitter)
      session.timer = setInterval(() => {
        const active = activeCallSessions.get(normalizedCallId);
        if (!active || active.isTicking || active.finalizing) return;

        const rawElapsedSeconds = Math.floor((Date.now() - active.startTime) / 1000);

        // Exact end-of-paid-second cutoff (prevents 1-second free leak when user started with exact 1 Audio or 2 Video coins)
        if (active.exhaustAtEndOfSecond && rawElapsedSeconds >= active.exhaustAtEndOfSecond) {
          active.isTicking = true;
          const exhaustWork = (async () => {
            try {
              if (active.finalizing) return;
              clearInterval(active.timer);
              active.timer = null;
              deleteSessionMappings(normalizedCallId, active);

              emitCallerRoomEvent(active, "call:force-disconnect", {
                callId: normalizedCallId,
                reason: "insufficient_balance",
                message: "Your coin balance has exhausted.",
                currentBalance: active.estimatedRemainingCoins,
              });
              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
                callId: normalizedCallId,
                reason: "caller_insufficient_balance",
                message: "Caller ran out of coins. Call ended.",
              });

              await finalizeCallSession(active, "insufficient_balance", {
                skipFinalDeduction: true,
                fromTick: true,
              });
            } catch (err) {
              console.error("[Server Per-Second Exhaustion Error]", err);
            } finally {
              active.isTicking = false;
            }
          })();
          active.tickPromise = exhaustWork;
          return;
        }

        const elapsedSeconds = Math.max(1, rawElapsedSeconds);
        if (elapsedSeconds <= active.billedSeconds) return;

        const targetTotalCoins = getCallCoinsForSeconds(active.callTypeKey, elapsedSeconds);
        const deltaCoins = Math.max(0, targetTotalCoins - active.coinsDeducted);

        active.isTicking = true;
        const tickWork = (async () => {
          try {
            if (active.finalizing) return;

            const caller = await resolveCallerUser(active.callerId, active.resolvedCallerId);
            if (!caller) return;

            let dedCoins = 0;
            let dedNetSpentINR = 0;
            let currentBalance = Math.max(0, Number(caller.coinBalance) || 0);
            let insufficientForNextSecond = false;

            if (deltaCoins > 0) {
              // Never strip an unspendable leftover coin with allowPartial: true;
              // require the full deltaCoins needed for the next whole second.
              const ded = await deductUserCoinsAndNetValue(caller._id, deltaCoins, {
                allowPartial: false,
                highPrecision: true,
              });

              if (ded.blocked) {
                clearInterval(active.timer);
                active.timer = null;
                deleteSessionMappings(normalizedCallId, active);

                emitCallerRoomEvent(active, "call:force-disconnect", {
                  callId: normalizedCallId,
                  reason: ded.reason || "account_banned",
                  message: "Your account or wallet is restricted. Call ended.",
                  currentBalance: ded.currentBalance,
                });
                io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
                  callId: normalizedCallId,
                  reason: "caller_restricted",
                  message: "Caller account is restricted. Call ended.",
                });

                await finalizeCallSession(active, ded.reason || "restricted", {
                  skipFinalDeduction: true,
                  fromTick: true,
                });
                return;
              }

              if (ded.insufficientBalance) {
                insufficientForNextSecond = true;
                currentBalance = ded.currentBalance;
              } else if (ded.ok && ded.coinsDeducted > 0) {
                dedCoins = ded.coinsDeducted;
                dedNetSpentINR = ded.netSpentINR || 0;
                active.coinsDeducted += ded.coinsDeducted;
                active.paidCoinsDeducted += ded.paidCoinsDeducted || 0;
                active.rewardCoinsDeducted += ded.rewardCoinsDeducted || 0;
                active.paidNetSpentINR = round6(
                  active.paidNetSpentINR + (ded.paidNetSpentINR || 0)
                );
                active.rewardNetSpentINR = round6(
                  active.rewardNetSpentINR + (ded.rewardNetSpentINR || 0)
                );
                active.netSpentINR = round6(active.paidNetSpentINR + active.rewardNetSpentINR);
                currentBalance = ded.currentBalance;
              }
            } else if (caller.isBanned || caller.isDeleted || caller.isWalletFrozen) {
              const restrictionReason =
                caller.isWalletFrozen && !caller.isBanned && !caller.isDeleted
                  ? "wallet_frozen"
                  : "account_banned";
              clearInterval(active.timer);
              active.timer = null;
              deleteSessionMappings(normalizedCallId, active);

              emitCallerRoomEvent(active, "call:force-disconnect", {
                callId: normalizedCallId,
                reason: restrictionReason,
                message: "Your account or wallet is restricted. Call ended.",
                currentBalance,
              });
              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
                callId: normalizedCallId,
                reason: "caller_restricted",
                message: "Caller account is restricted. Call ended.",
              });

              await finalizeCallSession(active, restrictionReason, {
                skipFinalDeduction: true,
                fromTick: true,
              });
              return;
            }

            active.estimatedRemainingCoins = currentBalance;
            active.lastDbSyncSeconds = elapsedSeconds;

            // Use Math.max(0, ...) so Audio's already-paid 6th/12th/18th second is NEVER cut off early!
            const nextSecCoinsNeeded = Math.max(
              0,
              getCallCoinsForSeconds(active.callTypeKey, elapsedSeconds + 1) -
                active.coinsDeducted
            );
            const exhaustedNow =
              insufficientForNextSecond || currentBalance < nextSecCoinsNeeded;

            const affordableSecs = getMaxSecondsForCoins(
              active.coinsDeducted,
              active.callTypeKey
            );
            active.billedSeconds = Math.min(elapsedSeconds, Math.max(1, affordableSecs));
            active.minuteIndex = Math.max(1, Math.ceil(active.billedSeconds / 60));

            const liveSplit = calculateCombinedCallSplit({
              paidNetSpentINR: round2(active.paidNetSpentINR),
              rewardNetSpentINR: round2(active.rewardNetSpentINR),
            });
            const liveRemSeconds = getMaxSecondsForCoins(
              currentBalance,
              active.callTypeKey
            );

            emitCallerRoomEvent(active, "call:balance-updated", {
              callId: normalizedCallId,
              billingMode: "per-second",
              serverStartTime: active.startTime,
              currentBalance,
              elapsedSeconds: active.billedSeconds,
              billedSeconds: active.billedSeconds,
              remainingSeconds: liveRemSeconds,
              minuteIndex: active.minuteIndex,
              coinsDeducted: dedCoins,
              totalDeducted: active.coinsDeducted,
              minuteNetINR: round2(dedNetSpentINR),
              totalNetSpentINR: round2(active.netSpentINR),
              paidNetSpentINR: round2(active.paidNetSpentINR),
              rewardNetSpentINR: round2(active.rewardNetSpentINR),
              hostEarningsRupees: liveSplit.hostEarningsRupees,
              adminCommissionRupees: liveSplit.adminCommissionRupees,
              rewardsRupees: liveSplit.rewardsRupees,
            });

            io.to(`user:${active.hostId}`).emit("call:earnings-updated", {
              callId: normalizedCallId,
              serverStartTime: active.startTime,
              elapsedSeconds: active.billedSeconds,
              billedSeconds: active.billedSeconds,
              hostEarningsRupees: liveSplit.hostEarningsRupees,
              coinsDeducted: active.coinsDeducted,
            });

            if (exhaustedNow) {
              console.log(
                `[Server Per-Second Billing] Caller ${active.callerId} exhausted balance at ${active.billedSeconds}s (${active.coinsDeducted} coins). Forcing disconnect.`
              );

              clearInterval(active.timer);
              active.timer = null;
              deleteSessionMappings(normalizedCallId, active);

              emitCallerRoomEvent(active, "call:force-disconnect", {
                callId: normalizedCallId,
                reason: "insufficient_balance",
                message: "Your coin balance has exhausted.",
                currentBalance,
              });
              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
                callId: normalizedCallId,
                reason: "caller_insufficient_balance",
                message: "Caller ran out of coins. Call ended.",
              });

              await finalizeCallSession(active, "insufficient_balance", {
                skipFinalDeduction: true,
                fromTick: true,
              });
              return;
            }

            const liveRate =
              active.coinsDeducted > 0
                ? Number((liveSplit.netSpentINR / active.coinsDeducted).toFixed(6))
                : 0;

            // Await DB heartbeat write inside tickPromise so finalizeCallSession never races with stale DB values
            await CallTransaction.updateOne(
              { callId: normalizedCallId, isSettled: { $ne: true } },
              {
                $set: {
                  callerId: String(caller._id),
                  lastHeartbeat: new Date(),
                  durationSeconds: active.billedSeconds,
                  billedSeconds: active.billedSeconds,
                  billedMinutes: Number((active.billedSeconds / 60).toFixed(2)),
                  coinsDeducted: active.coinsDeducted,
                  paidCoinsDeducted: active.paidCoinsDeducted,
                  rewardCoinsDeducted: active.rewardCoinsDeducted,
                  paidNetBilledRupees: liveSplit.paidNetSpentINR,
                  rewardNetBilledRupees: liveSplit.rewardNetSpentINR,
                  netBilledRupees: liveSplit.netSpentINR,
                  totalBilledRupees: liveSplit.netSpentINR,
                  effectiveCoinRateINR: liveRate,
                  hostEarningsRupees: liveSplit.hostEarningsRupees,
                  adminCommissionRupees: liveSplit.adminCommissionRupees,
                  rewardsRupees: liveSplit.rewardsRupees,
                  gatewayRupees: 0,
                },
              }
            ).catch((upErr) => console.warn("[Heartbeat Mongo Update Error]:", upErr.message));

            if (active.billedSeconds % 3 === 0) {
              io.to("admin").emit("admin:income-updated", {
                type: "call_tick",
                callId: normalizedCallId,
                billedSeconds: active.billedSeconds,
                netBilledRupees: liveSplit.netSpentINR,
                hostEarningsRupees: liveSplit.hostEarningsRupees,
                adminCommissionRupees: liveSplit.adminCommissionRupees,
                rewardsRupees: liveSplit.rewardsRupees,
                timestamp: new Date().toISOString(),
              });
            }
          } catch (err) {
            console.error("[Server Per-Second Heartbeat Error]", err);
          } finally {
            active.isTicking = false;
          }
        })();

        active.tickPromise = tickWork;
      }, 500);

      activeCallSessions.set(normalizedCallId, session);
      userActiveCalls.set(socketCallerId, normalizedCallId);
      userActiveCalls.set(resolvedCallerId, normalizedCallId);
      userActiveCalls.set(hostKey, normalizedCallId);

      return { started: true, alreadyActive: false };
    })().finally(() => {
      startingCallSessions.delete(normalizedCallId);
      cancelledStartingCalls.delete(normalizedCallId);
      if (userStartingCalls.get(hostKey) === normalizedCallId) {
        userStartingCalls.delete(hostKey);
      }
      if (userStartingCalls.get(initialCallerKey) === normalizedCallId) {
        userStartingCalls.delete(initialCallerKey);
      }
      if (
        lockedResolvedCallerId &&
        userStartingCalls.get(lockedResolvedCallerId) === normalizedCallId
      ) {
        userStartingCalls.delete(lockedResolvedCallerId);
      }
    });

    startingCallSessions.set(normalizedCallId, startPromise);
    return startPromise;
  };

  io.on("connection", (socket) => {
    connectedSockets.set(socket.id, socket);

    // Immediately join verified admin sockets to the "admin" room so live call & payout
    // updates stream right away without waiting for a separate register event.
    const initialAuth = getSocketAuth(socket);
    if (initialAuth.authenticated && initialAuth.role === "admin") {
      socket.join("admin");
    }

    // Register user presence (identity strictly locked to DB-verified JWT)
    socket.on("register", async (userData) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "register", 15, 10000)) return;

      const verifiedUserId = auth.userId;
      const verifiedRole = auth.role;
      const { name, avatar, online, isOnline, servicePreference, serviceType } = userData || {};

      const hasExplicitOnline = online !== undefined || isOnline !== undefined;
      const hasExplicitService =
        servicePreference !== undefined || serviceType !== undefined;

      let normOnline = hasExplicitOnline
        ? online !== undefined
          ? parseStrictBoolean(online, false)
          : parseStrictBoolean(isOnline, false)
        : verifiedRole !== "host";
      let serviceFields = normalizeSocketServiceFields(servicePreference, serviceType);
      let existingHost = null;

      // Always verify active Host DB status so suspended/deleted hosts can NEVER go online
      if (verifiedRole === "host") {
        try {
          existingHost = await findHostByIdentifier(verifiedUserId);
          if (!existingHost || existingHost.isDeleted || existingHost.status !== "active") {
            socket.emit("auth:error", {
              event: "register",
              message: "Host account is currently suspended or deactivated.",
            });
            return;
          }
          if (!hasExplicitOnline) {
            normOnline = Boolean(existingHost.isOnline || existingHost.online);
          }
          if (!hasExplicitService) {
            serviceFields = normalizeSocketServiceFields(
              existingHost.servicePreference,
              existingHost.serviceType
            );
          }
        } catch (lookupErr) {
          console.warn("[Host Register DB Lookup Error]", lookupErr.message);
          return;
        }
      }

      const userRecord = {
        userId: verifiedUserId,
        hostId: verifiedUserId,
        socketId: socket.id,
        role: verifiedRole,
        name: String(existingHost?.name || name || "User").slice(0, 80),
        avatar:
          verifiedRole === "host"
            ? sanitizeBroadcastAvatar(
                avatar !== undefined && avatar !== null && String(avatar).trim() !== ""
                  ? avatar
                  : existingHost?.avatar || existingHost?.image || ""
              )
            : DEFAULT_CLIENT_AVATAR,
        online: normOnline,
        isOnline: normOnline,
        isBusy: userActiveCalls.has(verifiedUserId),
        servicePreference: serviceFields.servicePreference,
        serviceType: serviceFields.serviceType,
      };

      addUserSocket(verifiedUserId, socket.id);
      socketUsers.set(socket.id, userRecord);

      // Join individual user room for targeted notifications
      socket.join(`user:${verifiedUserId}`);
      if (verifiedRole === "admin") {
        socket.join("admin");
      }

      console.log(
        `[Socket Registered] User ${verifiedUserId} (${verifiedRole}) mapped to socket ${socket.id}`
      );

      // Broadcast host status updates only for verified active host accounts
      if (verifiedRole === "host") {
        try {
          const updatePayload = {};
          if (hasExplicitOnline) {
            updatePayload.isOnline = normOnline;
            updatePayload.online = normOnline;
            if (normOnline) {
              updatePayload.lastOnlineAt = new Date();
            }
          }
          if (hasExplicitService) {
            updatePayload.servicePreference = serviceFields.servicePreference;
            updatePayload.serviceType = serviceFields.serviceType;
          }
          if (Object.keys(updatePayload).length > 0 && existingHost?._id) {
            await Host.findByIdAndUpdate(existingHost._id, updatePayload);
          }
        } catch (dbErr) {
          console.warn("[Host Register DB Update Error]", dbErr.message);
        }

        io.emit("host:status-changed", userRecord);
      }
    });

    // Caller: Initiate WebRTC Call with SDP Offer (Pre-Ring Auth, Coin & Uniqueness Gate)
    socket.on("call:initiate", async (data) => {
      const { toHostId, callerId, callerName, callType, offer, callId } = data || {};
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || (auth.role !== "client" && auth.role !== "admin")) {
        socket.emit("call:unavailable", {
          reason: "Authentication required to place calls.",
          code: "AUTH_REQUIRED",
          hostId: toHostId ? String(toHostId) : undefined,
        });
        return;
      }

      if (isSocketRateLimited(socket, "call:initiate", 20, 10000)) {
        socket.emit("call:unavailable", {
          reason: "Too many call attempts. Please wait a moment.",
          code: "RATE_LIMITED",
          hostId: toHostId ? String(toHostId) : undefined,
        });
        return;
      }

      if (offer !== undefined && offer !== null) {
        if (!isValidSignalingObject(offer, MAX_SDP_PAYLOAD_BYTES)) {
          socket.emit("call:unavailable", {
            reason: "Invalid or oversized call signaling payload.",
            hostId: toHostId ? String(toHostId) : undefined,
          });
          return;
        }
      }

      const verifiedCallerId = auth.role === "client" ? auth.userId : callerId || auth.userId;
      if (!toHostId || !verifiedCallerId) return;

      console.log(`[Call Initiate] From ${verifiedCallerId} to host ${toHostId} (${callType})`);

      const isVideo = ["video", "videocall"].includes(String(callType || "").trim().toLowerCase());
      const minStartCoins = getMinCoinsToStartCall(isVideo ? "video" : "voice");

      let callerDoc = null;
      try {
        callerDoc = await resolveCallerUser(verifiedCallerId, verifiedCallerId);
      } catch {}

      if (callerDoc && (callerDoc.isBanned || callerDoc.isDeleted || callerDoc.isWalletFrozen)) {
        const isFrozen = Boolean(
          callerDoc.isWalletFrozen && !callerDoc.isBanned && !callerDoc.isDeleted
        );
        socket.emit("call:unavailable", {
          reason: isFrozen
            ? "Your wallet is temporarily frozen by moderation. Please contact support."
            : "Your account is restricted and cannot initiate calls.",
          code: isFrozen ? "WALLET_FROZEN" : "ACCOUNT_RESTRICTED",
          hostId: String(toHostId),
        });
        return;
      }

      if (!callerDoc || (Number(callerDoc.coinBalance) || 0) < minStartCoins) {
        socket.emit("call:unavailable", {
          reason: "Insufficient coin balance to start this call.",
          code: "INSUFFICIENT_BALANCE",
          hostId: String(toHostId),
        });
        return;
      }

      // Verify host is active, online, compatible, and not busy in database
      let hostDoc = null;
      try {
        hostDoc = await findHostByIdentifier(toHostId);
      } catch {}

      if (!hostDoc || hostDoc.isDeleted || hostDoc.status !== "active") {
        socket.emit("call:unavailable", {
          reason: "This host is currently unavailable or inactive.",
          hostId: String(toHostId),
        });
        return;
      }

      if (!(hostDoc.isOnline || hostDoc.online)) {
        socket.emit("call:unavailable", {
          reason: "Host is currently offline or in DND mode.",
          hostId: String(toHostId),
        });
        return;
      }

      if (!isHostCompatibleWithCallType(hostDoc, callType)) {
        socket.emit("call:unavailable", {
          reason: "Host is not accepting this call type right now.",
          hostId: String(toHostId),
        });
        return;
      }

      const hostIdStr = String(hostDoc._id);
      if (
        hostDoc.isBusy ||
        userActiveCalls.has(hostIdStr) ||
        userStartingCalls.has(hostIdStr) ||
        hasAcceptedPendingCallForHost(hostIdStr)
      ) {
        socket.emit("call:unavailable", {
          reason: "Host is currently on another call (Line Busy).",
          code: "HOST_BUSY",
          hostId: String(toHostId),
        });
        return;
      }

      const hostBlockDoc = await Host.findById(hostDoc._id)
        .select("+blockedUserIds")
        .lean()
        .catch(() => null);
      const blockedList = Array.isArray(hostBlockDoc?.blockedUserIds)
        ? hostBlockDoc.blockedUserIds.map(String)
        : [];
      if (
        blockedList.includes(String(callerDoc._id)) ||
        blockedList.includes(String(verifiedCallerId))
      ) {
        socket.emit("call:unavailable", {
          reason: "This host is currently unavailable.",
          hostId: String(toHostId),
        });
        return;
      }

      const callerIdStr = String(callerDoc._id);
      if (
        userActiveCalls.has(callerIdStr) ||
        userStartingCalls.has(callerIdStr) ||
        hasAcceptedPendingCallForCaller(callerIdStr)
      ) {
        socket.emit("call:unavailable", {
          reason: "You already have an active call in progress.",
          hostId: String(toHostId),
        });
        return;
      }

      const targetSocketId =
        getPrimaryUserSocketId(hostIdStr) || getPrimaryUserSocketId(String(toHostId));
      if (!targetSocketId) {
        socket.emit("call:unavailable", {
          reason: "Host is currently offline or unreachable.",
          hostId: String(toHostId),
        });
        return;
      }

      const resolvedCallId =
        typeof callId === "string" && callId.trim()
          ? callId.trim().slice(0, 128)
          : `call_${crypto.randomUUID()}`;

      // Reject duplicate/replayed callIds across pending, active, starting, and historical MongoDB records
      if (
        pendingCalls.has(resolvedCallId) ||
        activeCallSessions.has(resolvedCallId) ||
        startingCallSessions.has(resolvedCallId)
      ) {
        socket.emit("call:unavailable", {
          reason: "Call session ID is already in use. Please try again.",
          code: "DUPLICATE_CALL_ID",
          hostId: String(toHostId),
        });
        return;
      }

      const historicCollision = await CallTransaction.exists({
        callId: resolvedCallId,
      }).catch(() => null);
      if (historicCollision) {
        socket.emit("call:unavailable", {
          reason: "Call session ID already exists. Please try again.",
          code: "DUPLICATE_CALL_ID",
          hostId: String(toHostId),
        });
        return;
      }

      const effectiveCallerName = callerDoc.nickname || callerDoc.name || callerName || "Client";
      // Privacy enforcement: NEVER forward a client's personal/Google avatar to hosts.
      const safeCallerAvatar = DEFAULT_CLIENT_AVATAR;
      const normalizedCallType = isVideo ? "video" : "audio";

      pendingCalls.set(resolvedCallId, {
        callId: resolvedCallId,
        callerId: callerIdStr,
        callerName: effectiveCallerName,
        callerSocketId: socket.id,
        hostId: hostIdStr,
        hostName: hostDoc.name,
        hostSocketId: targetSocketId,
        callType: normalizedCallType,
        state: "ringing",
        createdAt: Date.now(),
      });

      io.to(targetSocketId).emit("call:incoming", {
        callId: resolvedCallId,
        callerId: callerIdStr,
        callerName: effectiveCallerName,
        callerAvatar: safeCallerAvatar,
        callType: normalizedCallType,
        offer,
      });
    });

    // Host: Accept Call with SDP Answer
    // Strictly requires an existing `pendingCall` in `state === "ringing"` owned by this host.
    socket.on("call:accept", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || (auth.role !== "host" && auth.role !== "admin")) return;
      if (isSocketRateLimited(socket, "call:accept", 15, 10000)) return;

      const {
        hostId,
        answer,
        callId,
        waitForMediaConnected = false,
      } = data || {};

      if (answer !== undefined && answer !== null) {
        if (!isValidSignalingObject(answer, MAX_SDP_PAYLOAD_BYTES)) {
          return;
        }
      }

      const pendingKey = callId ? String(callId).trim() : "";
      if (!pendingKey) return;

      // Reject if already active or starting (prevents zombie mediaTimeout after media connected)
      if (activeCallSessions.has(pendingKey) || startingCallSessions.has(pendingKey)) {
        return;
      }

      const pendingCall = pendingCalls.get(pendingKey);
      // CRITICAL SECURITY GATE (B-CRIT-01): Reject unsolicited call:accept without an active ringing pendingCall!
      if (!pendingCall || pendingCall.state !== "ringing") {
        return;
      }

      const verifiedHostId = auth.role === "host" ? auth.userId : hostId || auth.userId;
      if (!verifiedHostId) return;

      let hostDoc = null;
      try {
        hostDoc = await findHostByIdentifier(verifiedHostId);
      } catch {}

      if (!hostDoc || hostDoc.isDeleted || hostDoc.status !== "active") {
        return;
      }

      const hostIdStr = String(hostDoc._id);
      if (auth.role === "host" && pendingCall.hostId !== hostIdStr) {
        return;
      }

      // Enforce exclusive concurrency before accepting
      if (
        userActiveCalls.has(hostIdStr) ||
        userStartingCalls.has(hostIdStr) ||
        hasAcceptedPendingCallForHost(hostIdStr, pendingKey)
      ) {
        socket.emit("call:force-disconnect", {
          callId: pendingKey,
          reason: "host_busy",
          message: "You are already on another active call.",
        });
        return;
      }

      // Always derive callerId, callType, hostName, hostAvatar from server state (never client payload)
      const effectiveCallerId = pendingCall.callerId;
      const effectiveCallType = pendingCall.callType;
      const effectiveCallerName = pendingCall.callerName || "Client";
      const effectiveHostName = hostDoc.name || pendingCall.hostName || "Host";
      const safeHostAvatar = sanitizeSocketAvatarUrl(hostDoc.avatar || hostDoc.image);
      const resolvedCallId = pendingCall.callId;
      const callerSocketId =
        pendingCall.callerSocketId || getPrimaryUserSocketId(effectiveCallerId) || null;

      if (
        userActiveCalls.has(effectiveCallerId) ||
        userStartingCalls.has(effectiveCallerId) ||
        hasAcceptedPendingCallForCaller(effectiveCallerId, pendingKey)
      ) {
        clearPendingCall(resolvedCallId);
        socket.emit("call:ended", {
          callId: resolvedCallId,
          reason: "caller_busy",
        });
        return;
      }

      const deferBilling = parseStrictBoolean(waitForMediaConnected, false);

      console.log(
        `[Call Accept] Host ${hostDoc._id} accepting call ${resolvedCallId} from ${effectiveCallerId} (waitForMediaConnected=${deferBilling})`
      );

      if (deferBilling) {
        const callTypeKey = effectiveCallType === "video" ? "video" : "voice";
        const minCoins = getMinCoinsToStartCall(callTypeKey);
        const callerUser = await resolveCallerUser(effectiveCallerId, effectiveCallerId);

        if (
          !callerUser ||
          callerUser.isBanned ||
          callerUser.isDeleted ||
          callerUser.isWalletFrozen ||
          (Number(callerUser.coinBalance) || 0) < minCoins
        ) {
          clearPendingCall(resolvedCallId);
          const blockedReason =
            !callerUser || (Number(callerUser.coinBalance) || 0) < minCoins
              ? "insufficient_balance"
              : callerUser.isBanned || callerUser.isDeleted
              ? "account_banned"
              : "wallet_frozen";
          const targetCallerSock = callerSocketId || getPrimaryUserSocketId(effectiveCallerId);
          const callerPayload = {
            callId: resolvedCallId,
            reason: blockedReason,
            message:
              blockedReason === "insufficient_balance"
                ? "Insufficient coin balance to start this call."
                : "Your account or wallet is restricted.",
            currentBalance: callerUser?.coinBalance ?? 0,
          };
          if (targetCallerSock) {
            io.to(targetCallerSock).emit("call:force-disconnect", callerPayload);
          } else {
            io.to(`user:${effectiveCallerId}`).emit("call:force-disconnect", callerPayload);
          }
          socket.emit("call:force-disconnect", {
            callId: resolvedCallId,
            reason:
              blockedReason === "insufficient_balance"
                ? "caller_insufficient_balance"
                : "caller_restricted",
            message: "Caller cannot proceed with this call.",
          });
          return;
        }

        // Re-check pendingCall wasn't cancelled while awaiting callerUser
        if (!pendingCalls.has(resolvedCallId)) {
          return;
        }

        // Mark host busy while WebRTC ICE connects so no third party interrupts handshake
        try {
          await Host.findByIdAndUpdate(hostDoc._id, {
            isBusy: true,
            currentCallWith: String(callerUser._id),
          });
        } catch {}
        io.emit("host:status-changed", {
          userId: hostIdStr,
          hostId: hostIdStr,
          online: true,
          isOnline: true,
          isBusy: true,
        });

        if (pendingCall.mediaTimeout) {
          clearTimeout(pendingCall.mediaTimeout);
        }

        const timeoutMs = getMediaConnectTimeoutMs();
        const mediaTimeout = setTimeout(() => {
          const currentPending = pendingCalls.get(resolvedCallId);
          if (
            !currentPending ||
            currentPending.state !== "accepted_awaiting_media" ||
            activeCallSessions.has(resolvedCallId) ||
            startingCallSessions.has(resolvedCallId)
          ) {
            return;
          }
          pendingCalls.delete(resolvedCallId);
          releaseHostBusyState(currentPending.hostId);

          const cSock =
            currentPending.callerSocketId || getPrimaryUserSocketId(currentPending.callerId);
          const timeoutCallerPayload = {
            callId: resolvedCallId,
            code: "MEDIA_CONNECT_TIMEOUT",
            reason: "Call connection timed out before media connected. Zero coins were charged.",
            hostId: String(currentPending.hostId),
          };
          if (cSock) {
            io.to(cSock).emit("call:unavailable", timeoutCallerPayload);
          } else {
            io.to(`user:${currentPending.callerId}`).emit("call:unavailable", timeoutCallerPayload);
          }

          const hSock =
            currentPending.hostSocketId || getPrimaryUserSocketId(currentPending.hostId);
          if (hSock) {
            io.to(hSock).emit("call:ended", {
              callId: resolvedCallId,
              reason: "media_connect_timeout",
            });
          } else {
            io.to(`user:${currentPending.hostId}`).emit("call:ended", {
              callId: resolvedCallId,
              reason: "media_connect_timeout",
            });
          }
        }, timeoutMs);

        pendingCalls.set(resolvedCallId, {
          ...pendingCall,
          callerId: String(callerUser._id),
          callerName: effectiveCallerName || callerUser.nickname || "Client",
          callerSocketId,
          hostId: hostIdStr,
          hostName: effectiveHostName,
          hostSocketId: socket.id,
          callType: effectiveCallType,
          state: "accepted_awaiting_media",
          acceptedAt: Date.now(),
          mediaTimeout,
        });

        const acceptedPayload = {
          callId: resolvedCallId,
          hostId: hostIdStr,
          hostName: effectiveHostName,
          hostAvatar: safeHostAvatar,
          answer,
          callType: effectiveCallType,
          awaitingMedia: true,
          billingMode: "per-second",
        };
        const targetSocketId = callerSocketId || getPrimaryUserSocketId(effectiveCallerId);
        if (targetSocketId) {
          io.to(targetSocketId).emit("call:accepted", acceptedPayload);
        } else {
          io.to(`user:${effectiveCallerId}`).emit("call:accepted", acceptedPayload);
        }
        return;
      }

      // Immediate start mode (used when waitForMediaConnected=false after valid call:initiate)
      clearPendingCall(resolvedCallId);

      const sessionStart = await startAuthoritativeCallSession({
        callId: resolvedCallId,
        callerId: effectiveCallerId,
        hostId: hostIdStr,
        callType: effectiveCallType,
        callerName: effectiveCallerName,
        hostName: effectiveHostName,
        callerSocket: null,
        callerSocketId,
        hostSocket: socket,
        hostSocketId: socket.id,
      });

      if (!sessionStart?.started) {
        return;
      }

      if (sessionStart.alreadyActive) {
        try {
          await Host.findByIdAndUpdate(hostDoc._id, {
            isBusy: true,
            currentCallWith: String(effectiveCallerId),
          });
        } catch {}

        io.emit("host:status-changed", {
          userId: hostIdStr,
          hostId: hostIdStr,
          online: true,
          isOnline: true,
          isBusy: true,
        });
      }

      const activeSess = activeCallSessions.get(resolvedCallId);
      const acceptedPayload = {
        callId: resolvedCallId,
        hostId: hostIdStr,
        hostName: effectiveHostName,
        hostAvatar: safeHostAvatar,
        answer,
        callType: effectiveCallType,
        awaitingMedia: false,
        serverStartTime: activeSess?.startTime || Date.now(),
        billingMode: "per-second",
      };

      const targetSocketId = callerSocketId || getPrimaryUserSocketId(effectiveCallerId);
      if (targetSocketId) {
        io.to(targetSocketId).emit("call:accepted", acceptedPayload);
      } else {
        io.to(`user:${effectiveCallerId}`).emit("call:accepted", acceptedPayload);
      }
    });

    // Participant signals WebRTC ICE/media has actually connected -> begin 1-second billing NOW
    socket.on("call:media-connected", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "call:media-connected", 15, 10000)) return;

      const { callId } = data || {};
      if (!callId) return;
      const normCallId = String(callId).trim();

      if (activeCallSessions.has(normCallId) || startingCallSessions.has(normCallId)) {
        return;
      }

      const pendingCall = pendingCalls.get(normCallId);
      // Strict state gate (B-CRIT-05): ignore premature media-connected before host actually accepted!
      if (!pendingCall || pendingCall.state !== "accepted_awaiting_media") {
        return;
      }

      const isParticipant =
        auth.role === "admin" ||
        auth.userId === pendingCall.callerId ||
        auth.userId === pendingCall.hostId;
      if (!isParticipant) return;

      clearPendingCall(normCallId, { releaseBusyIfAccepted: false });

      const hostSockId =
        pendingCall.hostSocketId || getPrimaryUserSocketId(pendingCall.hostId) || null;
      const hostSockObj = hostSockId ? connectedSockets.get(hostSockId) || null : null;

      const sessionStart = await startAuthoritativeCallSession({
        callId: normCallId,
        callerId: pendingCall.callerId,
        hostId: pendingCall.hostId,
        callType: pendingCall.callType,
        callerName: pendingCall.callerName,
        hostName: pendingCall.hostName,
        callerSocket: auth.userId === pendingCall.callerId ? socket : null,
        callerSocketId: pendingCall.callerSocketId || getPrimaryUserSocketId(pendingCall.callerId),
        hostSocket: auth.userId === pendingCall.hostId ? socket : hostSockObj,
        hostSocketId: auth.userId === pendingCall.hostId ? socket.id : hostSockId,
      });

      if (!sessionStart?.started) {
        await releaseHostBusyState(pendingCall.hostId);
      }
    });

    // =========================================================================
    // SERVER-AUTHORITATIVE CALL SESSION (Strictly gated on host-accepted pendingCall)
    // =========================================================================
    socket.on("call:start-session", async (sessionData) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "call:start-session", 15, 10000)) return;

      const { callId, callerId, hostId, callType, callerName, hostName } = sessionData || {};
      if (!callId || !hostId) return;

      const normCallId = String(callId).trim();
      if (activeCallSessions.has(normCallId) || startingCallSessions.has(normCallId)) {
        return;
      }

      // CRITICAL SECURITY GATE (B-CRIT-02):
      // Clients and hosts may ONLY start a session for a call the Host has explicitly accepted.
      if (auth.role === "client" || auth.role === "host") {
        const pendingMatch = pendingCalls.get(normCallId);
        if (!pendingMatch || pendingMatch.state !== "accepted_awaiting_media") {
          return;
        }

        if (auth.role === "client" && pendingMatch.callerId !== auth.userId) {
          return;
        }
        if (auth.role === "host" && pendingMatch.hostId !== auth.userId) {
          return;
        }

        clearPendingCall(normCallId, { releaseBusyIfAccepted: false });

        const hostSockId =
          pendingMatch.hostSocketId || getPrimaryUserSocketId(pendingMatch.hostId) || null;
        const hostSockObj = hostSockId ? connectedSockets.get(hostSockId) || null : null;

        const sessionStart = await startAuthoritativeCallSession({
          callId: normCallId,
          callerId: pendingMatch.callerId,
          hostId: pendingMatch.hostId,
          callType: pendingMatch.callType,
          callerName: pendingMatch.callerName,
          hostName: pendingMatch.hostName,
          callerSocket: auth.role === "client" ? socket : null,
          callerSocketId:
            pendingMatch.callerSocketId || getPrimaryUserSocketId(pendingMatch.callerId),
          hostSocket: auth.role === "host" ? socket : hostSockObj,
          hostSocketId: auth.role === "host" ? socket.id : hostSockId,
        });

        if (!sessionStart?.started) {
          await releaseHostBusyState(pendingMatch.hostId);
        }
        return;
      }

      if (auth.role === "admin") {
        if (!callerId) return;
        const targetHostDoc = await findHostByIdentifier(hostId).catch(() => null);
        if (!targetHostDoc || targetHostDoc.isDeleted || targetHostDoc.status !== "active") {
          return;
        }
        await startAuthoritativeCallSession({
          callId: normCallId,
          callerId,
          hostId: String(targetHostDoc._id),
          callType,
          callerName,
          hostName: hostName || targetHostDoc.name,
          callerSocket: socket,
        });
      }
    });

    // Host / Caller: Reject Call (Strictly requires an existing matching pendingCall!)
    socket.on("call:reject", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "call:reject", 20, 10000)) return;

      const { toCallerId, reason, callId } = data || {};
      let pendingCall = null;

      if (callId && pendingCalls.has(String(callId))) {
        const candidate = pendingCalls.get(String(callId));
        if (
          auth.role === "admin" ||
          auth.userId === candidate.hostId ||
          auth.userId === candidate.callerId
        ) {
          pendingCall = candidate;
          clearPendingCall(String(callId), { releaseBusyIfAccepted: true });
        } else {
          return;
        }
      } else if (toCallerId) {
        for (const [pId, candidate] of pendingCalls.entries()) {
          if (
            candidate &&
            candidate.callerId === String(toCallerId) &&
            (auth.role === "admin" ||
              auth.userId === candidate.hostId ||
              auth.userId === candidate.callerId)
          ) {
            pendingCall = candidate;
            clearPendingCall(pId, { releaseBusyIfAccepted: true });
            break;
          }
        }
      }

      // SECURITY GATE (B-HIGH-12): Never emit call:rejected if no matching pendingCall existed!
      if (!pendingCall) return;

      const resolvedTargetId =
        auth.userId === pendingCall.callerId ? pendingCall.hostId : pendingCall.callerId;
      const targetSocketId =
        (resolvedTargetId === pendingCall.callerId
          ? pendingCall.callerSocketId
          : pendingCall.hostSocketId) || getPrimaryUserSocketId(resolvedTargetId);

      const rejectPayload = {
        reason: String(reason || "Call rejected").slice(0, 200),
        callId: pendingCall.callId,
        from: auth.userId,
      };
      if (targetSocketId) {
        io.to(targetSocketId).emit("call:rejected", rejectPayload);
      } else {
        io.to(`user:${resolvedTargetId}`).emit("call:rejected", rejectPayload);
      }
    });

    // WebRTC: ICE Candidate Relay (Peer-verified, rate-limited, size-capped)
    socket.on("webrtc:ice-candidate", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "webrtc:ice-candidate", 120, 10000)) return;

      const { to, candidate, callId } = data || {};
      if (!to || !candidate) return;
      if (!isValidSignalingObject(candidate, MAX_ICE_CANDIDATE_BYTES)) return;

      const targetId = String(to);
      if (auth.role !== "admin" && !areCallPeers(auth.userId, targetId, callId)) {
        return;
      }

      const targetSocketId = getPrimaryUserSocketId(targetId);
      const payload = {
        candidate,
        callId: callId ? String(callId) : null,
        from: auth.userId,
      };
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:ice-candidate", payload);
      } else {
        io.to(`user:${targetId}`).emit("webrtc:ice-candidate", payload);
      }
    });

    // WebRTC: ICE-Restart / Renegotiation Offer Relay (Peer-verified, rate-limited, size-capped)
    socket.on("webrtc:renegotiate-offer", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "webrtc:renegotiate", 15, 10000)) return;

      const { to, offer, callId, iceRestart = true } = data || {};
      if (!to || !offer) return;
      if (!isValidSignalingObject(offer, MAX_SDP_PAYLOAD_BYTES)) return;

      const targetId = String(to);
      if (auth.role !== "admin" && !areCallPeers(auth.userId, targetId, callId)) {
        return;
      }

      const payload = {
        offer,
        callId: callId ? String(callId) : null,
        from: auth.userId,
        iceRestart: Boolean(iceRestart),
      };
      const targetSocketId = getPrimaryUserSocketId(targetId);
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:renegotiate-offer", payload);
      } else {
        io.to(`user:${targetId}`).emit("webrtc:renegotiate-offer", payload);
      }
    });

    // WebRTC: ICE-Restart / Renegotiation Answer Relay (Peer-verified, rate-limited, size-capped)
    socket.on("webrtc:renegotiate-answer", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "webrtc:renegotiate", 15, 10000)) return;

      const { to, answer, callId } = data || {};
      if (!to || !answer) return;
      if (!isValidSignalingObject(answer, MAX_SDP_PAYLOAD_BYTES)) return;

      const targetId = String(to);
      if (auth.role !== "admin" && !areCallPeers(auth.userId, targetId, callId)) {
        return;
      }

      const payload = {
        answer,
        callId: callId ? String(callId) : null,
        from: auth.userId,
      };
      const targetSocketId = getPrimaryUserSocketId(targetId);
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:renegotiate-answer", payload);
      } else {
        io.to(`user:${targetId}`).emit("webrtc:renegotiate-answer", payload);
      }
    });

    // Call End Notification (Graceful termination — handles active, starting, and pending calls)
    socket.on("call:end", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket, "call:end", 20, 10000)) return;

      const { to, callId } = data || {};
      const verifiedUserId = auth.userId;

      const activeCallId =
        (callId && activeCallSessions.has(String(callId)) ? String(callId) : null) ||
        (callId && startingCallSessions.has(String(callId)) ? String(callId) : null) ||
        userActiveCalls.get(verifiedUserId) ||
        userStartingCalls.get(verifiedUserId) ||
        (auth.role === "admin" && to ? userActiveCalls.get(String(to)) : null) ||
        (callId ? String(callId) : null);

      // Handle call:end arriving mid-startup before activeCallSessions is populated (prevents zombie timer!)
      if (activeCallId && startingCallSessions.has(activeCallId) && !activeCallSessions.has(activeCallId)) {
        cancelledStartingCalls.add(activeCallId);
        await startingCallSessions.get(activeCallId)?.catch?.(() => {});
        const maybeStarted = activeCallSessions.get(activeCallId);
        if (maybeStarted) {
          deleteSessionMappings(activeCallId, maybeStarted);
          await finalizeCallSession(maybeStarted, "user_ended");
        }
        return;
      }

      const session = activeCallId ? activeCallSessions.get(activeCallId) : null;
      if (session) {
        const isParticipant =
          auth.role === "admin" ||
          verifiedUserId === session.callerId ||
          verifiedUserId === session.resolvedCallerId ||
          verifiedUserId === session.hostId;
        if (!isParticipant) return;

        const allowedPeers = new Set(
          [session.callerId, session.resolvedCallerId, session.hostId].filter(Boolean)
        );
        const peerTarget =
          to && (auth.role === "admin" || allowedPeers.has(String(to)))
            ? String(to)
            : verifiedUserId === session.hostId
            ? session.resolvedCallerId || session.callerId
            : session.hostId;
        const targetSocketId =
          (peerTarget === session.hostId ? session.hostSocketId : session.callerSocketId) ||
          (peerTarget ? getPrimaryUserSocketId(peerTarget) : null);
        if (targetSocketId) {
          io.to(targetSocketId).emit("call:ended", {
            callId: activeCallId,
            reason: "ended",
          });
        } else if (peerTarget) {
          io.to(`user:${peerTarget}`).emit("call:ended", {
            callId: activeCallId,
            reason: "ended",
          });
        }

        deleteSessionMappings(activeCallId, session);
        await finalizeCallSession(session, "user_ended");
        return;
      }

      const pendingCall = activeCallId ? pendingCalls.get(activeCallId) : null;
      if (pendingCall) {
        const isPendingParticipant =
          auth.role === "admin" ||
          verifiedUserId === pendingCall.callerId ||
          verifiedUserId === pendingCall.hostId;
        if (!isPendingParticipant) return;

        clearPendingCall(activeCallId, { releaseBusyIfAccepted: true });
        const peerTarget =
          verifiedUserId === pendingCall.hostId ? pendingCall.callerId : pendingCall.hostId;
        const targetSocketId =
          (peerTarget === pendingCall.callerId
            ? pendingCall.callerSocketId
            : pendingCall.hostSocketId) || getPrimaryUserSocketId(peerTarget);
        if (targetSocketId) {
          io.to(targetSocketId).emit("call:ended", {
            callId: activeCallId,
            reason: "ended",
          });
        } else if (peerTarget) {
          io.to(`user:${peerTarget}`).emit("call:ended", {
            callId: activeCallId,
            reason: "ended",
          });
        }
      }
    });

    // Host status toggle (Strictly restricted to verified active Host own account or Admin)
    socket.on("host:status-update", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || (auth.role !== "host" && auth.role !== "admin")) {
        socket.emit("auth:error", {
          event: "host:status-update",
          message: "Host or administrator authentication required.",
        });
        return;
      }
      if (isSocketRateLimited(socket, "host:status-update", 15, 10000)) return;

      const payloadData = data || {};
      const requestedHostId = payloadData.hostId || payloadData.userId;
      if (
        auth.role === "host" &&
        requestedHostId &&
        String(requestedHostId) !== auth.userId &&
        (!socket?.data?.auth?.phone ||
          String(requestedHostId) !== String(socket.data.auth.phone))
      ) {
        socket.emit("auth:error", {
          event: "host:status-update",
          message: "Forbidden: You can only update your own host status.",
        });
        return;
      }
      const hostId = auth.role === "admin" ? requestedHostId : auth.userId;
      if (!hostId) return;

      // Re-verify active host status in DB so suspended/deleted hosts cannot toggle back online
      let targetHostDoc = null;
      try {
        targetHostDoc = await findHostByIdentifier(hostId);
      } catch {}

      if (!targetHostDoc || targetHostDoc.isDeleted || targetHostDoc.status !== "active") {
        if (auth.role === "host") {
          socket.emit("auth:error", {
            event: "host:status-update",
            message: "Host account is currently suspended or deactivated.",
          });
        }
        return;
      }

      const canonicalHostId = String(targetHostDoc._id);
      const hasServiceUpdate =
        payloadData.servicePreference !== undefined || payloadData.serviceType !== undefined;
      const serviceFields = hasServiceUpdate
        ? normalizeSocketServiceFields(payloadData.servicePreference, payloadData.serviceType)
        : null;

      const hasOnlineUpdate =
        payloadData.online !== undefined || payloadData.isOnline !== undefined;
      const nextOnlineBool =
        payloadData.isOnline !== undefined
          ? parseStrictBoolean(payloadData.isOnline, false)
          : parseStrictBoolean(payloadData.online, false);

      const payload = {
        userId: canonicalHostId,
        hostId: canonicalHostId,
        ...(payloadData.name !== undefined
          ? { name: String(payloadData.name).slice(0, 80) }
          : {}),
        ...(payloadData.avatar !== undefined
          ? { avatar: sanitizeBroadcastAvatar(payloadData.avatar) }
          : {}),
        ...(hasOnlineUpdate
          ? { online: nextOnlineBool, isOnline: nextOnlineBool }
          : {}),
        ...serviceFields,
      };

      const dbUpdate = {};
      if (hasOnlineUpdate) {
        dbUpdate.isOnline = nextOnlineBool;
        dbUpdate.online = nextOnlineBool;
        if (nextOnlineBool) dbUpdate.lastOnlineAt = new Date();
      }
      if (serviceFields) {
        dbUpdate.servicePreference = serviceFields.servicePreference;
        dbUpdate.serviceType = serviceFields.serviceType;
      }

      if (Object.keys(dbUpdate).length > 0) {
        try {
          await Host.findByIdAndUpdate(targetHostDoc._id, dbUpdate);
        } catch {}
      }

      io.emit("host:status-changed", payload);
    });

    // Handle Disconnect (Multi-tab safe: ends call owned by disconnecting tab; marks host offline only when last tab closes)
    socket.on("disconnect", async () => {
      connectedSockets.delete(socket.id);

      for (const [pendingId, entry] of pendingCalls.entries()) {
        if (entry?.callerSocketId === socket.id || entry?.hostSocketId === socket.id) {
          clearPendingCall(pendingId, { releaseBusyIfAccepted: true });
          const peerId =
            entry.callerSocketId === socket.id ? entry.hostId : entry.callerId;
          const peerSock =
            (peerId === entry.callerId ? entry.callerSocketId : entry.hostSocketId) ||
            getPrimaryUserSocketId(peerId);
          const discReason =
            entry.callerSocketId === socket.id ? "caller_disconnected" : "host_disconnected";
          if (peerSock) {
            io.to(peerSock).emit("call:ended", {
              callId: pendingId,
              reason: discReason,
            });
          } else if (peerId) {
            io.to(`user:${peerId}`).emit("call:ended", {
              callId: pendingId,
              reason: discReason,
            });
          }
        }
      }

      const user = socketUsers.get(socket.id);
      socketUsers.delete(socket.id);

      if (user) {
        console.log(`[Socket Disconnected] User ${user.userId} (${user.role})`);
        const remainingSockets = removeUserSocket(user.userId, socket.id);

        // Cancel any in-flight starting call owned by this user if no remaining sockets
        const startingCallId = userStartingCalls.get(user.userId);
        if (startingCallId && remainingSockets === 0) {
          cancelledStartingCalls.add(startingCallId);
        }

        // End active call if THIS disconnecting socket owns the call tab OR it was the user's last socket
        const activeCallId = userActiveCalls.get(user.userId);
        if (activeCallId && activeCallSessions.has(activeCallId)) {
          const session = activeCallSessions.get(activeCallId);
          const ownsCallSocket =
            session.callerSocketId === socket.id || session.hostSocketId === socket.id;

          if (ownsCallSocket || remainingSockets === 0) {
            deleteSessionMappings(activeCallId, session);

            await finalizeCallSession(session, "user_disconnected");

            const isCaller =
              user.userId === session.callerId || user.userId === session.resolvedCallerId;
            const peerId = isCaller ? session.hostId : session.resolvedCallerId || session.callerId;
            const peerSocketId =
              (isCaller ? session.hostSocketId : session.callerSocketId) ||
              getPrimaryUserSocketId(peerId);
            if (peerSocketId) {
              io.to(peerSocketId).emit("call:ended", {
                callId: activeCallId,
                reason: "peer_disconnected",
              });
            } else if (peerId) {
              io.to(`user:${peerId}`).emit("call:ended", {
                callId: activeCallId,
                reason: "peer_disconnected",
              });
            }
          }
        }

        // Only mark Host offline in DB when ALL of the host's connected tabs have disconnected
        if (user.role === "host" && remainingSockets === 0) {
          try {
            if (mongoose.isValidObjectId(user.userId)) {
              await Host.findByIdAndUpdate(user.userId, {
                isOnline: false,
                online: false,
                isBusy: false,
                lastOnlineAt: new Date(),
              });
            } else {
              await Host.findOneAndUpdate(
                { $or: [{ phone: String(user.userId) }, { name: String(user.userId) }] },
                { isOnline: false, online: false, isBusy: false, lastOnlineAt: new Date() }
              );
            }
          } catch {}

          io.emit("host:status-changed", {
            userId: user.userId,
            hostId: user.userId,
            online: false,
            isOnline: false,
            isBusy: false,
          });
        }
      }
    });
  });

  /**
   * Async stopActiveCallSession: halts timer, cancels startup if starting, awaits in-flight tick/finalization
   * so REST recordCallEnd never races with an active socket tick.
   */
  const stopActiveCallSession = async (callId) => {
    if (!callId) return false;
    const key = String(callId);
    clearPendingCall(key, { releaseBusyIfAccepted: false });

    if (startingCallSessions.has(key)) {
      cancelledStartingCalls.add(key);
      await startingCallSessions.get(key)?.catch?.(() => {});
    }

    const session = activeCallSessions.get(key);
    if (!session) return false;

    session.finalizing = true;
    if (session.timer) {
      clearInterval(session.timer);
      session.timer = null;
    }
    deleteSessionMappings(key, session);

    if (session.tickPromise) {
      await session.tickPromise.catch(() => {});
    }
    if (session.finalizePromise) {
      await session.finalizePromise.catch(() => {});
    }
    return true;
  };

  /**
   * Gracefully finalizes all active in-progress calls prior to process exit (SIGINT / SIGTERM).
   */
  const shutdownActiveCalls = async () => {
    clearInterval(recoveryInterval);
    for (const [cid, entry] of pendingCalls.entries()) {
      if (entry?.mediaTimeout) {
        clearTimeout(entry.mediaTimeout);
        entry.mediaTimeout = null;
      }
      if (entry?.state === "accepted_awaiting_media" && entry?.hostId) {
        await releaseHostBusyState(entry.hostId);
      }
      pendingCalls.delete(cid);
    }

    const activeSnapshot = Array.from(activeCallSessions.values());
    await Promise.allSettled(
      activeSnapshot.map((session) => {
        deleteSessionMappings(session.callId, session);
        return finalizeCallSession(session, "server_shutdown", {
          skipFinalDeduction: false,
        });
      })
    );
    activeCallSessions.clear();
    userActiveCalls.clear();
    userStartingCalls.clear();
    cancelledStartingCalls.clear();
  };

  /**
   * Returns a real-time snapshot of all active calls and ringing/connecting calls
   * for the Admin Live Calls Monitor.
   */
  const getActiveCallsSnapshot = () => {
    const now = Date.now();
    const active = [];
    for (const session of activeCallSessions.values()) {
      const elapsedSeconds = Math.max(
        Number(session.billedSeconds) || 0,
        Math.floor((now - (Number(session.startTime) || now)) / 1000)
      );
      const split = calculateCombinedCallSplit({
        paidNetSpentINR: round2(session.paidNetSpentINR || 0),
        rewardNetSpentINR: round2(session.rewardNetSpentINR || 0),
      });
      active.push({
        callId: session.callId,
        status: "in-progress",
        callType: session.callType || "audio",
        callerId: session.resolvedCallerId || session.callerId,
        callerName: session.callerName || "Caller",
        hostId: session.hostId,
        hostName: session.hostName || "Host",
        ratePerMin: Number(session.ratePerMin) || 0,
        startedAt: session.startTime ? new Date(session.startTime).toISOString() : null,
        elapsedSeconds,
        billedSeconds: Number(session.billedSeconds) || 0,
        coinsDeducted: Number(session.coinsDeducted) || 0,
        estimatedRemainingCoins: Number(session.estimatedRemainingCoins) || 0,
        netSpentINR: round2(session.netSpentINR || 0),
        hostEarningsRupees: split.hostEarningsRupees,
        adminCommissionRupees: split.adminCommissionRupees,
      });
    }

    const ringing = [];
    for (const [cid, entry] of pendingCalls.entries()) {
      if (activeCallSessions.has(cid)) continue;
      ringing.push({
        callId: cid,
        status: entry?.state || "ringing",
        callType: entry?.callType || "audio",
        callerId: entry?.callerId || "",
        callerName: entry?.callerName || "Caller",
        hostId: entry?.hostId || "",
        hostName: entry?.hostName || "Host",
        startedAt: entry?.createdAt ? new Date(entry.createdAt).toISOString() : null,
        elapsedSeconds: entry?.createdAt
          ? Math.max(0, Math.floor((now - Number(entry.createdAt)) / 1000))
          : 0,
        billedSeconds: 0,
        coinsDeducted: 0,
        netSpentINR: 0,
        hostEarningsRupees: 0,
        adminCommissionRupees: 0,
      });
    }

    return { active, ringing };
  };

  /**
   * Emergency Admin Disconnect: forcibly disconnects an active or ringing call,
   * notifies both caller and host, settles billing cleanly, and releases host busy lock.
   */
  const forceDisconnectCall = async (
    callId,
    reason = "Terminated by Administrator for safety/moderation review"
  ) => {
    const key = String(callId || "").trim();
    if (!key) {
      return { ok: false, notFound: true, message: "Call ID is required." };
    }

    const safeReason =
      String(reason || "").trim().slice(0, 240) ||
      "Terminated by Administrator";

    // Handle ringing/connecting call that has not entered billing yet
    if (pendingCalls.has(key) && !activeCallSessions.has(key)) {
      const pending = pendingCalls.get(key);
      clearPendingCall(key, { releaseBusyIfAccepted: true });
      if (pending?.hostId) {
        await releaseHostBusyState(pending.hostId).catch(() => {});
      }
      const payload = {
        callId: key,
        reason: "admin_force_disconnect",
        message: `Call terminated by Admin: ${safeReason}`,
      };
      if (pending?.callerSocketId) {
        io.to(pending.callerSocketId).emit("call:force-disconnect", payload);
      } else if (pending?.callerId) {
        io.to(`user:${pending.callerId}`).emit("call:force-disconnect", payload);
      }
      if (pending?.hostSocketId) {
        io.to(pending.hostSocketId).emit("call:force-disconnect", payload);
      } else if (pending?.hostId) {
        io.to(`user:${pending.hostId}`).emit("call:force-disconnect", payload);
      }
      return {
        ok: true,
        wasRinging: true,
        callId: key,
        callerId: pending?.callerId || null,
        hostId: pending?.hostId || null,
      };
    }

    const session = activeCallSessions.get(key);
    if (!session) {
      return { ok: false, notFound: true, message: "Active call session not found." };
    }

    clearPendingCall(key, { releaseBusyIfAccepted: false });
    deleteSessionMappings(key, session);

    const finalized = await finalizeCallSession(session, "admin_force_disconnect", {
      skipFinalDeduction: false,
    });

    const payload = {
      callId: key,
      reason: "admin_force_disconnect",
      message: `Call ended by Administrator: ${safeReason}`,
      billedSeconds: Number(session.billedSeconds) || 0,
      coinsDeducted: Number(session.coinsDeducted) || 0,
    };

    const callerSocketTarget =
      session.callerSocketId ||
      getPrimaryUserSocketId(session.resolvedCallerId) ||
      getPrimaryUserSocketId(session.callerId);
    if (callerSocketTarget) {
      io.to(callerSocketTarget).emit("call:force-disconnect", payload);
    } else if (session.resolvedCallerId || session.callerId) {
      io.to(`user:${session.resolvedCallerId || session.callerId}`).emit(
        "call:force-disconnect",
        payload
      );
    }

    const hostSocketTarget =
      session.hostSocketId || getPrimaryUserSocketId(session.hostId);
    if (hostSocketTarget) {
      io.to(hostSocketTarget).emit("call:force-disconnect", payload);
    } else if (session.hostId) {
      io.to(`user:${session.hostId}`).emit("call:force-disconnect", payload);
    }

    return {
      ok: true,
      wasRinging: false,
      callId: key,
      callerId: session.resolvedCallerId || session.callerId,
      hostId: session.hostId,
      billedSeconds: Number(session.billedSeconds) || 0,
      coinsDeducted: Number(session.coinsDeducted) || 0,
      finalized: Boolean(finalized),
    };
  };

  return {
    recoverStaleCallSessions,
    activeCallSessions,
    pendingCalls,
    getActiveCallsSnapshot,
    forceDisconnectCall,
    stopActiveCallSession,
    shutdownActiveCalls,
    cleanup: () => {
      clearInterval(recoveryInterval);
      for (const entry of pendingCalls.values()) {
        if (entry?.mediaTimeout) {
          clearTimeout(entry.mediaTimeout);
          entry.mediaTimeout = null;
        }
      }
      for (const session of activeCallSessions.values()) {
        if (session?.timer) {
          clearInterval(session.timer);
          session.timer = null;
        }
      }
      activeCallSessions.clear();
      userActiveCalls.clear();
      userStartingCalls.clear();
      cancelledStartingCalls.clear();
      pendingCalls.clear();
    },
  };
};

export default initSignalingSocket;
