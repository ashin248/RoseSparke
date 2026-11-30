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
    const normalizedRole = String(role || "").trim().toLowerCase();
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
    return (
      (typeof localStorage !== "undefined" &&
        (localStorage.getItem(ROLE_TOKEN_KEYS.client) ||
          localStorage.getItem(ROLE_TOKEN_KEYS.host))) ||
      (typeof sessionStorage !== "undefined" &&
        sessionStorage.getItem(ROLE_TOKEN_KEYS.admin)) ||
      null
    );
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
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      timeout: 10000,
    });

    this.socket.on("connect", () => {
      this.isConnected = true;
      this.lastRegisteredKey = null;
      console.log(`[Socket] Connected with ID: ${this.socket.id}`);
      if (this.currentUser) {
        this.register(this.currentUser);
      }
    });

    this.socket.on("disconnect", (reason) => {
      this.isConnected = false;
      this.lastRegisteredKey = null;
      console.log(`[Socket] Disconnected: ${reason}`);
    });

    this.socket.on("connect_error", (error) => {
      console.warn(`[Socket Connection Error]`, error.message);
    });

    return this.socket;
  }

  /**
   * Register active user on signaling server
   */
  register(user) {
    if (!this.socket || !user) return;
    this.currentUser = user;

    const registrationKey = `${user.id || user.userId}_${user.role}_${user.online}_${user.servicePreference}`;
    if (this.lastRegisteredKey === registrationKey && this.socket.connected) {
      return;
    }
    this.lastRegisteredKey = registrationKey;

    this.socket.emit("register", {
      userId: String(user.id || user.userId),
      role: user.role || "client",
      name: user.name || user.nickname || "RoseSparke User",
      avatar: user.avatar || user.image,
      online: user.online !== undefined ? user.online : user.isOnline,
      isOnline: user.online !== undefined ? user.online : user.isOnline,
      servicePreference: user.servicePreference || "Both",
      serviceType: user.serviceType || "both",
    });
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
  acceptCall({ toCallerId, hostId, hostName, hostAvatar, answer, callId, callType }) {
    if (!this.socket) this.connect();
    this.socket.emit("call:accept", {
      toCallerId: String(toCallerId),
      hostId: String(hostId),
      hostName,
      hostAvatar,
      answer,
      callId,
      callType,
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
  on(event, callback) {
    if (!this.socket) this.connect();
    this.socket.on(event, callback);
  }

  /**
   * Event unsubscription
   */
  off(event, callback) {
    if (!this.socket) return;
    this.socket.off(event, callback);
  }

  /**
   * Disconnect socket cleanly
   */
  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.isConnected = false;
    this.currentUser = null;
    this.lastRegisteredKey = null;
    this.lastAuthFingerprint = null;
  }
}

export const socketService = new SocketService();
export default socketService;
