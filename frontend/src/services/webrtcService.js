import socketService from "./socketService";
import { fetchApi } from "../utils/apiClient";

export const DEFAULT_STUN_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

const ICE_CACHE_STUN_FALLBACK = {
  iceServers: DEFAULT_STUN_SERVERS,
  iceTransportPolicy: "all",
  hasTurn: false,
  provider: "stun-only",
};

let cachedIceConfig = null;

export function clearIceConfigCache() {
  cachedIceConfig = null;
}

function getActiveSessionToken() {
  if (typeof window === "undefined") return null;
  try {
    const pathname = String(window.location?.pathname || "").toLowerCase();
    if (pathname.startsWith("/admin")) {
      return sessionStorage?.getItem("rosesparke_admin_token") || null;
    }
    if (pathname.startsWith("/host")) {
      return localStorage?.getItem("rosesparke_host_token") || null;
    }
    return localStorage?.getItem("rosesparke_auth_token") || null;
  } catch {
    // ignore storage access issues
  }
  return null;
}

/**
 * Fetches dynamic short-lived ICE/TURN credentials from the authenticated backend endpoint.
 * Caches in memory until 75% of ttlSeconds elapses, and falls back to STUN on error/timeout.
 */
export async function fetchIceServers({ forceRefresh = false } = {}) {
  if (
    !forceRefresh &&
    cachedIceConfig &&
    cachedIceConfig.expiresAt > Date.now() &&
    Array.isArray(cachedIceConfig.iceServers) &&
    cachedIceConfig.iceServers.length > 0
  ) {
    return {
      iceServers: cachedIceConfig.iceServers,
      iceTransportPolicy: cachedIceConfig.iceTransportPolicy,
      hasTurn: cachedIceConfig.hasTurn,
      provider: cachedIceConfig.provider,
    };
  }

  const token = getActiveSessionToken();
  const headers = {
    Accept: "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const fetchOptions = {
    method: "GET",
    headers,
    credentials: "include",
    ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? { signal: AbortSignal.timeout(4000) }
      : {}),
  };

  try {
    const res = await fetchApi("/webrtc/ice-servers", fetchOptions);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!data?.success || !Array.isArray(data.iceServers) || data.iceServers.length === 0) {
      throw new Error("Invalid ICE server payload");
    }

    const ttlSeconds = Number.isFinite(Number(data.ttlSeconds))
      ? Math.max(60, Number(data.ttlSeconds))
      : 3600;
    const cacheMs = Math.max(60, Math.floor(ttlSeconds * 0.75)) * 1000;
    const resolved = {
      iceServers: data.iceServers,
      iceTransportPolicy: data.iceTransportPolicy === "relay" ? "relay" : "all",
      hasTurn: Boolean(data.hasTurn),
      provider: data.provider || "stun-only",
    };

    cachedIceConfig = {
      ...resolved,
      expiresAt: Date.now() + cacheMs,
    };

    return resolved;
  } catch (err) {
    console.warn("[WebRTC] Failed to fetch backend ICE servers, using STUN fallback:", err?.message || err);
    return {
      ...ICE_CACHE_STUN_FALLBACK,
      iceServers: DEFAULT_STUN_SERVERS.map((s) => ({ ...s })),
    };
  }
}

export class WebRTCManager {
  constructor({
    onRemoteStream = null,
    onConnectionStateChange = null,
    onIceConnectionStateChange = null,
    onReconnectingChange = null,
    onFatalDisconnect = null,
    isInitiator = false,
    callId = null,
  } = {}) {
    this.peerConnection = null;
    this.localStream = null;
    this.remoteStream = null;
    this.peerId = null;
    this.onRemoteStream = onRemoteStream;
    this.onConnectionStateChange = onConnectionStateChange;
    this.onIceConnectionStateChange = onIceConnectionStateChange;
    this.onReconnectingChange = onReconnectingChange;
    this.onFatalDisconnect = onFatalDisconnect;
    this.isInitiator = Boolean(isInitiator);
    this.callId = callId || null;

    this.candidateQueue = [];
    this.iceRestartAttempts = 0;
    this.maxIceRestartAttempts = 3;
    this.reconnectTimer = null;
    this.fatalTimer = null;
    this.iceRestartResetTimer = null;
    this.isRestartingIce = false;
    this.fatalTriggered = false;
    this.isClosed = false;
  }

  get pc() {
    return this.peerConnection;
  }

  clearRecoveryTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.fatalTimer) {
      clearTimeout(this.fatalTimer);
      this.fatalTimer = null;
    }
    if (this.iceRestartResetTimer) {
      clearTimeout(this.iceRestartResetTimer);
      this.iceRestartResetTimer = null;
    }
  }

  triggerFatalDisconnect(reason = "Network connection lost.") {
    if (this.isClosed || this.fatalTriggered) return;
    this.fatalTriggered = true;
    this.clearRecoveryTimers();
    this.onReconnectingChange?.(false);
    this.onFatalDisconnect?.(reason);
  }

  /**
   * Fetches backend-served TURN/STUN config then initializes RTCPeerConnection.
   */
  async initPeerConnectionWithTurn(peerId, localStream = null, options = {}) {
    this.isClosed = false;
    const iceConfig = await fetchIceServers({
      forceRefresh: Boolean(options?.forceRefresh),
    });
    if (this.isClosed) {
      return null;
    }
    return this.initPeerConnection(peerId, localStream, {
      ...options,
      iceServers: iceConfig.iceServers,
      iceTransportPolicy: iceConfig.iceTransportPolicy,
    });
  }

  /**
   * Initialize Peer Connection with STUN/TURN configuration and ICE-restart recovery
   */
  initPeerConnection(peerId, localStream = null, options = {}) {
    if (this.peerConnection) {
      this.close();
    }

    this.isClosed = false;
    this.fatalTriggered = false;
    this.iceRestartAttempts = 0;
    this.isRestartingIce = false;
    this.peerId = String(peerId);
    this.localStream = localStream;

    if (options.isInitiator !== undefined) {
      this.isInitiator = Boolean(options.isInitiator);
    }
    if (options.callId !== undefined) {
      this.callId = options.callId;
    }

    const resolvedIceServers =
      Array.isArray(options.iceServers) && options.iceServers.length > 0
        ? options.iceServers
        : DEFAULT_STUN_SERVERS;
    const resolvedPolicy = options.iceTransportPolicy === "relay" ? "relay" : "all";

    this.peerConnection = new RTCPeerConnection({
      iceServers: resolvedIceServers,
      iceTransportPolicy: resolvedPolicy,
      iceCandidatePoolSize: 4,
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    });

    // Add local tracks to send to peer
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        try {
          this.peerConnection.addTrack(track, this.localStream);
        } catch (e) {
          console.warn("[WebRTC] Error adding local track:", e);
        }
      });
    }

    // Handle remote track received from peer
    this.peerConnection.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        this.remoteStream = event.streams[0];
        if (event.track && !this.remoteStream.getTracks().some((t) => t.id === event.track.id)) {
          this.remoteStream.addTrack(event.track);
        }
      } else if (event.track) {
        this.remoteStream = this.remoteStream || new MediaStream();
        if (!this.remoteStream.getTracks().some((t) => t.id === event.track.id)) {
          this.remoteStream.addTrack(event.track);
        }
      }

      if (this.remoteStream && this.onRemoteStream) {
        this.onRemoteStream(this.remoteStream, event.track || null);
      }
    };

    // Relay local ICE candidates to peer via signaling server
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate && this.peerId) {
        socketService.sendIceCandidate({
          to: this.peerId,
          candidate: event.candidate,
        });
      }
    };

    // Connection state changes
    this.peerConnection.onconnectionstatechange = () => {
      const state = this.peerConnection?.connectionState;
      if (!state || this.isClosed) return;
      if (state === "connected") {
        this.clearRecoveryTimers();
        this.iceRestartAttempts = 0;
        this.isRestartingIce = false;
        this.onReconnectingChange?.(false);
      } else if (state === "failed") {
        this.onReconnectingChange?.(true);
        this.attemptIceRestart();
      }
      if (this.onConnectionStateChange) {
        this.onConnectionStateChange(state);
      }
    };

    // ICE connection state monitoring with automatic ICE-restart on mobile 4G/5G handoffs
    this.peerConnection.oniceconnectionstatechange = () => {
      const iceState = this.peerConnection?.iceConnectionState;
      if (!iceState || this.isClosed) return;
      this.onIceConnectionStateChange?.(iceState);

      if (iceState === "connected" || iceState === "completed") {
        this.clearRecoveryTimers();
        this.iceRestartAttempts = 0;
        this.isRestartingIce = false;
        this.onReconnectingChange?.(false);
        if (this.peerConnection?.connectionState !== "connected") {
          this.onConnectionStateChange?.("connected");
        }
        return;
      }

      if (iceState === "disconnected") {
        this.onReconnectingChange?.(true);
        if (!this.fatalTimer) {
          this.fatalTimer = setTimeout(() => {
            const currentIce = this.peerConnection?.iceConnectionState;
            if (
              currentIce === "disconnected" ||
              currentIce === "failed" ||
              currentIce === "checking"
            ) {
              this.triggerFatalDisconnect("Network connection lost.");
            }
          }, 12000);
        }
        if (!this.reconnectTimer) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            const currentIce = this.peerConnection?.iceConnectionState;
            if (currentIce === "disconnected" || currentIce === "failed") {
              this.attemptIceRestart();
            }
          }, 3000);
        }
        return;
      }

      if (iceState === "failed") {
        this.onReconnectingChange?.(true);
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (!this.fatalTimer) {
          this.fatalTimer = setTimeout(() => {
            const currentIce = this.peerConnection?.iceConnectionState;
            if (
              currentIce === "disconnected" ||
              currentIce === "failed" ||
              currentIce === "checking"
            ) {
              this.triggerFatalDisconnect("Network connection lost.");
            }
          }, 12000);
        }
        this.attemptIceRestart();
      }
    };

    return this.peerConnection;
  }

  /**
   * Attempts an ICE restart (initiator creates offer with iceRestart: true, max 3 attempts)
   */
  async attemptIceRestart() {
    if (this.isClosed || !this.peerConnection || !this.peerId) return;
    if (!this.isInitiator) return;
    if (this.isRestartingIce) return;

    if (this.iceRestartAttempts >= this.maxIceRestartAttempts) {
      this.triggerFatalDisconnect("Network connection lost after multiple reconnect attempts.");
      return;
    }

    this.iceRestartAttempts += 1;
    this.isRestartingIce = true;
    if (this.iceRestartResetTimer) clearTimeout(this.iceRestartResetTimer);
    this.iceRestartResetTimer = setTimeout(() => {
      this.isRestartingIce = false;
      this.iceRestartResetTimer = null;
    }, 6000);

    try {
      if (typeof this.peerConnection.restartIce === "function") {
        this.peerConnection.restartIce();
      }
      const offer = await this.peerConnection.createOffer({
        iceRestart: true,
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      if (this.isClosed || !this.peerConnection) return;
      await this.peerConnection.setLocalDescription(offer);
      if (this.isClosed || !this.peerConnection) return;
      socketService.sendRenegotiateOffer({
        to: this.peerId,
        offer,
        callId: this.callId,
        iceRestart: true,
      });
    } catch (err) {
      console.warn("[WebRTC] ICE restart offer failed:", err?.message || err);
      this.isRestartingIce = false;
      if (this.iceRestartResetTimer) {
        clearTimeout(this.iceRestartResetTimer);
        this.iceRestartResetTimer = null;
      }
      if (this.iceRestartAttempts >= this.maxIceRestartAttempts) {
        this.triggerFatalDisconnect("Network connection lost.");
      }
    }
  }

  /**
   * Callee: Handle incoming ICE-restart renegotiation Offer and emit Answer
   */
  async handleRenegotiateOffer(offer) {
    if (this.isClosed || !this.peerConnection || !offer) return null;
    try {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
      if (this.isClosed || !this.peerConnection) return null;
      await this.flushCandidateQueue();
      if (this.isClosed || !this.peerConnection) return null;
      const answer = await this.peerConnection.createAnswer();
      if (this.isClosed || !this.peerConnection) return null;
      await this.peerConnection.setLocalDescription(answer);
      if (this.isClosed || !this.peerConnection) return null;
      if (this.peerId) {
        socketService.sendRenegotiateAnswer({
          to: this.peerId,
          answer,
          callId: this.callId,
        });
      }
      return answer;
    } catch (err) {
      console.warn("[WebRTC] Failed handling renegotiate offer:", err?.message || err);
      return null;
    }
  }

  /**
   * Initiator: Handle incoming ICE-restart renegotiation Answer
   */
  async handleRenegotiateAnswer(answer) {
    if (this.isClosed || !this.peerConnection || !answer) return;
    try {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      if (this.isClosed || !this.peerConnection) return;
      await this.flushCandidateQueue();
    } catch (err) {
      console.warn("[WebRTC] Failed handling renegotiate answer:", err?.message || err);
    } finally {
      this.isRestartingIce = false;
      if (this.iceRestartResetTimer) {
        clearTimeout(this.iceRestartResetTimer);
        this.iceRestartResetTimer = null;
      }
    }
  }

  /**
   * Flush queued ICE candidates once remoteDescription is set
   */
  async flushCandidateQueue() {
    if (!this.peerConnection || !this.peerConnection.remoteDescription) {
      return;
    }

    while (this.candidateQueue.length > 0) {
      if (!this.peerConnection || !this.peerConnection.remoteDescription) {
        break;
      }
      const cand = this.candidateQueue.shift();
      try {
        await this.peerConnection.addIceCandidate(new RTCIceCandidate(cand));
      } catch (err) {
        console.warn("[WebRTC] Error adding queued ICE candidate:", err);
      }
    }
  }

  /**
   * Caller: Create and send SDP Offer
   */
  async createOffer() {
    if (!this.peerConnection) throw new Error("PeerConnection not initialized");

    const offer = await this.peerConnection.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: true,
    });

    await this.peerConnection.setLocalDescription(offer);
    return offer;
  }

  /**
   * Callee: Handle incoming Offer and create SDP Answer
   */
  async handleOfferAndCreateAnswer(offer) {
    if (this.isClosed || !this.peerConnection) throw new Error("PeerConnection not initialized");

    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    if (this.isClosed || !this.peerConnection) return null;
    await this.flushCandidateQueue();
    if (this.isClosed || !this.peerConnection) return null;
    const answer = await this.peerConnection.createAnswer();
    if (this.isClosed || !this.peerConnection) return null;
    await this.peerConnection.setLocalDescription(answer);
    return answer;
  }

  /**
   * Caller: Handle incoming SDP Answer from Callee
   */
  async handleAnswer(answer) {
    if (this.isClosed || !this.peerConnection || !answer) return;
    try {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      if (this.isClosed || !this.peerConnection) return;
      await this.flushCandidateQueue();
    } catch (err) {
      console.warn("[WebRTC] Failed applying SDP answer:", err?.message || err);
    }
  }

  /**
   * Handle incoming ICE candidate from peer
   */
  async addIceCandidate(candidate) {
    if (!candidate) return;

    if (this.peerConnection && this.peerConnection.remoteDescription) {
      try {
        await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn("[WebRTC] Error adding ICE candidate:", err);
      }
    } else {
      this.candidateQueue.push(candidate);
    }
  }

  /**
   * Renegotiate SDP after adding/upgrading a local media track (e.g., enabling camera mid-call)
   */
  async renegotiateMedia() {
    if (this.isClosed || !this.peerConnection || !this.peerId) return false;
    if (this.peerConnection.signalingState !== "stable") return false;
    try {
      const offer = await this.peerConnection.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      if (this.isClosed || !this.peerConnection) return false;
      await this.peerConnection.setLocalDescription(offer);
      socketService.sendRenegotiateOffer({
        to: this.peerId,
        offer,
        callId: this.callId,
        iceRestart: false,
      });
      return true;
    } catch (err) {
      console.warn("[WebRTC] Media renegotiation failed:", err?.message || err);
      return false;
    }
  }

  /**
   * Replace an outgoing audio or video track on the active RTCPeerConnection.
   * Automatically upgrades recvonly transceivers or adds a new track and renegotiates SDP if needed.
   */
  async replaceTrack(newTrack, { renegotiateIfNeeded = true } = {}) {
    if (!this.peerConnection || !newTrack) return false;

    const transceivers =
      typeof this.peerConnection.getTransceivers === "function"
        ? this.peerConnection.getTransceivers()
        : [];

    const matchedTransceiver = transceivers.find(
      (t) =>
        t.sender?.track?.kind === newTrack.kind ||
        t.receiver?.track?.kind === newTrack.kind
    );

    const senders =
      typeof this.peerConnection.getSenders === "function"
        ? this.peerConnection.getSenders()
        : [];

    const sender =
      senders.find((s) => s.track?.kind === newTrack.kind) ||
      matchedTransceiver?.sender ||
      null;

    if (sender && typeof sender.replaceTrack === "function") {
      await sender.replaceTrack(newTrack);
      let needsRenegotiation = false;
      if (
        matchedTransceiver &&
        (matchedTransceiver.direction === "recvonly" ||
          matchedTransceiver.direction === "inactive")
      ) {
        try {
          matchedTransceiver.direction = "sendrecv";
          needsRenegotiation = true;
        } catch (err) {
          console.warn("[WebRTC] Unable to update transceiver direction:", err);
        }
      }
      if (needsRenegotiation && renegotiateIfNeeded) {
        await this.renegotiateMedia();
      }
      return true;
    }

    // No sender/transceiver existed for this kind yet (e.g. started audio-only) — add track and renegotiate
    try {
      const targetStream = this.localStream || new MediaStream([newTrack]);
      this.peerConnection.addTrack(newTrack, targetStream);
      if (renegotiateIfNeeded) {
        await this.renegotiateMedia();
      }
      return true;
    } catch (err) {
      console.warn("[WebRTC] Failed adding new track to peer connection:", err);
      return false;
    }
  }

  /**
   * Clean up Peer Connection, recovery timers, and release tracks
   */
  close({ stopLocalTracks = false } = {}) {
    this.isClosed = true;
    this.clearRecoveryTimers();
    this.isRestartingIce = false;
    if (stopLocalTracks && this.localStream) {
      try {
        this.localStream.getTracks().forEach((track) => track.stop());
      } catch {}
    }
    this.localStream = null;
    if (this.peerConnection) {
      try {
        this.peerConnection.onicecandidate = null;
        this.peerConnection.ontrack = null;
        this.peerConnection.onconnectionstatechange = null;
        this.peerConnection.oniceconnectionstatechange = null;
        this.peerConnection.close();
      } catch (e) {
        console.warn("[WebRTC] Error closing peer connection:", e);
      }
      this.peerConnection = null;
    }
    this.remoteStream = null;
    this.candidateQueue = [];
  }
}

export default WebRTCManager;
