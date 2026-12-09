/**
 * RoseSparke Host Dashboard Main Orchestrator Hook
 * Unifies host authentication, socket signaling, WebRTC media, call lifecycle,
 * financial ledgers, profile management, and safety moderation.
 */

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";
import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
} from "../../utils/imageUpload";
import authApi, { reportAndBlockUser } from "../../services/authApi";
import hostApi from "../../services/hostApi";
import hostSocket from "../../services/host/hostSocket";
import {
  formatDurationHHMMSS,
  formatTimerDisplay,
} from "../../services/host/hostCallService";
import { useHostWebRTC } from "./useHostWebRTC";
import { useHostStatus } from "./useHostStatus";
import { useHostCalls } from "./useHostCalls";
import { useHostPayouts } from "./useHostPayouts";

const EMPTY_UNAUTHENTICATED_HOST = {
  id: "",
  name: "Host",
  image: "",
  avatar: "",
  languages: [],
  walletBalance: 0,
  totalEarned: 0,
  online: false,
  isOnline: false,
  gpayNumber: "",
  bankAccount: "",
  ifsc: "",
  pin: "",
  servicePreference: "Both",
  serviceType: "both",
};

function normalizeServerRecentCall(tx) {
  if (!tx || typeof tx !== "object") return null;
  const created = tx.createdAt || tx.startTime || null;
  const durationSec = Number(tx.durationSeconds) || 0;
  return {
    id: String(tx._id || tx.callId || `tx_${Date.now()}`),
    callId: tx.callId || String(tx._id || ""),
    callerName: tx.callerName || "Caller",
    callerAvatar: DEFAULT_APP_AVATAR,
    time: created
      ? new Date(created).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "Today",
    timestamp: created,
    type: tx.callType === "video" ? "video" : "audio",
    duration: `${formatTimerDisplay(durationSec)} mins`,
    durationSec,
    earnings: Number(tx.hostEarningsRupees) || 0,
    status: tx.status || "completed",
  };
}

export function useHostDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const store = useRoseSparkeStore();

  const {
    currentHost,
    setCurrentHost,
    hosts = [],
    updateHostStatus,
    syncHostBalance,
    hostWithdraw,
    blockCaller,
    activeCallEvent,
    acquireCallLock,
    answerIncomingCall,
    declineIncomingCall,
    endIncomingCall,
    logoutHost,
    updateHostProfile,
    callTransactions = [],
  } = store;

  // Resolve active host strictly from authenticated currentHost (no hosts[0] fallback),
  // merging live public presence fields without clobbering private payout/phone state
  const activeHost = useMemo(() => {
    if (!currentHost) return EMPTY_UNAUTHENTICATED_HOST;
    const catalogMatch = hosts.find((h) => String(h.id) === String(currentHost.id));
    return catalogMatch ? { ...catalogMatch, ...currentHost } : currentHost;
  }, [currentHost, hosts]);

  const activeHostAvatar = useMemo(() => {
    if (!activeHost) return DEFAULT_APP_AVATAR;
    return resolveAvatarSrc(activeHost.image || activeHost.avatar);
  }, [activeHost]);

  // Section toggle state: 'calls' | 'about'
  const [activeSection, setActiveSection] = useState(() => {
    try {
      const saved = localStorage.getItem("rosesparke_host_active_section");
      return saved === "about" ? "about" : "calls";
    } catch {
      return "calls";
    }
  });

  const handleSwitchSection = useCallback((section) => {
    triggerHaptic(10);
    setActiveSection(section);
    try {
      localStorage.setItem("rosesparke_host_active_section", section);
    } catch {
      // ignore
    }
    const targetPath = "/host/dashboard";
    if ((section === "calls" || section === "about") && location.pathname !== targetPath) {
      navigate(targetPath);
    }
  }, [location.pathname, navigate]);

  // Host Status Hook
  const hostStatus = useHostStatus({
    activeHost,
    activeCallEvent,
    updateHostStatus,
  });

  const { isAudioExperience, setAvailabilityFeedback } = hostStatus;

  const activeHostRef = useRef(activeHost);
  activeHostRef.current = activeHost;
  const activeCallEventRef = useRef(activeCallEvent);
  activeCallEventRef.current = activeCallEvent;
  const endIncomingCallRef = useRef(endIncomingCall);
  endIncomingCallRef.current = endIncomingCall;
  const cleanupCallWebRTCRef = useRef(null);
  const handleEndActiveCallRef = useRef(null);

  // WebRTC Hook
  const hostWebRTC = useHostWebRTC({
    isAudioExperience,
    isHostOnline: hostStatus.isHostOnline,
    activeSection,
    activeCallStatus: activeCallEvent?.status,
    onAvailabilityFeedback: setAvailabilityFeedback,
    onFatalDisconnect: () => {
      const currentCall = activeCallEventRef.current;
      if (currentCall?.status === "connected") {
        handleEndActiveCallRef.current?.();
      } else if (currentCall?.status === "ringing") {
        cleanupCallWebRTCRef.current?.();
        endIncomingCallRef.current?.(activeHostRef.current?.id);
      } else {
        cleanupCallWebRTCRef.current?.();
      }
    },
  });
  const { cleanupCallWebRTC } = hostWebRTC;
  cleanupCallWebRTCRef.current = cleanupCallWebRTC;

  // Call Ledger State
  const [callLedger, setCallLedger] = useState([]);
  const [ledgerFilter, setLedgerFilter] = useState("all"); // 'all' | 'video' | 'audio'
  const [searchCaller, setSearchCaller] = useState("");

  const handleCallLedgerUpdate = useCallback((newEntry) => {
    const normalizedEntry = {
      timestamp: newEntry?.timestamp || new Date().toISOString(),
      ...newEntry,
    };
    setCallLedger((prev) => [normalizedEntry, ...prev]);
  }, []);

  // Host Calls Hook
  const hostCalls = useHostCalls({
    activeHost,
    activeCallEvent,
    answerIncomingCall,
    declineIncomingCall,
    endIncomingCall,
    answerWebRTCCall: hostWebRTC.answerWebRTCCall,
    cleanupCallWebRTC: hostWebRTC.cleanupCallWebRTC,
    onCallLedgerUpdate: handleCallLedgerUpdate,
    showFeedback: setAvailabilityFeedback,
  });

  // Host Payouts Hook
  const hostPayouts = useHostPayouts({
    activeHost,
    hostWithdraw,
    updateHostProfile,
    syncHostBalance,
    setCurrentHost,
  });

  // Auto switch to calls section if an incoming call rings or connects
  useEffect(() => {
    if (activeCallEvent?.status === "ringing" || activeCallEvent?.status === "connected") {
      setActiveSection("calls");
    }
  }, [activeCallEvent?.status]);

  const [serverRecentCalls, setServerRecentCalls] = useState([]);

  const hydrateDashboardCalls = useCallback((recentCalls) => {
    if (!Array.isArray(recentCalls)) return;
    setServerRecentCalls(recentCalls.map(normalizeServerRecentCall).filter(Boolean));
  }, []);

  useEffect(() => {
    if (!activeHost?.id) {
      setServerRecentCalls([]);
      return undefined;
    }
    let mounted = true;
    hostApi
      .getHostDashboard(activeHost.id)
      .then((dashRes) => {
        if (!mounted || !dashRes?.success) return;
        if (Array.isArray(dashRes.recentCalls)) {
          hydrateDashboardCalls(dashRes.recentCalls);
        }
        if (dashRes.host) {
          setCurrentHost?.((prev) =>
            prev && String(prev.id) === String(activeHost.id)
              ? {
                  ...prev,
                  ...dashRes.host,
                  ...dashRes.stats,
                  online: Boolean(prev.online ?? prev.isOnline ?? false),
                  isOnline: Boolean(prev.isOnline ?? prev.online ?? false),
                  walletBalance: dashRes.host.walletBalance ?? prev.walletBalance,
                }
              : prev
          );
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [activeHost?.id, hydrateDashboardCalls, setCurrentHost]);

  // Merged Call Ledger (Local + Central Store Transactions + Server DB Recent Calls)
  const mergedLedger = useMemo(() => {
    const storeTxForHost = !activeHost?.id
      ? []
      : (callTransactions || [])
          .filter(
            (tx) =>
              String(tx.hostId) === String(activeHost.id) ||
              (activeHost.name && tx.hostName === activeHost.name)
          )
          .map((tx) => ({
            id: tx.id || tx.callId,
            callId: tx.callId || tx.id,
            callerName: tx.userName || tx.callerName || "Caller",
            callerAvatar: DEFAULT_APP_AVATAR,
            time: tx.timestamp
              ? new Date(tx.timestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "Today",
            timestamp: tx.timestamp || null,
            type: tx.callType === "voice" ? "audio" : tx.callType || "video",
            duration: tx.duration ? `${tx.duration} mins` : `${Math.floor((tx.durationSeconds || 0) / 60)} mins`,
            durationSec: tx.durationSeconds || 0,
            earnings: tx.hostEarningsRupees || 0,
            status: "completed",
          }));

    const existingIds = new Set();
    const result = [];
    const appendUnique = (entry) => {
      if (!entry) return;
      const keyId = entry.callId || entry.id;
      if (keyId && existingIds.has(String(keyId))) return;
      if (entry.id) existingIds.add(String(entry.id));
      if (entry.callId) existingIds.add(String(entry.callId));
      result.push(entry);
    };

    // Authoritative server DB records take precedence over optimistic local call entries
    serverRecentCalls.forEach(appendUnique);
    storeTxForHost.forEach(appendUnique);
    callLedger.forEach(appendUnique);

    return result.sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return tb - ta;
    });
  }, [callLedger, callTransactions, serverRecentCalls, activeHost]);

  // Financial Analytics Computations (reconciled with authoritative backend IST stats on reload)
  const todayLedger = useMemo(() => {
    const todayDateStr = new Date().toDateString();
    return mergedLedger.filter((tx) => {
      if (!tx.timestamp) return false;
      const d = new Date(tx.timestamp);
      return !Number.isNaN(d.getTime()) && d.toDateString() === todayDateStr;
    });
  }, [mergedLedger]);

  const todayTotalEarnings = useMemo(() => {
    const localSum = todayLedger.reduce((sum, item) => sum + (Number(item.earnings) || 0), 0);
    return Math.max(localSum, Number(activeHost?.todayEarnings) || 0);
  }, [todayLedger, activeHost?.todayEarnings]);

  const formattedTodayEarnings = useMemo(() => {
    const val = Number(todayTotalEarnings);
    if (isNaN(val) || !val) return "0.00";
    return Number(val.toFixed(2)).toFixed(2);
  }, [todayTotalEarnings]);

  const lifetimeEarnings = useMemo(() => {
    return Math.max(
      Number(activeHost?.totalEarned) || 0,
      Number(activeHost?.walletBalance) || 0,
      todayTotalEarnings
    );
  }, [activeHost?.totalEarned, activeHost?.walletBalance, todayTotalEarnings]);

  const todayTalktimeMinutes = useMemo(() => {
    const ledgerSeconds = todayLedger.reduce((sum, item) => sum + (item.durationSec || 0), 0);
    const ledgerMins = Number((ledgerSeconds / 60).toFixed(2));
    return Number(Math.max(ledgerMins, Number(activeHost?.todayMinutes) || 0).toFixed(2));
  }, [todayLedger, activeHost?.todayMinutes]);

  const todayCallsCount = useMemo(
    () => Math.max(todayLedger.length, Number(activeHost?.todayCallCount) || 0),
    [todayLedger.length, activeHost?.todayCallCount]
  );
  const videoCallsCount = useMemo(() => mergedLedger.filter((c) => c.type === "video").length, [mergedLedger]);
  const audioCallsCount = useMemo(() => mergedLedger.filter((c) => c.type === "audio").length, [mergedLedger]);

  // Filtered Call Ledger List
  const filteredCallLedger = useMemo(() => {
    return mergedLedger.filter((call) => {
      if (ledgerFilter !== "all" && call.type !== ledgerFilter) return false;
      if (searchCaller.trim()) {
        const q = searchCaller.toLowerCase();
        return call.callerName.toLowerCase().includes(q);
      }
      return true;
    });
  }, [mergedLedger, ledgerFilter, searchCaller]);

  // UI Menus & Popovers
  const [hostTopMenuOpen, setHostTopMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [audioMoreMenuOpen, setAudioMoreMenuOpen] = useState(false);

  const statusDropdownRef = useRef(null);
  const moreMenuRef = useRef(null);
  const audioMoreMenuRef = useRef(null);
  const hostTopMenuRef = useRef(null);
  const setStatusDropdownOpenRef = useRef(hostStatus.setStatusDropdownOpen);
  setStatusDropdownOpenRef.current = hostStatus.setStatusDropdownOpen;

  // Click outside to dismiss menus
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(e.target)) {
        setStatusDropdownOpenRef.current?.(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMoreMenuOpen(false);
      }
      if (audioMoreMenuRef.current && !audioMoreMenuRef.current.contains(e.target)) {
        setAudioMoreMenuOpen(false);
      }
      if (hostTopMenuRef.current && !hostTopMenuRef.current.contains(e.target)) {
        setHostTopMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  // Socket signaling registration
  const acquireCallLockRef = useRef(acquireCallLock);
  acquireCallLockRef.current = acquireCallLock;
  const incomingOfferRefHolder = useRef(hostWebRTC.incomingOfferRef);
  incomingOfferRefHolder.current = hostWebRTC.incomingOfferRef;
  const handleIceCandidateRef = useRef(hostWebRTC.handleIceCandidate);
  handleIceCandidateRef.current = hostWebRTC.handleIceCandidate;
  const clearPendingIceCandidatesRef = useRef(hostWebRTC.clearPendingIceCandidates);
  clearPendingIceCandidatesRef.current = hostWebRTC.clearPendingIceCandidates;
  const applyEarningsUpdateRef = useRef(hostCalls.applyEarningsUpdate);
  applyEarningsUpdateRef.current = hostCalls.applyEarningsUpdate;
  const applySettledCallUpdateRef = useRef(hostCalls.applySettledCallUpdate);
  applySettledCallUpdateRef.current = hostCalls.applySettledCallUpdate;
  cleanupCallWebRTCRef.current = cleanupCallWebRTC;
  handleEndActiveCallRef.current = hostCalls.handleEndActiveCall;

  useEffect(() => {
    if (!activeHost?.id) return;

    hostSocket.connectHost(activeHostRef.current);

    const unsubIncoming = hostSocket.subscribeIncomingCall((data) => {
      clearPendingIceCandidatesRef.current?.();
      if (incomingOfferRefHolder.current) {
        incomingOfferRefHolder.current.current = data.offer;
      }
      if (acquireCallLockRef.current) {
        acquireCallLockRef.current({
          callId: data.callId || `call_${Date.now()}`,
          callerId: data.callerId || data.fromCallerId || "user",
          callerName: data.callerName || "Caller",
          callerImage: DEFAULT_APP_AVATAR,
          callerVip: data.callerVip || false,
          callerVipLevel: data.callerVipLevel || "",
          hostId: activeHostRef.current?.id,
          type: data.callType === "audio" || data.callType === "voice" ? "audio" : "video",
        });
      }
    });

    const unsubIce = hostSocket.subscribeIceCandidate((data) => {
      handleIceCandidateRef.current?.(data.candidate);
    });

    const unsubEarnings = hostSocket.subscribeCallEarningsUpdated((data) => {
      applyEarningsUpdateRef.current?.(data);
    });

    const unsubEnd = hostSocket.subscribeCallEnded(() => {
      const currentCall = activeCallEventRef.current;
      if (currentCall?.status === "connected") {
        handleEndActiveCallRef.current?.({ fromRemote: true });
      } else if (currentCall?.status === "ringing") {
        cleanupCallWebRTCRef.current?.();
        endIncomingCallRef.current?.(activeHostRef.current?.id);
      } else {
        cleanupCallWebRTCRef.current?.();
      }
    });

    const unsubSettled = hostSocket.subscribeCallSettled(async (data) => {
      applySettledCallUpdateRef.current?.(data);
      if (typeof data?.hostWalletBalance === "number" && activeHostRef.current?.id) {
        syncHostBalance?.(activeHostRef.current.id, data.hostWalletBalance);
      }
      try {
        const dashRes = await hostApi.getHostDashboard();
        if (dashRes?.success) {
          if (Array.isArray(dashRes.recentCalls)) {
            hydrateDashboardCalls(dashRes.recentCalls);
          }
          if (dashRes.host) {
            setCurrentHost?.((prev) =>
              prev
                ? {
                    ...prev,
                    ...dashRes.host,
                    ...dashRes.stats,
                    online: Boolean(prev.online ?? prev.isOnline ?? false),
                    isOnline: Boolean(prev.isOnline ?? prev.online ?? false),
                    walletBalance: dashRes.host.walletBalance ?? prev.walletBalance,
                  }
                : dashRes.host
            );
          }
        }
      } catch {}
    });

    return () => {
      unsubIncoming();
      unsubIce();
      unsubEarnings();
      unsubEnd();
      unsubSettled();
    };
  }, [activeHost?.id, syncHostBalance, setCurrentHost, hydrateDashboardCalls]);

  // Safety & Moderation States
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportSuccessToast, setReportSuccessToast] = useState(false);
  const [selectedReportReason, setSelectedReportReason] = useState("Inappropriate Nudity / Indecency");
  const [selectedBlockReason, setSelectedBlockReason] = useState("Sexual Talking Report (Explicit Conversation)");
  const [reportNotes, setReportNotes] = useState("");

  const [showBlockConfirmModal, setShowBlockConfirmModal] = useState(false);
  const [blockSuccessToast, setBlockSuccessToast] = useState(false);

  // Safety Report Handler (100% Backend-Authoritative /api/auth/report)
  const handleSubmitSafetyReportAndDisconnect = useCallback(async () => {
    const callerId = activeCallEvent?.callerId || "user";
    const callerName = activeCallEvent?.callerName || "Caller";
    const durationHHMMSS = formatDurationHHMMSS(hostCalls.callSeconds);
    const reasonFinal = selectedReportReason || "Inappropriate Nudity / Indecency";

    // Notify signaling server immediately so per-second billing stops and caller disconnects
    if (activeCallEvent?.callId || callerId) {
      hostSocket.endCall({ to: callerId, callId: activeCallEvent?.callId || null });
    }
    cleanupCallWebRTC();
    if (endIncomingCall) endIncomingCall(activeHost?.id);

    let reportMessage = "🚨 User reported to Admin moderation team. Your safety is our priority.";
    try {
      const reportRes = await authApi.reportIncident({
        reportedUserId: callerId,
        reason: reasonFinal,
        callId: activeCallEvent?.callId || null,
        notes: reportNotes.trim(),
      });
      if (reportRes?.message) {
        reportMessage = `🚨 ${reportRes.message}`;
      }
    } catch (err) {
      reportMessage = `⚠️ Report logged locally; server notice: ${err?.message || "Try again later."}`;
    }

    const incidentLedgerEntry = {
      id: `rep_call_${Date.now()}`,
      callerName,
      callerAvatar: DEFAULT_APP_AVATAR,
      type: activeCallEvent?.type || "video",
      time: "Today, Just now",
      timestamp: new Date().toISOString(),
      duration: `${durationHHMMSS} (Reported)`,
      durationSec: hostCalls.callSeconds,
      earnings: hostCalls.currentEarnedOnCall,
      status: "reported",
    };

    handleCallLedgerUpdate(incidentLedgerEntry);

    triggerHaptic([30, 80, 40]);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([200, 100, 200]);
    }

    setShowReportModal(false);
    setSelectedReportReason("Inappropriate Nudity / Indecency");
    setReportNotes("");

    setAvailabilityFeedback({
      message: reportMessage,
      type: "reported",
    });
    setReportSuccessToast(true);
    setTimeout(() => {
      setReportSuccessToast(false);
    }, 5000);
  }, [
    activeCallEvent,
    activeHost?.id,
    hostCalls.callSeconds,
    hostCalls.currentEarnedOnCall,
    cleanupCallWebRTC,
    endIncomingCall,
    handleCallLedgerUpdate,
    reportNotes,
    selectedReportReason,
    setAvailabilityFeedback,
  ]);

  // Block Caller Handler (100% Backend-Authoritative /api/auth/block-user)
  const handleConfirmBlockCaller = useCallback(async () => {
    triggerHaptic([30, 80, 50]);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([200, 100, 200]);
    }

    const callerId = activeCallEvent?.callerId || "user";
    const callerName = activeCallEvent?.callerName || "Caller";
    const callerAvatar = DEFAULT_APP_AVATAR;
    const callType = activeCallEvent?.type || "video";
    const durationHHMMSS = formatDurationHHMMSS(hostCalls.callSeconds);
    const callerIp = activeCallEvent?.callerIp || "";
    const callerSession = activeCallEvent?.callId || "";

    // Notify signaling server immediately so per-second billing stops and caller disconnects
    if (activeCallEvent?.callId || callerId) {
      hostSocket.endCall({ to: callerId, callId: activeCallEvent?.callId || null });
    }
    cleanupCallWebRTC();
    if (endIncomingCall) endIncomingCall(activeHost?.id);

    const blockReasonText = selectedBlockReason || "Inappropriate behavior during call";

    const serverBlockRes = await reportAndBlockUser({
      userId: callerId,
      hostId: activeHost?.id,
      reason: blockReasonText,
      ip: callerIp,
      session: callerSession,
    }).catch(() => ({ success: false }));

    if (blockCaller) {
      blockCaller({
        hostId: activeHost?.id,
        userId: callerId,
        reason: blockReasonText,
        autoBanned: Boolean(serverBlockRes?.autoBanned),
      });
    }

    const blockedEntry = {
      id: `blk_${Date.now()}`,
      callerName,
      callerAvatar,
      type: callType,
      time: "Today, Just now",
      timestamp: new Date().toISOString(),
      duration: `${durationHHMMSS} (Blocked)`,
      durationSec: hostCalls.callSeconds,
      earnings: hostCalls.currentEarnedOnCall,
      status: "blocked",
      reason: blockReasonText,
    };

    handleCallLedgerUpdate(blockedEntry);

    setShowBlockConfirmModal(false);
    setBlockSuccessToast(true);
    setAvailabilityFeedback({
      message: serverBlockRes?.message || `Caller blocked: ${blockReasonText}`,
      type: "reported",
    });
    setTimeout(() => {
      setBlockSuccessToast(false);
    }, 4500);
  }, [
    activeCallEvent,
    activeHost?.id,
    hostCalls.callSeconds,
    hostCalls.currentEarnedOnCall,
    cleanupCallWebRTC,
    endIncomingCall,
    selectedBlockReason,
    blockCaller,
    handleCallLedgerUpdate,
    setAvailabilityFeedback,
  ]);

  // Security PIN State & Handler
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [newPinInput, setNewPinInput] = useState("");
  const [confirmPinInput, setConfirmPinInput] = useState("");
  const [showNewPin, setShowNewPin] = useState(false);
  const [pinChangeError, setPinChangeError] = useState("");
  const [pinSuccessToast, setPinSuccessToast] = useState(false);

  const handleChangePinSubmit = useCallback(async (e) => {
    if (e) e.preventDefault();
    setPinChangeError("");
    const cleanPin = newPinInput.trim();
    const cleanConfirm = confirmPinInput.trim();

    if (!cleanPin || cleanPin.length < 4) {
      setPinChangeError("Security PIN must be at least 4 digits.");
      triggerHaptic(20);
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setPinChangeError("New PIN and Confirmation PIN do not match.");
      triggerHaptic(20);
      return;
    }
    if (!updateHostProfile || !activeHost?.id) {
      setPinChangeError("Unable to update Security PIN. Please try again.");
      return;
    }

    triggerHaptic([15, 30]);
    try {
      const res = await updateHostProfile(activeHost.id, { pin: cleanPin });
      if (res?.success === false) {
        setPinChangeError(res.message || "Failed to update Security PIN.");
        return;
      }

      setNewPinInput("");
      setConfirmPinInput("");
      setShowChangePinModal(false);
      setPinSuccessToast(true);
      setTimeout(() => setPinSuccessToast(false), 3500);
    } catch (err) {
      setPinChangeError(err?.message || "Failed to update Security PIN.");
    }
  }, [newPinInput, confirmPinInput, activeHost?.id, updateHostProfile]);

  const openChangePinModal = useCallback(() => {
    setNewPinInput("");
    setConfirmPinInput("");
    setPinChangeError("");
    setShowChangePinModal(true);
  }, []);

  // Profile Photo Upload State & Handler
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [photoDraft, setPhotoDraft] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [isUploadingHostPhoto, setIsUploadingHostPhoto] = useState(false);
  const [photoSuccessToast, setPhotoSuccessToast] = useState(false);

  const openPhotoModal = useCallback(() => {
    setPhotoDraft(activeHostAvatar);
    setPhotoError("");
    setShowPhotoModal(true);
  }, [activeHostAvatar]);

  const handleSavePhoto = useCallback(async () => {
    if (!photoDraft || !updateHostProfile || !activeHost?.id || isUploadingHostPhoto) return;
    triggerHaptic(15);
    setPhotoError("");
    setIsUploadingHostPhoto(true);
    try {
      const res = await updateHostProfile(activeHost.id, {
        avatar: photoDraft,
        image: photoDraft,
      });
      if (res?.success === false) {
        setPhotoError(res.message || "Failed to update profile photo.");
        return;
      }

      setShowPhotoModal(false);
      setPhotoSuccessToast(true);
      setTimeout(() => setPhotoSuccessToast(false), 3500);
    } catch (err) {
      setPhotoError(err?.message || "Failed to update profile photo.");
    } finally {
      setIsUploadingHostPhoto(false);
    }
  }, [photoDraft, activeHost?.id, updateHostProfile, isUploadingHostPhoto]);

  return {
    navigate,
    store,
    activeHost,
    activeHostAvatar,
    activeSection,
    handleSwitchSection,
    hostStatus,
    hostWebRTC,
    hostCalls,
    hostPayouts,
    // Ledger & Stats
    callLedger,
    mergedLedger,
    filteredCallLedger,
    ledgerFilter,
    setLedgerFilter,
    searchCaller,
    setSearchCaller,
    todayTotalEarnings,
    formattedTodayEarnings,
    lifetimeEarnings,
    todayTalktimeMinutes,
    todayCallsCount,
    videoCallsCount,
    audioCallsCount,
    // Menus
    hostTopMenuOpen,
    setHostTopMenuOpen,
    moreMenuOpen,
    setMoreMenuOpen,
    audioMoreMenuOpen,
    setAudioMoreMenuOpen,
    statusDropdownRef,
    moreMenuRef,
    audioMoreMenuRef,
    hostTopMenuRef,
    // Modals
    showReportModal,
    setShowReportModal,
    reportSuccessToast,
    selectedReportReason,
    setSelectedReportReason,
    reportNotes,
    setReportNotes,
    handleSubmitSafetyReportAndDisconnect,
    showBlockConfirmModal,
    setShowBlockConfirmModal,
    blockSuccessToast,
    selectedBlockReason,
    setSelectedBlockReason,
    handleConfirmBlockCaller,
    // PIN
    showChangePinModal,
    setShowChangePinModal,
    newPinInput,
    setNewPinInput,
    confirmPinInput,
    setConfirmPinInput,
    showNewPin,
    setShowNewPin,
    pinChangeError,
    setPinChangeError,
    pinSuccessToast,
    openChangePinModal,
    handleChangePinSubmit,
    // Photo
    showPhotoModal,
    setShowPhotoModal,
    photoDraft,
    setPhotoDraft,
    photoError,
    setPhotoError,
    isUploadingHostPhoto,
    setIsUploadingHostPhoto,
    photoSuccessToast,
    openPhotoModal,
    handleSavePhoto,
    // Auth
    logoutHost,
  };
}

export default useHostDashboard;
