import { io } from "socket.io-client";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host || "").toLowerCase());
}

function resolveServerUrl() {
  const configuredUrl = import.meta.env?.VITE_SOCKET_URL?.trim();

  if (typeof window !== "undefined") {
    const { hostname, port, origin, protocol } = window.location;
    const isPageLoopback = isLoopbackHost(hostname);
    const isProxiedOrBackendPort = port === "5173" || port === "8956" || port === "5858";

    if (configuredUrl) {
      try {
        const parsed = new URL(configuredUrl, origin);
        const isTargetLoopback = isLoopbackHost(parsed.hostname);
        const isMixedContent = protocol === "https:" && parsed.protocol === "http:";
        if (!(isTargetLoopback && !isPageLoopback) && !isMixedContent) {
          return configuredUrl;
        }
      } catch {
        // Invalid VITE_SOCKET_URL; fall back to origin-based resolution
      }
    }

    if (isPageLoopback && !isProxiedOrBackendPort) {
      return "http://localhost:5858";
    }
    return origin;
  }

  return configuredUrl || "http://localhost:5858";
}

const ROLE_TOKEN_KEYS = {
  host: "rosesparke_host_token",
  admin: "rosesparke_admin_token",
  client: "rosesparke_auth_token",
};

/**
 * Resolve the JWT token from localStorage for the requested portal role.
 */
export function getSocketTokenForRole(role) {
  try {
    let normalizedRole = String(role || "").trim().toLowerCase();
    if (!normalizedRole && typeof window !== "undefined") {
      const path = String(window.location?.pathname || "").toLowerCase();
      if (path.startsWith("/admin")) {
        normalizedRole = "admin";
      } else if (path.startsWith("/host")) {
        normalizedRole = "host";
      } else {
        normalizedRole = "client";
      }
    }
    if (normalizedRole === "admin") {
      return typeof sessionStorage !== "undefined"
        ? sessionStorage.getItem(ROLE_TOKEN_KEYS.admin) || null
        : null;
    }
    if (normalizedRole && ROLE_TOKEN_KEYS[normalizedRole]) {
      return typeof localStorage !== "undefined"
        ? localStorage.getItem(ROLE_TOKEN_KEYS[normalizedRole]) || null
        : null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Socket.io Client Singleton for WebRTC Signaling & Real-Time Presence
 */
class SocketService {
  constructor() {
    this.socket = null;
    this.currentUser = null;
    this.lastRegisteredKey = null;
    this.lastAuthFingerprint = null;
    this.isConnected = false;
    this.pendingListeners = new Map();
    this._reconnectAfterBfcache = false;
  }

  getAuthFingerprint(user = this.currentUser) {
    const role = user?.role || null;
    const token = getSocketTokenForRole(role);
    return `${role || "guest"}:${token ? token.slice(-16) : "none"}`;
  }

  /**
   * Connect to signaling server with automatic reconnection
   */
  connect(user = null) {
    if (user) {
      this.currentUser = user.role ? user : { ...user, role: "client" };
    }

    const nextFingerprint = this.getAuthFingerprint(this.currentUser);

    if (this.socket) {
      if (this.lastAuthFingerprint !== nextFingerprint) {
        this.lastAuthFingerprint = nextFingerprint;
        this.lastRegisteredKey = null;
        this.isConnected = false;
        this.socket.disconnect();
        this.socket.connect();
        return this.socket;
      }

      if (this.socket.connected) {
        if (this.currentUser) {
          this.register(this.currentUser);
        }
      } else if (this.socket.disconnected) {
        this.socket.connect();
      }
      return this.socket;
    }

    const serverUrl = resolveServerUrl();
    this.lastAuthFingerprint = nextFingerprint;

    this.socket = io(serverUrl, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      withCredentials: true,
      auth: (cb) =>
        cb({
          token: getSocketTokenForRole(this.currentUser?.role),
          role: this.currentUser?.role || null,
        }),
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 10000,
    });

    this.socket.on("connect", () => {
      this.isConnected = true;
      this.lastRegisteredKey = null;
      if (this.currentUser) {
        this.register(this.currentUser);
      }
    });

    this.socket.on("disconnect", () => {
      this.isConnected = false;
      this.lastRegisteredKey = null;
    });

    this.socket.on("connect_error", (error) => {
      console.warn("[Socket Connection Error]", error.message);
    });

    if (this.pendingListeners.size > 0) {
      for (const [event, callbacks] of this.pendingListeners.entries()) {
        for (const callback of callbacks) {
          this.socket.on(event, callback);
        }
      }
      this.pendingListeners.clear();
    }

    if (typeof window !== "undefined" && !this._onlineBound) {
      this._onlineBound = true;
      window.addEventListener("online", () => {
        if (this.socket && this.socket.disconnected && this.currentUser) {
          this.socket.connect();
        }
      });
    }

    if (typeof window !== "undefined" && !this._bfcacheBound) {
      this._bfcacheBound = true;
      window.addEventListener("pagehide", () => {
        if (this.socket && (this.socket.connected || this.socket.active)) {
          this._reconnectAfterBfcache = true;
          this.socket.disconnect();
        }
      });
      window.addEventListener("pageshow", (event) => {
        if (event.persisted && this._reconnectAfterBfcache && this.socket) {
          this._reconnectAfterBfcache = false;
          this.socket.connect();
        }
      });
    }

    return this.socket;
  }

  /**
   * Register active user on signaling server
   */
  register(user) {
    if (!this.socket || !user) return;
    const hasExplicitOnline = user.online !== undefined || user.isOnline !== undefined;
    const resolvedOnline =
      user.online !== undefined
        ? Boolean(user.online)
        : user.isOnline !== undefined
        ? Boolean(user.isOnline)
        : undefined;
    const normalizedUser = hasExplicitOnline
      ? { ...user, online: resolvedOnline, isOnline: resolvedOnline }
      : { ...user };
    this.currentUser = normalizedUser;

    const registrationKey = `${normalizedUser.id || normalizedUser.userId}_${normalizedUser.role}_${resolvedOnline ?? "keep"}_${normalizedUser.servicePreference}`;
    if (this.lastRegisteredKey === registrationKey && this.socket.connected) {
      return;
    }
    this.lastRegisteredKey = registrationKey;

    const payload = {
      userId: String(normalizedUser.id || normalizedUser.userId),
      role: normalizedUser.role || "client",
      name: normalizedUser.name || normalizedUser.nickname || "RoseSparke User",
      avatar: normalizedUser.avatar || normalizedUser.image,
      servicePreference: normalizedUser.servicePreference || "Both",
      serviceType: normalizedUser.serviceType || "both",
    };
    if (hasExplicitOnline) {
      payload.online = resolvedOnline;
      payload.isOnline = resolvedOnline;
    }

    this.socket.emit("register", payload);
  }

  /**
   * Caller: Send Call Initiate with SDP Offer
   */
  initiateCall({ toHostId, callerId, callerName, callerAvatar, callType = "video", offer, callId }) {
    if (!this.socket) this.connect();
    this.socket.emit("call:initiate", {
      toHostId: String(toHostId),
      callerId: String(callerId),
      callerName,
      callerAvatar,
      callType,
      offer,
      callId,
    });
  }

  /**
   * Host: Accept Incoming Call with SDP Answer
   */
  acceptCall({
    toCallerId,
    hostId,
    hostName,
    hostAvatar,
    answer,
    callId,
    callType,
    waitForMediaConnected = false,
  }) {
    if (!this.socket) this.connect();
    this.socket.emit("call:accept", {
      toCallerId: String(toCallerId),
      hostId: String(hostId),
      hostName,
      hostAvatar,
      answer,
      callId,
      callType,
      waitForMediaConnected: Boolean(waitForMediaConnected),
    });
  }

  /**
   * Signal that WebRTC media/ICE has actually connected so per-second billing starts now
   */
  emitMediaConnected({ callId } = {}) {
    if (!this.socket || !callId) return;
    this.socket.emit("call:media-connected", {
      callId: String(callId),
    });
  }

  /**
   * Host: Reject or Ignore Incoming Call
   */
  rejectCall({ toCallerId, callId = null, reason = "Host is busy" }) {
    if (!this.socket) return;
    this.socket.emit("call:reject", {
      toCallerId: toCallerId ? String(toCallerId) : undefined,
      callId: callId || undefined,
      reason,
    });
  }

  /**
   * Host: Broadcast status and service mode updates to signaling server
   */
  updateHostStatus(data) {
    if (data && this.currentUser?.role === "host") {
      const hasOnline = data.online !== undefined || data.isOnline !== undefined;
      const nextOnline =
        data.isOnline !== undefined
          ? Boolean(data.isOnline)
          : data.online !== undefined
          ? Boolean(data.online)
          : this.currentUser.online;
      this.currentUser = {
        ...this.currentUser,
        ...(hasOnline ? { online: nextOnline, isOnline: nextOnline } : {}),
        ...(data.servicePreference !== undefined
          ? { servicePreference: data.servicePreference }
          : {}),
        ...(data.serviceType !== undefined ? { serviceType: data.serviceType } : {}),
      };
      this.lastRegisteredKey = null;
    }
    if (!this.socket) this.connect();
    this.socket.emit("host:status-update", data);
  }

  /**
   * Send WebRTC ICE Candidate to peer
   */
  sendIceCandidate(payloadOrTo, positionalCandidate) {
    let to;
    let candidate;

    if (payloadOrTo && typeof payloadOrTo === "object") {
      to = payloadOrTo.to || payloadOrTo.targetUserId;
      candidate = payloadOrTo.candidate;
    } else {
      to = payloadOrTo;
      candidate = positionalCandidate;
    }

    if (!this.socket || !to || !candidate) return;
    this.socket.emit("webrtc:ice-candidate", {
      to: String(to),
      candidate,
    });
  }

  /**
   * Send WebRTC ICE-restart / renegotiation SDP offer to peer
   */
  sendRenegotiateOffer({ to, offer, callId = null, iceRestart = true } = {}) {
    if (!this.socket || !to || !offer) return;
    this.socket.emit("webrtc:renegotiate-offer", {
      to: String(to),
      offer,
      callId: callId || null,
      iceRestart: Boolean(iceRestart),
    });
  }

  /**
   * Send WebRTC ICE-restart / renegotiation SDP answer to peer
   */
  sendRenegotiateAnswer({ to, answer, callId = null } = {}) {
    if (!this.socket || !to || !answer) return;
    this.socket.emit("webrtc:renegotiate-answer", {
      to: String(to),
      answer,
      callId: callId || null,
    });
  }

  /**
   * Start Server-Authoritative Call Heartbeat Session
   */
  startCallSession(sessionData) {
    if (!this.socket) this.connect();
    this.socket.emit("call:start-session", sessionData);
  }

  /**
   * Notify peer that call ended & finalize server session
   */
  endCall({ to, callId }) {
    if (!this.socket) return;
    this.socket.emit("call:end", {
      to: to ? String(to) : undefined,
      callId,
    });
  }

  /**
   * Event subscription
   */
  on(event, callback, { autoConnect = true } = {}) {
    if (!event || typeof callback !== "function") return;
    if (!this.socket) {
      if (!autoConnect) {
        if (!this.pendingListeners.has(event)) {
          this.pendingListeners.set(event, new Set());
        }
        this.pendingListeners.get(event).add(callback);
        return;
      }
      this.connect();
    }
    this.socket.on(event, callback);
  }

  /**
   * Event unsubscription
   */
  off(event, callback) {
    const queued = this.pendingListeners.get(event);
    if (queued) {
      if (callback) {
        queued.delete(callback);
        if (queued.size === 0) {
          this.pendingListeners.delete(event);
        }
      } else {
        this.pendingListeners.delete(event);
      }
    }
    if (!this.socket) return;
    this.socket.off(event, callback);
  }

  /**
   * Disconnect current authenticated session without dropping persistent event listeners
   */
  resetSession() {
    this.currentUser = null;
    this.lastRegisteredKey = null;
    this.lastAuthFingerprint = null;
    this.isConnected = false;
    this._reconnectAfterBfcache = false;
    if (this.socket) {
      this.socket.disconnect();
    }
  }

  /**
   * Disconnect socket cleanly
   */
  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.pendingListeners.clear();
    this._reconnectAfterBfcache = false;
    this.isConnected = false;
    this.currentUser = null;
    this.lastRegisteredKey = null;
    this.lastAuthFingerprint = null;
  }
}

export const socketService = new SocketService();
export default socketService;
