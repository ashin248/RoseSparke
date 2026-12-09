/**
 * RoseSparke Host Socket Service
 * Wraps signaling socket connection, event subscriptions, and call signaling for hosts
 */

import socketService from "../socketService";

export const hostSocket = {
  connectHost(host) {
    if (!host?.id) return;
    const isOnline = Boolean(host.online ?? host.isOnline ?? false);
    socketService.connect({
      id: String(host.id),
      role: "host",
      name: host.name,
      avatar: host.image || host.avatar,
      online: isOnline,
      isOnline: isOnline,
      servicePreference: host.servicePreference || "Both",
      serviceType: host.serviceType || "both",
    });
  },

  updateStatus(host, overrides = {}) {
    if (!host?.id) return;
    const isOnline = Boolean(
      overrides.online ?? overrides.isOnline ?? host.online ?? host.isOnline ?? false
    );
    socketService.updateHostStatus({
      hostId: String(host.id),
      online: isOnline,
      isOnline: isOnline,
      name: overrides.name || host.name,
      avatar: overrides.avatar || host.avatar || host.image,
      servicePreference: overrides.servicePreference || host.servicePreference || "Both",
      serviceType: overrides.serviceType || host.serviceType || "both",
      ...overrides,
    });
  },

  acceptCall({
    toCallerId,
    hostId,
    hostName,
    hostAvatar,
    answer,
    callId,
    callType,
    waitForMediaConnected = true,
  }) {
    socketService.acceptCall({
      toCallerId,
      hostId,
      hostName,
      hostAvatar,
      answer,
      callId,
      callType,
      waitForMediaConnected,
    });
  },

  emitMediaConnected({ callId } = {}) {
    socketService.emitMediaConnected({ callId });
  },

  rejectCall({ toCallerId, callId = null, reason = "Host is busy" }) {
    socketService.rejectCall({
      toCallerId,
      callId,
      reason,
    });
  },

  endCall({ to, callId } = {}) {
    socketService.endCall({ to, callId });
  },

  sendIceCandidate({ targetUserId, to, candidate } = {}) {
    const recipient = to || targetUserId;
    if (!recipient || !candidate) return;
    socketService.sendIceCandidate({ to: recipient, candidate });
  },

  sendRenegotiateAnswer({ to, answer, callId = null } = {}) {
    if (!to || !answer) return;
    socketService.sendRenegotiateAnswer({ to, answer, callId });
  },

  subscribeIncomingCall(callback) {
    socketService.on("call:incoming", callback);
    return () => socketService.off("call:incoming", callback);
  },

  subscribeIceCandidate(callback) {
    socketService.on("webrtc:ice-candidate", callback);
    return () => socketService.off("webrtc:ice-candidate", callback);
  },

  subscribeRenegotiateOffer(callback) {
    socketService.on("webrtc:renegotiate-offer", callback);
    return () => socketService.off("webrtc:renegotiate-offer", callback);
  },

  subscribeRenegotiateAnswer(callback) {
    socketService.on("webrtc:renegotiate-answer", callback);
    return () => socketService.off("webrtc:renegotiate-answer", callback);
  },

  subscribeCallEnded(callback) {
    socketService.on("call:ended", callback);
    return () => socketService.off("call:ended", callback);
  },

  subscribeCallSettled(callback) {
    socketService.on("call:settled", callback);
    return () => socketService.off("call:settled", callback);
  },

  subscribeForceDisconnect(callback) {
    socketService.on("call:force-disconnect", callback);
    return () => socketService.off("call:force-disconnect", callback);
  },

  subscribeBalanceUpdated(callback) {
    socketService.on("call:balance-updated", callback);
    return () => socketService.off("call:balance-updated", callback);
  },

  subscribeCallEarningsUpdated(callback) {
    socketService.on("call:earnings-updated", callback);
    return () => socketService.off("call:earnings-updated", callback);
  },

  subscribePayoutUpdated(callback) {
    socketService.on("payout:updated", callback);
    return () => socketService.off("payout:updated", callback);
  },

  disconnect() {
    socketService.disconnect();
  },
};

export default hostSocket;
