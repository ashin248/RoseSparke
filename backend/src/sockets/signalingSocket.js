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
  sanitizeSocketAvatarUrl,
} from "../utils/validationHelper.js";

/**
 * Unique server instance ID for clustering and restart crash recovery
 */
const SERVER_INSTANCE_ID =
  process.env.SERVER_INSTANCE_ID || `srv_${process.pid}_${Date.now()}`;

const DB_SYNC_INTERVAL_SECONDS = 1;
const getMediaConnectTimeoutMs = () =>
  Math.max(100, Number(process.env.WEBRTC_MEDIA_CONNECT_TIMEOUT_MS) || 15000);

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
export const initSignalingSocket = (io) => {
  if (
    typeof io?.use === "function" &&
    !io.__roseSparkeAuthAttached &&
    !io._fns?.includes?.(authenticateSocket) &&
    !io.sockets?._fns?.includes?.(authenticateSocket)
  ) {
    io.__roseSparkeAuthAttached = true;
    io.use(authenticateSocket);
  }

  // Map of userId -> socketId, socketId -> user info, and socketId -> socket instance
  const userSockets = new Map();
  const socketUsers = new Map();
  const connectedSockets = new Map();

  // Pending Calls Registry (initiated & ringing, prior to host acceptance)
  // callId -> { callId, callerId, callerName, callerSocketId, hostId, hostName, callType, createdAt }
  const pendingCalls = new Map();

  // Server-Authoritative Active Call Sessions & Per-Second Billing Heartbeats
  // callId -> Session
  const activeCallSessions = new Map();
  // callId -> Promise (prevents concurrent start-session / call:accept double deduction)
  const startingCallSessions = new Map();
  // userId -> callId
  const userActiveCalls = new Map();
  // Per-socket sliding-window rate limiting buckets
  const socketRateBuckets = new Map();

  const isSocketRateLimited = (socketId, bucket, maxEvents = 20, windowMs = 10000) => {
    const key = `${socketId}:${bucket}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    let timestamps = socketRateBuckets.get(key);
    if (!timestamps) {
      timestamps = [];
      socketRateBuckets.set(key, timestamps);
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

  const cleanupStalePendingCalls = () => {
    const cutoff = Date.now() - 2 * 60 * 1000;
    for (const [id, entry] of pendingCalls.entries()) {
      if (!entry || entry.createdAt < cutoff) {
        if (entry?.mediaTimeout) {
          clearTimeout(entry.mediaTimeout);
        }
        pendingCalls.delete(id);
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
      if (session.callerId) userActiveCalls.delete(session.callerId);
      if (session.resolvedCallerId) userActiveCalls.delete(session.resolvedCallerId);
      if (session.hostId) userActiveCalls.delete(session.hostId);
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
   * - On startup (`isStartup: true`): recovers orphaned calls from the same static SERVER_INSTANCE_ID
   *   as well as any call with a stale heartbeat (> 90s).
   * - On periodic interval (`isStartup: false`): ONLY inspects calls whose `lastHeartbeat < staleThreshold`,
   *   and explicitly skips any call currently active in memory.
   */
  const recoverStaleCallSessions = async ({ isStartup = false } = {}) => {
    try {
      const staleThreshold = new Date(Date.now() - 90 * 1000); // 90 seconds without heartbeat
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
          // Double-check live memory registry right before settling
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
            session.paidCoinsDeducted !== undefined && session.paidCoinsDeducted !== null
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

  // Run initial crash recovery upon startup
  recoverStaleCallSessions({ isStartup: true });

  // Periodic stale-call recovery interval every 60 seconds (never touches live activeCallSessions)
  const recoveryInterval = setInterval(() => {
    cleanupStalePendingCalls();
    recoverStaleCallSessions({ isStartup: false });
  }, 60000);

  /**
   * Finalizes a per-second call session: stops heartbeat, awaits any in-flight tick,
   * deducts exact final delta seconds, settles Paid (70/25/5) + Reward (60/40/0) split once,
   * updates Host earnings + PlatformLedger + Reward, and emits `call:settled`.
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

      // Wait for any in-flight per-second DB tick to complete before computing final delta
      // (skip when called from inside the tick itself to prevent self-await deadlock)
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

      // Deduct exact remaining delta coins for elapsed seconds since last DB sync
      if (!skipFinalDeduction && callerUser?._id) {
        const callTypeKey = session.callType === "video" ? "video" : "voice";
        const targetTotalCoins = getCallCoinsForSeconds(callTypeKey, elapsedSeconds);
        const remainingDelta = Math.max(0, targetTotalCoins - (session.coinsDeducted || 0));

        if (remainingDelta > 0) {
          try {
            const finalDed = await deductUserCoinsAndNetValue(callerUser._id, remainingDelta, {
              allowPartial: true,
            });
            if (finalDed.ok && finalDed.coinsDeducted > 0) {
              session.coinsDeducted += finalDed.coinsDeducted;
              session.paidCoinsDeducted += finalDed.paidCoinsDeducted || 0;
              session.rewardCoinsDeducted += finalDed.rewardCoinsDeducted || 0;
              session.paidNetSpentINR = round2(
                (session.paidNetSpentINR || 0) + (finalDed.paidNetSpentINR || 0)
              );
              session.rewardNetSpentINR = round2(
                (session.rewardNetSpentINR || 0) + (finalDed.rewardNetSpentINR || 0)
              );
              session.netSpentINR = round2(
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

      console.log(
        `[Finalize Call Session] ID: ${session.callId} | Duration: ${durationSeconds}s | Coins: ${session.coinsDeducted} (paid:${session.paidCoinsDeducted || 0}, reward:${session.rewardCoinsDeducted || 0}) | NetINR: ${session.netSpentINR || 0} (paid:${session.paidNetSpentINR || 0}, reward:${session.rewardNetSpentINR || 0}) | Reason: ${endReason}`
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
          netSpentINR: session.netSpentINR || 0,
          paidNetSpentINR: session.paidNetSpentINR || 0,
          rewardNetSpentINR: session.rewardNetSpentINR || 0,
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
   * - Validates balance for at least 1 second (1 audio coin / 2 video coins)
   * - Deducts Second 1 atomically (reward bucket first, then paid bucket)
   * - Persists CallTransaction, marks host busy, and starts 1-second precision billing tick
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
        userSockets.get(resolvedCallerId) ||
        userSockets.get(socketCallerId) ||
        null;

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
        const targetHostSocketId = userSockets.get(String(hostId)) || hostSocket?.id || null;
        if (targetHostSocketId) {
          io.to(targetHostSocketId).emit(event, payload);
        } else if (hostSocket) {
          hostSocket.emit(event, payload);
        } else {
          io.to(`user:${hostId}`).emit(event, payload);
        }
      };

      if (!user) {
        emitToCaller("call:force-disconnect", {
          reason: "insufficient_balance",
          message: "Insufficient coin balance to start this call.",
          currentBalance: 0,
        });
        emitToHost("call:force-disconnect", {
          reason: "caller_insufficient_balance",
          message: "Caller has insufficient coins. Call ended.",
        });
        return { started: false, blocked: true, reason: "insufficient_balance" };
      }

      if (user.isBanned || user.isDeleted || user.isWalletFrozen) {
        const isFrozen = Boolean(user.isWalletFrozen && !user.isBanned && !user.isDeleted);
        emitToCaller("call:force-disconnect", {
          reason: isFrozen ? "wallet_frozen" : "account_banned",
          message: isFrozen
            ? "Your wallet is temporarily frozen by moderation. Contact support."
            : "Your account is restricted and cannot continue calls.",
        });
        emitToHost("call:force-disconnect", {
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
          reason: "insufficient_balance",
          message: "Insufficient coin balance to start this call.",
          currentBalance: user.coinBalance,
        });
        emitToHost("call:force-disconnect", {
          reason: "caller_insufficient_balance",
          message: "Caller has insufficient coins. Call ended.",
        });
        return { started: false, blocked: true, reason: "insufficient_balance" };
      }

      // Deduct Second 1 atomically (reward coins first, then paid coins) on the server
      const deduction = await deductUserCoinsAndNetValue(user._id, firstSecondCoins, {
        allowPartial: false,
      });

      if (!deduction.ok && deduction.insufficientBalance) {
        console.warn(
          `[Call Session Blocked] Caller ${callerId} failed atomic second-1 deduction (${deduction.currentBalance} < ${firstSecondCoins})`
        );
        emitToCaller("call:force-disconnect", {
          reason: "insufficient_balance",
          message: "Insufficient coin balance to start this call.",
          currentBalance: deduction.currentBalance,
        });
        emitToHost("call:force-disconnect", {
          reason: "caller_insufficient_balance",
          message: "Caller has insufficient coins. Call ended.",
        });
        return { started: false, blocked: true, reason: "insufficient_balance" };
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
        paidNetSpentINR,
        rewardNetSpentINR,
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
        minuteNetINR: netSpentINR,
        totalNetSpentINR: netSpentINR,
        paidNetSpentINR,
        rewardNetSpentINR,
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
        `[Call Session] Per-second billing started: ${coinsDeducted} coin(s) (₹${netSpentINR} net) deducted for 1s. Remaining: ${deduction.currentBalance} coins (~${remainingSeconds}s)`
      );

      // Mark host as busy in DB and broadcast
      try {
        if (mongoose.isValidObjectId(hostId)) {
          await Host.findByIdAndUpdate(hostId, {
            isBusy: true,
            currentCallWith: resolvedCallerId,
          });
        }
      } catch {}

      io.emit("host:status-changed", {
        userId: String(hostId),
        hostId: String(hostId),
        online: true,
        isOnline: true,
        isBusy: true,
      });

      // Construct server active call session
      const session = {
        callId: normalizedCallId,
        callerId: socketCallerId,
        resolvedCallerId,
        callerName: resolvedCallerName,
        hostId: String(hostId),
        hostName,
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

      // Persist active call session to MongoDB for crash recovery
      try {
        const initialRate =
          coinsDeducted > 0
            ? Number((initialSplit.netSpentINR / coinsDeducted).toFixed(6))
            : 0;

        await CallTransaction.findOneAndUpdate(
          { callId: normalizedCallId },
          {
            $set: {
              callerId: resolvedCallerId,
              callerName: resolvedCallerName,
              hostId: String(hostId),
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
              status: "in-progress",
              serverInstanceId: SERVER_INSTANCE_ID,
              lastHeartbeat: new Date(),
              startTime: new Date(startMs),
            },
          },
          { upsert: true, new: true }
        );
      } catch (sessPersistErr) {
        console.error("[Session Persistence Error]:", sessPersistErr.message);
      }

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
            const primarySocketId = userSockets.get(distinctIds[0]);
            for (let i = 1; i < distinctIds.length; i++) {
              const secondarySocketId = userSockets.get(distinctIds[i]);
              if (secondarySocketId && secondarySocketId !== primarySocketId) {
                io.to(callerRooms[i]).emit(event, payload);
              }
            }
          }
        }
      };

      const nearExhaustionCoinThreshold = Math.ceil(ratePerMin / 4); // last ~15 seconds -> 1s DB ticks

      // 1-Second Precision Per-Second Billing Heartbeat (500ms poller avoids Node timer jitter skipping integer seconds)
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
                reason: "insufficient_balance",
                message: "Your coin balance has exhausted.",
                currentBalance: active.estimatedRemainingCoins,
              });
              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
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

        const nearExhaustion = active.estimatedRemainingCoins <= nearExhaustionCoinThreshold;
        const syncDue = elapsedSeconds >= active.lastDbSyncSeconds + DB_SYNC_INTERVAL_SECONDS;
        const wouldExhaust = deltaCoins > 0 && deltaCoins >= active.estimatedRemainingCoins;

        if (!nearExhaustion && !syncDue && !wouldExhaust) {
          return;
        }

        active.isTicking = true;
        const tickWork = (async () => {
          try {
            if (active.finalizing) return;

            const caller = await resolveCallerUser(active.callerId, active.resolvedCallerId);
            if (!caller) return;

            let dedCoins = 0;
            let dedNetSpentINR = 0;
            let currentBalance = Math.max(0, Number(caller.coinBalance) || 0);

            if (deltaCoins > 0) {
              const ded = await deductUserCoinsAndNetValue(caller._id, deltaCoins, {
                allowPartial: true,
              });

              if (ded.blocked) {
                clearInterval(active.timer);
                active.timer = null;
                deleteSessionMappings(normalizedCallId, active);

                emitCallerRoomEvent(active, "call:force-disconnect", {
                  reason: ded.reason || "account_restricted",
                  message: "Your account or wallet is restricted. Call ended.",
                  currentBalance: ded.currentBalance,
                });
                io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
                  reason: "caller_restricted",
                  message: "Caller account is restricted. Call ended.",
                });

                await finalizeCallSession(active, ded.reason || "restricted", {
                  skipFinalDeduction: true,
                  fromTick: true,
                });
                return;
              }

              if (ded.ok && ded.coinsDeducted > 0) {
                dedCoins = ded.coinsDeducted;
                dedNetSpentINR = ded.netSpentINR || 0;
                active.coinsDeducted += ded.coinsDeducted;
                active.paidCoinsDeducted += ded.paidCoinsDeducted || 0;
                active.rewardCoinsDeducted += ded.rewardCoinsDeducted || 0;
                active.paidNetSpentINR = round2(
                  active.paidNetSpentINR + (ded.paidNetSpentINR || 0)
                );
                active.rewardNetSpentINR = round2(
                  active.rewardNetSpentINR + (ded.rewardNetSpentINR || 0)
                );
                active.netSpentINR = round2(active.paidNetSpentINR + active.rewardNetSpentINR);
              }
              currentBalance = ded.currentBalance;
            } else if (caller.isBanned || caller.isDeleted || caller.isWalletFrozen) {
              const restrictionReason =
                caller.isWalletFrozen && !caller.isBanned && !caller.isDeleted
                  ? "wallet_frozen"
                  : "account_banned";
              clearInterval(active.timer);
              active.timer = null;
              deleteSessionMappings(normalizedCallId, active);

              emitCallerRoomEvent(active, "call:force-disconnect", {
                reason: restrictionReason,
                message: "Your account or wallet is restricted. Call ended.",
                currentBalance,
              });
              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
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
              (deltaCoins > 0 && dedCoins < deltaCoins) ||
              currentBalance < nextSecCoinsNeeded;

            const affordableSecs = getMaxSecondsForCoins(
              active.coinsDeducted,
              active.callTypeKey
            );
            active.billedSeconds = Math.min(elapsedSeconds, Math.max(1, affordableSecs));
            active.minuteIndex = Math.max(1, Math.ceil(active.billedSeconds / 60));

            const liveSplit = calculateCombinedCallSplit({
              paidNetSpentINR: active.paidNetSpentINR,
              rewardNetSpentINR: active.rewardNetSpentINR,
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
              minuteNetINR: dedNetSpentINR,
              totalNetSpentINR: active.netSpentINR,
              paidNetSpentINR: active.paidNetSpentINR,
              rewardNetSpentINR: active.rewardNetSpentINR,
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
                reason: "insufficient_balance",
                message: "Your coin balance has exhausted.",
                currentBalance,
              });
              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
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

            CallTransaction.updateOne(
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
      userActiveCalls.set(String(hostId), normalizedCallId);

      return { started: true, alreadyActive: false };
    })().finally(() => {
      startingCallSessions.delete(normalizedCallId);
    });

    startingCallSessions.set(normalizedCallId, startPromise);
    return startPromise;
  };

  io.on("connection", (socket) => {
    connectedSockets.set(socket.id, socket);

    // Register user presence (identity strictly locked to verified JWT)
    socket.on("register", async (userData) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;

      const verifiedUserId = auth.userId;
      const verifiedRole = auth.role;
      const { name, avatar, online, isOnline, servicePreference, serviceType } = userData || {};

      const hasExplicitOnline = online !== undefined || isOnline !== undefined;
      const hasExplicitService =
        servicePreference !== undefined || serviceType !== undefined;

      let normOnline = hasExplicitOnline
        ? online !== undefined
          ? Boolean(online)
          : Boolean(isOnline)
        : verifiedRole === "host"
        ? false
        : true;
      let serviceFields = normalizeSocketServiceFields(servicePreference, serviceType);

      // For hosts registering without an explicit online/service payload, preserve current DB state
      // instead of forcing the host online automatically.
      if (verifiedRole === "host" && (!hasExplicitOnline || !hasExplicitService)) {
        try {
          const existingHost = await findHostByIdentifier(verifiedUserId);
          if (existingHost) {
            if (!hasExplicitOnline) {
              normOnline = Boolean(existingHost.isOnline || existingHost.online);
            }
            if (!hasExplicitService) {
              serviceFields = normalizeSocketServiceFields(
                existingHost.servicePreference,
                existingHost.serviceType
              );
            }
          }
        } catch (lookupErr) {
          console.warn("[Host Register DB Lookup Error]", lookupErr.message);
        }
      }

      const userRecord = {
        userId: verifiedUserId,
        hostId: verifiedUserId,
        socketId: socket.id,
        role: verifiedRole,
        name: String(name || "User").slice(0, 80),
        avatar:
          verifiedRole === "host"
            ? sanitizeSocketAvatarUrl(avatar)
            : DEFAULT_CLIENT_AVATAR,
        online: normOnline,
        isOnline: normOnline,
        isBusy: userActiveCalls.has(verifiedUserId),
        servicePreference: serviceFields.servicePreference,
        serviceType: serviceFields.serviceType,
      };

      userSockets.set(verifiedUserId, socket.id);
      socketUsers.set(socket.id, userRecord);

      // Join individual user room for targeted notifications
      socket.join(`user:${verifiedUserId}`);
      if (verifiedRole === "admin") {
        socket.join("admin");
      }

      console.log(
        `[Socket Registered] User ${verifiedUserId} (${verifiedRole}) mapped to socket ${socket.id}`
      );

      // Broadcast host status updates only for verified host accounts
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
          if (Object.keys(updatePayload).length > 0) {
            if (mongoose.isValidObjectId(verifiedUserId)) {
              await Host.findByIdAndUpdate(verifiedUserId, updatePayload);
            } else {
              await Host.findOneAndUpdate(
                { $or: [{ phone: verifiedUserId }, { name: verifiedUserId }] },
                updatePayload
              );
            }
          }
        } catch (dbErr) {
          console.warn("[Host Register DB Update Error]", dbErr.message);
        }

        io.emit("host:status-changed", userRecord);
      }
    });

    // Caller: Initiate WebRTC Call with SDP Offer (Pre-Ring Auth & Coin Gate)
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

      if (isSocketRateLimited(socket.id, "call:initiate", 20, 10000)) {
        socket.emit("call:unavailable", {
          reason: "Too many call attempts. Please wait a moment.",
          code: "RATE_LIMITED",
          hostId: toHostId ? String(toHostId) : undefined,
        });
        return;
      }

      if (offer !== undefined && offer !== null) {
        let offerValid = typeof offer === "object" && !Array.isArray(offer);
        if (offerValid) {
          try {
            offerValid = JSON.stringify(offer).length <= 65536;
          } catch {
            offerValid = false;
          }
        }
        if (!offerValid) {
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

      // Verify caller exists, is not banned, and has enough coins for at least 1 second BEFORE ringing Host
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

      if (hostDoc.isBusy) {
        socket.emit("call:unavailable", {
          reason: "Host is currently on another call (Line Busy).",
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

      if (userActiveCalls.has(String(callerDoc._id))) {
        socket.emit("call:unavailable", {
          reason: "You already have an active call in progress.",
          hostId: String(toHostId),
        });
        return;
      }

      const targetSocketId = userSockets.get(String(hostDoc._id)) || userSockets.get(String(toHostId));
      if (targetSocketId) {
        const resolvedCallId = callId
          ? String(callId)
          : `call_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

        if (activeCallSessions.has(resolvedCallId) || startingCallSessions.has(resolvedCallId)) {
          return;
        }

        const effectiveCallerName = callerDoc.nickname || callerDoc.name || callerName || "Client";
        // Privacy enforcement: NEVER forward a client's personal/Google avatar to hosts.
        const safeCallerAvatar = DEFAULT_CLIENT_AVATAR;
        const normalizedCallType = isVideo ? "video" : "audio";

        pendingCalls.set(resolvedCallId, {
          callId: resolvedCallId,
          callerId: String(callerDoc._id),
          callerName: effectiveCallerName,
          callerSocketId: socket.id,
          hostId: String(hostDoc._id),
          hostName: hostDoc.name,
          callType: normalizedCallType,
          createdAt: Date.now(),
        });

        io.to(targetSocketId).emit("call:incoming", {
          callId: resolvedCallId,
          callerId: String(callerDoc._id),
          callerName: effectiveCallerName,
          callerAvatar: safeCallerAvatar,
          callType,
          offer,
        });
      } else {
        socket.emit("call:unavailable", {
          reason: "Host is currently offline or unreachable.",
          hostId: String(toHostId),
        });
        socket.emit("call:failed", {
          reason: "Host is currently offline or unreachable.",
          hostId: String(toHostId),
        });
      }
    });

    // Host: Accept Call with SDP Answer
    // When `waitForMediaConnected: true`, billing & Second-1 deduction wait until WebRTC
    // ICE/media actually connects (`call:media-connected`), with a 15s zero-charge timeout.
    socket.on("call:accept", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || (auth.role !== "host" && auth.role !== "admin")) return;

      const {
        toCallerId,
        hostId,
        hostName,
        hostAvatar,
        answer,
        callId,
        callType,
        waitForMediaConnected = false,
      } = data || {};
      const verifiedHostId = auth.role === "host" ? auth.userId : hostId || auth.userId;
      if (!verifiedHostId) return;

      let hostDoc = null;
      try {
        hostDoc = await findHostByIdentifier(verifiedHostId);
      } catch {}

      if (!hostDoc || hostDoc.isDeleted || hostDoc.status !== "active") {
        return;
      }

      const pendingKey = callId ? String(callId) : null;
      const pendingCall = pendingKey ? pendingCalls.get(pendingKey) : null;

      if (pendingCall) {
        if (
          auth.role === "host" &&
          pendingCall.hostId !== String(hostDoc._id) &&
          pendingCall.hostId !== verifiedHostId
        ) {
          return;
        }
        if (!waitForMediaConnected) {
          clearPendingCall(pendingKey);
        }
      }

      const effectiveCallerId = pendingCall
        ? pendingCall.callerId
        : toCallerId
        ? String(toCallerId)
        : null;
      if (!effectiveCallerId) return;

      const effectiveCallType = pendingCall
        ? pendingCall.callType
        : ["video", "videocall"].includes(String(callType || "").trim().toLowerCase())
        ? "video"
        : "audio";
      const effectiveCallerName = pendingCall?.callerName || null;
      const effectiveHostName = hostDoc.name || pendingCall?.hostName || hostName || "Host";
      const resolvedCallId = pendingCall
        ? pendingCall.callId
        : pendingKey || `call_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const callerSocketId =
        pendingCall?.callerSocketId || userSockets.get(String(effectiveCallerId)) || null;

      console.log(
        `[Call Accept] Host ${hostDoc._id} accepting call ${resolvedCallId} from ${effectiveCallerId} (waitForMediaConnected=${Boolean(waitForMediaConnected)})`
      );

      if (waitForMediaConnected) {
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
          const blockedReason = !callerUser || (Number(callerUser.coinBalance) || 0) < minCoins
            ? "insufficient_balance"
            : callerUser.isWalletFrozen
            ? "wallet_frozen"
            : "account_banned";
          const targetCallerSock = callerSocketId || userSockets.get(String(effectiveCallerId));
          const callerPayload = {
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
            reason:
              blockedReason === "insufficient_balance"
                ? "caller_insufficient_balance"
                : "caller_restricted",
            message: "Caller cannot proceed with this call.",
          });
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
          userId: String(hostDoc._id),
          hostId: String(hostDoc._id),
          online: true,
          isOnline: true,
          isBusy: true,
        });

        if (pendingCall?.mediaTimeout) {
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
            currentPending.callerSocketId || userSockets.get(String(currentPending.callerId));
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
            userSockets.get(String(currentPending.hostId)) || currentPending.hostSocketId;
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
          callId: resolvedCallId,
          callerId: String(callerUser._id),
          callerName: effectiveCallerName || callerUser.nickname || "Client",
          callerSocketId,
          hostId: String(hostDoc._id),
          hostName: effectiveHostName,
          hostSocketId: socket.id,
          callType: effectiveCallType,
          state: "accepted_awaiting_media",
          acceptedAt: Date.now(),
          createdAt: pendingCall?.createdAt || Date.now(),
          mediaTimeout,
        });

        const acceptedPayload = {
          callId: resolvedCallId,
          hostId: String(hostDoc._id),
          hostName: effectiveHostName,
          hostAvatar: hostAvatar || hostDoc.avatar || hostDoc.image,
          answer,
          callType: effectiveCallType,
          awaitingMedia: true,
          billingMode: "per-second",
        };
        const targetSocketId = callerSocketId || userSockets.get(String(effectiveCallerId));
        if (targetSocketId) {
          io.to(targetSocketId).emit("call:accepted", acceptedPayload);
        } else {
          io.to(`user:${effectiveCallerId}`).emit("call:accepted", acceptedPayload);
        }
        return;
      }

      const sessionStart = await startAuthoritativeCallSession({
        callId: resolvedCallId,
        callerId: effectiveCallerId,
        hostId: String(hostDoc._id),
        callType: effectiveCallType,
        callerName: effectiveCallerName,
        hostName: effectiveHostName,
        callerSocket: null,
        callerSocketId,
        hostSocket: socket,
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
          userId: String(hostDoc._id),
          hostId: String(hostDoc._id),
          online: true,
          isOnline: true,
          isBusy: true,
        });
      }

      const activeSess = activeCallSessions.get(resolvedCallId);
      const acceptedPayload = {
        callId: resolvedCallId,
        hostId: String(hostDoc._id),
        hostName: effectiveHostName,
        hostAvatar: hostAvatar || hostDoc.avatar || hostDoc.image,
        answer,
        callType: effectiveCallType,
        awaitingMedia: false,
        serverStartTime: activeSess?.startTime || Date.now(),
        billingMode: "per-second",
      };

      const targetSocketId = callerSocketId || userSockets.get(String(effectiveCallerId));
      if (targetSocketId) {
        io.to(targetSocketId).emit("call:accepted", acceptedPayload);
      } else {
        io.to(`user:${effectiveCallerId}`).emit("call:accepted", acceptedPayload);
      }
    });

    // Participant signals WebRTC media/ICE has actually connected -> begin 1-second billing NOW
    socket.on("call:media-connected", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket.id, "call:media-connected", 15, 10000)) return;

      const { callId } = data || {};
      if (!callId) return;
      const normCallId = String(callId);

      // Idempotent: both caller and host may emit when their peer connection connects
      if (activeCallSessions.has(normCallId) || startingCallSessions.has(normCallId)) {
        return;
      }

      const pendingCall = pendingCalls.get(normCallId);
      if (!pendingCall) return;

      const isParticipant =
        auth.role === "admin" ||
        auth.userId === pendingCall.callerId ||
        auth.userId === pendingCall.hostId;
      if (!isParticipant) return;

      clearPendingCall(normCallId, { releaseBusyIfAccepted: false });

      const hostSockObj =
        (pendingCall.hostSocketId && connectedSockets.get(pendingCall.hostSocketId)) ||
        (userSockets.get(pendingCall.hostId) &&
          connectedSockets.get(userSockets.get(pendingCall.hostId))) ||
        null;

      const sessionStart = await startAuthoritativeCallSession({
        callId: normCallId,
        callerId: pendingCall.callerId,
        hostId: pendingCall.hostId,
        callType: pendingCall.callType,
        callerName: pendingCall.callerName,
        hostName: pendingCall.hostName,
        callerSocket: auth.userId === pendingCall.callerId ? socket : null,
        callerSocketId: pendingCall.callerSocketId || userSockets.get(pendingCall.callerId),
        hostSocket: auth.userId === pendingCall.hostId ? socket : hostSockObj,
      });

      if (!sessionStart?.started) {
        await releaseHostBusyState(pendingCall.hostId);
      }
    });

    // =========================================================================
    // SERVER-AUTHORITATIVE CALL SESSION (Idempotent safety nudge)
    // =========================================================================
    socket.on("call:start-session", async (sessionData) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;
      if (isSocketRateLimited(socket.id, "call:start-session", 15, 10000)) return;

      const { callId, callerId, hostId, callType, callerName, hostName } = sessionData || {};
      if (!callId || !hostId) return;

      let effectiveCallerId = callerId;
      let callerSocket = null;

      if (auth.role === "client") {
        effectiveCallerId = auth.userId;
        callerSocket = socket;

        const normCallId = String(callId);
        if (!activeCallSessions.has(normCallId) && !startingCallSessions.has(normCallId)) {
          const activeUserCall = userActiveCalls.get(auth.userId);
          if (activeUserCall && activeUserCall !== normCallId) {
            return;
          }

          const targetHostDoc = await findHostByIdentifier(hostId).catch(() => null);
          if (!targetHostDoc || targetHostDoc.isDeleted || targetHostDoc.status !== "active") {
            socket.emit("call:force-disconnect", {
              reason: "host_unavailable",
              message: "This host is currently unavailable.",
            });
            return;
          }
          if (targetHostDoc.isBusy) {
            socket.emit("call:force-disconnect", {
              reason: "host_busy",
              message: "Host is currently on another call.",
            });
            return;
          }
          const hostBlockDoc = await Host.findById(targetHostDoc._id)
            .select("+blockedUserIds")
            .lean()
            .catch(() => null);
          const blockedList = Array.isArray(hostBlockDoc?.blockedUserIds)
            ? hostBlockDoc.blockedUserIds.map(String)
            : [];
          if (blockedList.includes(String(auth.userId))) {
            socket.emit("call:force-disconnect", {
              reason: "host_unavailable",
              message: "This host is currently unavailable.",
            });
            return;
          }
        }
      } else if (auth.role === "host") {
        if (String(hostId) !== auth.userId) return;
        const activeMatch = activeCallSessions.get(String(callId));
        const pendingMatch = pendingCalls.get(String(callId));
        const matchesActive =
          activeMatch &&
          activeMatch.hostId === auth.userId &&
          (!callerId ||
            activeMatch.callerId === String(callerId) ||
            activeMatch.resolvedCallerId === String(callerId));
        const matchesPending =
          pendingMatch &&
          pendingMatch.hostId === auth.userId &&
          (!callerId || pendingMatch.callerId === String(callerId));
        if (!matchesActive && !matchesPending) return;
        effectiveCallerId =
          activeMatch?.resolvedCallerId || activeMatch?.callerId || pendingMatch?.callerId;
      } else if (auth.role === "admin") {
        if (!effectiveCallerId) return;
        callerSocket = socket;
      } else {
        return;
      }

      await startAuthoritativeCallSession({
        callId,
        callerId: effectiveCallerId,
        hostId,
        callType,
        callerName,
        hostName,
        callerSocket,
      });
    });

    // Host / Caller: Reject Call (clears pendingCalls by callId OR (hostId, callerId) fallback)
    socket.on("call:reject", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;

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
        // Fallback cleanup when callId wasn't provided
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

      if (!toCallerId && !pendingCall?.callerId) return;
      const resolvedTargetId = String(toCallerId || pendingCall.callerId);
      const targetSocketId = userSockets.get(resolvedTargetId) || pendingCall?.callerSocketId;
      const rejectPayload = {
        reason: reason || "Call rejected",
        callId: callId || pendingCall?.callId || null,
        from: auth.userId,
      };
      if (targetSocketId) {
        io.to(targetSocketId).emit("call:rejected", rejectPayload);
      } else {
        io.to(`user:${resolvedTargetId}`).emit("call:rejected", rejectPayload);
      }
    });

    // WebRTC: ICE Candidate Relay
    socket.on("webrtc:ice-candidate", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;

      const { to, candidate } = data || {};
      if (!to || !candidate) return;
      const targetSocketId = userSockets.get(String(to));
      const senderUserId = auth.userId;
      const payload = { candidate, from: senderUserId };
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:ice-candidate", payload);
      } else {
        io.to(`user:${to}`).emit("webrtc:ice-candidate", payload);
      }
    });

    // WebRTC: ICE-Restart / Renegotiation Offer Relay
    socket.on("webrtc:renegotiate-offer", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;

      const { to, offer, callId, iceRestart = true } = data || {};
      if (!to || !offer) return;
      const senderUserId = auth.userId;
      const payload = {
        offer,
        callId: callId || null,
        from: senderUserId,
        iceRestart: Boolean(iceRestart),
      };
      const targetSocketId = userSockets.get(String(to));
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:renegotiate-offer", payload);
      } else {
        io.to(`user:${to}`).emit("webrtc:renegotiate-offer", payload);
      }
    });

    // WebRTC: ICE-Restart / Renegotiation Answer Relay
    socket.on("webrtc:renegotiate-answer", (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;

      const { to, answer, callId } = data || {};
      if (!to || !answer) return;
      const senderUserId = auth.userId;
      const payload = {
        answer,
        callId: callId || null,
        from: senderUserId,
      };
      const targetSocketId = userSockets.get(String(to));
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:renegotiate-answer", payload);
      } else {
        io.to(`user:${to}`).emit("webrtc:renegotiate-answer", payload);
      }
    });

    // Call End Notification (Graceful termination)
    socket.on("call:end", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || !auth.userId) return;

      const { to, callId } = data || {};
      const verifiedUserId = auth.userId;

      const activeCallId =
        (callId && activeCallSessions.has(String(callId)) ? String(callId) : null) ||
        userActiveCalls.get(verifiedUserId) ||
        (auth.role === "admin" && to ? userActiveCalls.get(String(to)) : null) ||
        (callId ? String(callId) : null);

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
        const targetSocketId = peerTarget ? userSockets.get(peerTarget) : null;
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
          userSockets.get(String(peerTarget)) ||
          (peerTarget === pendingCall.callerId ? pendingCall.callerSocketId : null);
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

    // Host status toggle (Strictly restricted to verified Host own account or Admin)
    socket.on("host:status-update", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || (auth.role !== "host" && auth.role !== "admin")) {
        socket.emit("auth:error", {
          event: "host:status-update",
          message: "Host or administrator authentication required.",
        });
        return;
      }

      const payloadData = data || {};
      const hostId =
        auth.role === "admin"
          ? payloadData.hostId || payloadData.userId
          : auth.userId;
      if (hostId) {
        const hasServiceUpdate =
          payloadData.servicePreference !== undefined || payloadData.serviceType !== undefined;
        const serviceFields = hasServiceUpdate
          ? normalizeSocketServiceFields(payloadData.servicePreference, payloadData.serviceType)
          : null;

        const hasOnlineUpdate =
          payloadData.online !== undefined || payloadData.isOnline !== undefined;
        const nextOnlineBool =
          payloadData.isOnline !== undefined
            ? Boolean(payloadData.isOnline)
            : Boolean(payloadData.online);

        const payload = {
          userId: String(hostId),
          hostId: String(hostId),
          ...(payloadData.name !== undefined
            ? { name: String(payloadData.name).slice(0, 80) }
            : {}),
          ...(payloadData.avatar !== undefined
            ? { avatar: sanitizeSocketAvatarUrl(payloadData.avatar) }
            : {}),
          ...(hasOnlineUpdate
            ? { online: nextOnlineBool, isOnline: nextOnlineBool }
            : {}),
          ...serviceFields,
        };

        const dbUpdate = {};
        if (payloadData.online !== undefined || payloadData.isOnline !== undefined) {
          const val =
            payloadData.isOnline !== undefined
              ? Boolean(payloadData.isOnline)
              : Boolean(payloadData.online);
          dbUpdate.isOnline = val;
          dbUpdate.online = val;
          if (val) dbUpdate.lastOnlineAt = new Date();
        }
        if (serviceFields) {
          dbUpdate.servicePreference = serviceFields.servicePreference;
          dbUpdate.serviceType = serviceFields.serviceType;
        }

        if (Object.keys(dbUpdate).length > 0) {
          try {
            if (mongoose.isValidObjectId(hostId)) {
              await Host.findByIdAndUpdate(hostId, dbUpdate);
            } else {
              await Host.findOneAndUpdate(
                { $or: [{ phone: String(hostId) }, { name: String(hostId) }] },
                dbUpdate
              );
            }
          } catch {}
        }

        io.emit("host:status-changed", payload);
      }
    });

    // Handle Disconnect (Abrupt closure / Network drop)
    socket.on("disconnect", async () => {
      connectedSockets.delete(socket.id);
      for (const bucketKey of socketRateBuckets.keys()) {
        if (bucketKey.startsWith(`${socket.id}:`)) {
          socketRateBuckets.delete(bucketKey);
        }
      }
      for (const [pendingId, entry] of pendingCalls.entries()) {
        if (entry?.callerSocketId === socket.id || entry?.hostSocketId === socket.id) {
          clearPendingCall(pendingId, { releaseBusyIfAccepted: true });
          const peerId =
            entry.callerSocketId === socket.id ? entry.hostId : entry.callerId;
          const peerSock =
            userSockets.get(String(peerId)) ||
            (peerId === entry.callerId ? entry.callerSocketId : entry.hostSocketId);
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

        // Guard against stale-socket disconnects when user already reconnected on a newer socket!
        const isCurrentActiveSocket = userSockets.get(user.userId) === socket.id;
        if (!isCurrentActiveSocket) {
          return;
        }

        userSockets.delete(user.userId);

        // Check if user was in an active call session
        const activeCallId = userActiveCalls.get(user.userId);
        if (activeCallId && activeCallSessions.has(activeCallId)) {
          const session = activeCallSessions.get(activeCallId);
          deleteSessionMappings(activeCallId, session);

          await finalizeCallSession(session, "user_disconnected");

          const isCaller =
            user.userId === session.callerId || user.userId === session.resolvedCallerId;
          const peerId = isCaller ? session.hostId : session.resolvedCallerId || session.callerId;
          const peerSocketId = userSockets.get(String(peerId));
          if (peerSocketId) {
            io.to(peerSocketId).emit("call:ended", {
              callId: activeCallId,
              reason: "peer_disconnected",
            });
          }
        }

        if (user.role === "host") {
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

  const stopActiveCallSession = (callId) => {
    if (!callId) return false;
    const key = String(callId);
    clearPendingCall(key, { releaseBusyIfAccepted: false });
    const session = activeCallSessions.get(key);
    if (!session) return false;
    session.finalizing = true;
    if (session.timer) {
      clearInterval(session.timer);
      session.timer = null;
    }
    deleteSessionMappings(key, session);
    return true;
  };

  return {
    recoverStaleCallSessions,
    activeCallSessions,
    stopActiveCallSession,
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
      pendingCalls.clear();
    },
  };
};

export default initSignalingSocket;
