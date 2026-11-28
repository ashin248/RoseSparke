import crypto from "crypto";
import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { CallTransaction } from "../models/CallTransaction.js";
import {
  getCallCoinsForMinute,
  calculateNetAmountSplit,
  round2,
} from "../config/pricing.js";
import {
  deductUserCoinsAndNetValue,
  settleCallAtomically,
} from "../services/billingService.js";
import { authenticateSocket } from "./socketAuth.js";
import { sanitizeSocketAvatarUrl } from "../utils/validationHelper.js";

/**
 * Unique server instance ID for clustering and restart crash recovery
 */
const SERVER_INSTANCE_ID =
  process.env.SERVER_INSTANCE_ID || `srv_${process.pid}_${Date.now()}`;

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
 * Server-Authoritative WebRTC Signaling & Call Heartbeat Session Manager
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

  // Server-Authoritative Active Call Sessions & Heartbeats
  // callId -> Session
  const activeCallSessions = new Map();
  // callId -> Promise (prevents concurrent start-session / call:accept double minute-1 deduction)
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
        pendingCalls.delete(id);
      }
    }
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
   * Inspects MongoDB for active/in-progress calls abandoned due to backend restart or network drop.
   * Atomically settles call billing up to last heartbeat, credits host earnings once, and resets Host isBusy flag.
   */
  const recoverStaleCallSessions = async () => {
    try {
      const staleThreshold = new Date(Date.now() - 90 * 1000); // 90 seconds without heartbeat
      const staleSessions = await CallTransaction.find({
        status: "in-progress",
        isSettled: { $ne: true },
        $or: [
          { serverInstanceId: SERVER_INSTANCE_ID },
          { lastHeartbeat: { $lt: staleThreshold } },
        ],
      });

      if (staleSessions.length > 0) {
        console.log(`[Session Recovery] Found ${staleSessions.length} stale/abandoned call session(s) to recover.`);
      }

      for (const session of staleSessions) {
        try {
          const lastHb = session.lastHeartbeat ? new Date(session.lastHeartbeat) : new Date(session.updatedAt);
          const start = session.startTime ? new Date(session.startTime) : new Date(session.createdAt);
          const durationSeconds = Math.max(1, Math.round((lastHb - start) / 1000));
          const billedMinutes = Math.max(
            Number(session.billedMinutes) || 0,
            Math.max(1, Math.ceil(durationSeconds / 60))
          );
          const netSpentINR = round2(Math.max(0, Number(session.netBilledRupees) || 0));
          const coinsDeducted = Math.max(0, Number(session.coinsDeducted) || 0);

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
            billedMinutes,
            coinsDeducted,
            netSpentINR,
            status: "interrupted",
            settledBy: "recovery",
            io,
          });
        } catch (recItemErr) {
          console.error(`[Session Recovery] Error recovering ${session.callId}:`, recItemErr.message);
        }
      }
    } catch (err) {
      console.error("[Session Recovery Error]:", err.message);
    }
  };

  // Run initial recovery upon startup
  recoverStaleCallSessions();

  // Periodic recovery interval every 60 seconds
  const recoveryInterval = setInterval(() => {
    cleanupStalePendingCalls();
    recoverStaleCallSessions();
  }, 60000);

  /**
   * Finalizes call session, clears server heartbeat, settles Net INR split atomically once,
   * updates Host earnings + PlatformLedger + Reward, and emits `call:settled`.
   */
  const finalizeCallSession = async (session, endReason = "normal") => {
    if (!session) return null;

    if (session.timer) {
      clearInterval(session.timer);
      session.timer = null;
    }

    const durationSeconds = Math.max(1, Math.round((Date.now() - session.startTime) / 1000));
    const billedMinutes = Math.max(
      Number(session.minuteIndex) || 0,
      session.coinsDeducted > 0 ? 1 : 0
    );

    console.log(
      `[Finalize Call Session] ID: ${session.callId} | Duration: ${durationSeconds}s | Coins: ${session.coinsDeducted} | NetINR: ${session.netSpentINR || 0} | Reason: ${endReason}`
    );

    try {
      const [callerUser, hostUser] = await Promise.all([
        resolveCallerUser(session.callerId, session.resolvedCallerId),
        findHostByIdentifier(session.hostId).catch(() => null),
      ]);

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
        billedMinutes,
        coinsDeducted: session.coinsDeducted || 0,
        netSpentINR: session.netSpentINR || 0,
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
  };

  /**
   * Starts a server-authoritative call session, deducts minute 1 atomically,
   * persists CallTransaction, marks host busy, and schedules the 60s billing heartbeat.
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
      const firstMinCoins = getCallCoinsForMinute(isVideo ? "video" : "voice", 1);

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
        return { started: false, blocked: true, reason: isFrozen ? "wallet_frozen" : "account_banned" };
      }

      if ((Number(user.coinBalance) || 0) < firstMinCoins) {
        console.warn(
          `[Call Session Blocked] Caller ${callerId} has insufficient coins (${user.coinBalance} < ${firstMinCoins})`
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

      // Deduct minute 1 atomically (coins + proportional walletNetValueINR) on the server
      const deduction = await deductUserCoinsAndNetValue(user._id, firstMinCoins, {
        allowPartial: false,
      });

      if (!deduction.ok && deduction.insufficientBalance) {
        console.warn(
          `[Call Session Blocked] Caller ${callerId} failed atomic minute-1 deduction (${deduction.currentBalance} < ${firstMinCoins})`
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

      const coinsDeducted = deduction.coinsDeducted;
      const netSpentINR = deduction.netSpentINR;

      const initBalancePayload = {
        currentBalance: deduction.currentBalance,
        minuteIndex: 1,
        coinsDeducted,
        totalDeducted: coinsDeducted,
        minuteNetINR: netSpentINR,
        totalNetSpentINR: netSpentINR,
      };
      emitToCaller("call:balance-updated", initBalancePayload);

      console.log(
        `[Call Session] Minute 1 deducted on server: ${coinsDeducted} coins (₹${netSpentINR} net). Remaining balance: ${deduction.currentBalance}`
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
        startTime: Date.now(),
        minuteIndex: 1,
        coinsDeducted,
        netSpentINR,
        timer: null,
      };

      // Persist active call session to MongoDB for crash recovery
      try {
        const initialSplit = calculateNetAmountSplit(session.netSpentINR);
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
              billedMinutes: 1,
              coinsDeducted,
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
              startTime: new Date(),
            },
          },
          { upsert: true, new: true }
        );
      } catch (sessPersistErr) {
        console.error("[Session Persistence Error]:", sessPersistErr.message);
      }

      // 60-Second Server-Side Authoritative Heartbeat Interval
      session.timer = setInterval(async () => {
        try {
          const active = activeCallSessions.get(normalizedCallId);
          if (!active) return;

          const nextMinuteIndex = active.minuteIndex + 1;
          const nextRequired = getCallCoinsForMinute(
            active.callType === "video" ? "video" : "voice",
            nextMinuteIndex
          );

          const caller = await resolveCallerUser(active.callerId, active.resolvedCallerId);

          if (caller) {
            const heartbeatDeduction = await deductUserCoinsAndNetValue(caller._id, nextRequired, {
              allowPartial: false,
            });

            if (!heartbeatDeduction.ok && heartbeatDeduction.insufficientBalance) {
              console.log(
                `[Server Heartbeat] Caller ${active.callerId} exhausted balance at minute ${nextMinuteIndex}. Forcing disconnect.`
              );

              clearInterval(active.timer);
              active.timer = null;

              deleteSessionMappings(normalizedCallId, active);

              const disconnectPayload = {
                reason: "insufficient_balance",
                message: "Your coin balance has exhausted.",
                currentBalance: heartbeatDeduction.currentBalance,
              };
              io.to(`user:${active.callerId}`).emit("call:force-disconnect", disconnectPayload);
              if (active.resolvedCallerId && active.resolvedCallerId !== active.callerId) {
                io.to(`user:${active.resolvedCallerId}`).emit(
                  "call:force-disconnect",
                  disconnectPayload
                );
              }

              io.to(`user:${active.hostId}`).emit("call:force-disconnect", {
                reason: "caller_insufficient_balance",
                message: "Caller ran out of coins. Call ended.",
              });

              await finalizeCallSession(active, "insufficient_balance");
              return;
            }

            active.minuteIndex = nextMinuteIndex;
            active.coinsDeducted += heartbeatDeduction.coinsDeducted;
            active.netSpentINR = round2(active.netSpentINR + heartbeatDeduction.netSpentINR);

            const balancePayload = {
              currentBalance: heartbeatDeduction.currentBalance,
              minuteIndex: active.minuteIndex,
              coinsDeducted: heartbeatDeduction.coinsDeducted,
              totalDeducted: active.coinsDeducted,
              minuteNetINR: heartbeatDeduction.netSpentINR,
              totalNetSpentINR: active.netSpentINR,
            };
            const distinctIds = Array.from(
              new Set([active.resolvedCallerId, active.callerId].filter(Boolean).map(String))
            );
            const callerRooms = distinctIds.map((id) => `user:${id}`);
            if (callerRooms.length === 1) {
              io.to(callerRooms[0]).emit("call:balance-updated", balancePayload);
            } else if (callerRooms.length > 1) {
              const firstTarget = io.to(callerRooms[0]);
              if (typeof firstTarget?.to === "function") {
                let chained = firstTarget;
                for (let i = 1; i < callerRooms.length; i++) {
                  chained = chained.to(callerRooms[i]);
                }
                chained.emit("call:balance-updated", balancePayload);
              } else {
                firstTarget.emit("call:balance-updated", balancePayload);
                const primarySocketId = userSockets.get(distinctIds[0]);
                for (let i = 1; i < distinctIds.length; i++) {
                  const secondarySocketId = userSockets.get(distinctIds[i]);
                  if (secondarySocketId && secondarySocketId !== primarySocketId) {
                    io.to(callerRooms[i]).emit("call:balance-updated", balancePayload);
                  }
                }
              }
            }

            console.log(
              `[Server Heartbeat] Minute ${active.minuteIndex} deducted: ${heartbeatDeduction.coinsDeducted} coins (₹${heartbeatDeduction.netSpentINR} net) from ${active.callerId}. Balance: ${heartbeatDeduction.currentBalance}`
            );

            const heartbeatSplit = calculateNetAmountSplit(active.netSpentINR);
            const heartbeatRate =
              active.coinsDeducted > 0
                ? Number((heartbeatSplit.netSpentINR / active.coinsDeducted).toFixed(6))
                : 0;

            CallTransaction.updateOne(
              { callId: normalizedCallId, isSettled: { $ne: true } },
              {
                $set: {
                  callerId: String(caller._id),
                  lastHeartbeat: new Date(),
                  durationSeconds: active.minuteIndex * 60,
                  billedMinutes: active.minuteIndex,
                  coinsDeducted: active.coinsDeducted,
                  netBilledRupees: heartbeatSplit.netSpentINR,
                  totalBilledRupees: heartbeatSplit.netSpentINR,
                  effectiveCoinRateINR: heartbeatRate,
                  hostEarningsRupees: heartbeatSplit.hostEarningsRupees,
                  adminCommissionRupees: heartbeatSplit.adminCommissionRupees,
                  rewardsRupees: heartbeatSplit.rewardsRupees,
                  gatewayRupees: 0,
                },
              }
            ).catch((upErr) => console.warn("[Heartbeat Mongo Update Error]:", upErr.message));
          } else {
            active.minuteIndex = nextMinuteIndex;
          }
        } catch (err) {
          console.error("[Server Heartbeat Error]", err);
        }
      }, 60000);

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

      const normOnline = online !== undefined ? Boolean(online) : isOnline !== undefined ? Boolean(isOnline) : true;
      const serviceFields = normalizeSocketServiceFields(servicePreference, serviceType);

      const userRecord = {
        userId: verifiedUserId,
        hostId: verifiedUserId,
        socketId: socket.id,
        role: verifiedRole,
        name: String(name || "User").slice(0, 80),
        avatar: sanitizeSocketAvatarUrl(avatar),
        online: normOnline,
        isOnline: normOnline,
        isBusy: false,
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

      console.log(`[Socket Registered] User ${verifiedUserId} (${verifiedRole}) mapped to socket ${socket.id}`);

      // Broadcast host status updates only for verified host accounts
      if (verifiedRole === "host") {
        try {
          const updatePayload = {
            isOnline: normOnline,
            online: normOnline,
            servicePreference: serviceFields.servicePreference,
            serviceType: serviceFields.serviceType,
            lastOnlineAt: new Date(),
          };
          if (mongoose.isValidObjectId(verifiedUserId)) {
            await Host.findByIdAndUpdate(verifiedUserId, updatePayload);
          } else {
            await Host.findOneAndUpdate(
              { $or: [{ phone: verifiedUserId }, { name: verifiedUserId }] },
              updatePayload
            );
          }
        } catch (dbErr) {
          console.warn("[Host Register DB Update Error]", dbErr.message);
        }

        io.emit("host:status-changed", userRecord);
      }
    });

    // Caller: Initiate WebRTC Call with SDP Offer (Pre-Ring Auth & Coin Gate)
    socket.on("call:initiate", async (data) => {
      const { toHostId, callerId, callerName, callerAvatar, callType, offer, callId } = data || {};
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
      const firstMinCoins = getCallCoinsForMinute(isVideo ? "video" : "voice", 1);

      // Verify caller exists, is not banned, and has enough coins for minute 1 BEFORE ringing Host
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

      if (!callerDoc || (Number(callerDoc.coinBalance) || 0) < firstMinCoins) {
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
        const safeCallerAvatar = sanitizeSocketAvatarUrl(callerAvatar || callerDoc.avatar || "");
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

    // Host: Accept Call with SDP Answer (Server starts billing BEFORE relaying call:accepted)
    socket.on("call:accept", async (data) => {
      const auth = getSocketAuth(socket);
      if (!auth.authenticated || (auth.role !== "host" && auth.role !== "admin")) return;

      const { toCallerId, hostId, hostName, hostAvatar, answer, callId, callType } = data || {};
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
        pendingCalls.delete(pendingKey);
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

      console.log(`[Call Accept] Host ${hostDoc._id} accepting call ${resolvedCallId} from ${effectiveCallerId}`);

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

      const acceptedPayload = {
        callId: resolvedCallId,
        hostId: String(hostDoc._id),
        hostName: effectiveHostName,
        hostAvatar: hostAvatar || hostDoc.avatar || hostDoc.image,
        answer,
        callType: effectiveCallType,
      };

      const targetSocketId = callerSocketId || userSockets.get(String(effectiveCallerId));
      if (targetSocketId) {
        io.to(targetSocketId).emit("call:accepted", acceptedPayload);
      } else {
        io.to(`user:${effectiveCallerId}`).emit("call:accepted", acceptedPayload);
      }
    });

    // =========================================================================
    // SERVER-AUTHORITATIVE CALL HEARTBEAT & DEDUCTION SESSION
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
        effectiveCallerId = activeMatch?.resolvedCallerId || activeMatch?.callerId || pendingMatch?.callerId;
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

    // Host / Caller: Reject Call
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
          pendingCalls.delete(String(callId));
        } else {
          return;
        }
      }

      if (!toCallerId) return;
      const targetSocketId = userSockets.get(String(toCallerId)) || pendingCall?.callerSocketId;
      if (targetSocketId) {
        io.to(targetSocketId).emit("call:rejected", {
          reason: reason || "Call rejected",
          callId: callId || null,
          from: auth.userId,
        });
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
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:ice-candidate", {
          candidate,
          from: senderUserId,
        });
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

        pendingCalls.delete(activeCallId);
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
        if (entry?.callerSocketId === socket.id) {
          pendingCalls.delete(pendingId);
        }
      }

      const user = socketUsers.get(socket.id);
      if (user) {
        console.log(`[Socket Disconnected] User ${user.userId} (${user.role})`);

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
            io.to(peerSocketId).emit("call:ended", { reason: "peer_disconnected" });
          }
        }

        if (userSockets.get(user.userId) === socket.id) {
          userSockets.delete(user.userId);
        }
        socketUsers.delete(socket.id);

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

  return {
    recoverStaleCallSessions,
    cleanup: () => {
      clearInterval(recoveryInterval);
      pendingCalls.clear();
    },
  };
};

export default initSignalingSocket;
