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
import hostApi from "../../services/host/hostApi";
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
  upiId: "",
  accountHolderName: "",
  bankAccount: "",
  bankAccountLast4: "",
  maskedBankAccount: "",
  ifsc: "",
  payoutVerified: false,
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
    duration: formatTimerDisplay(durationSec),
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

  // Honor explicit dashboard section passed via router navigation state
  useEffect(() => {
    const requestedSection = location.state?.section;
    if (requestedSection === "calls" || requestedSection === "about") {
      setActiveSection(requestedSection);
      try {
        localStorage.setItem("rosesparke_host_active_section", requestedSection);
      } catch {
        // ignore
      }
    }
  }, [location.state?.section]);

  const isOnDashboardRoute =
    String(location.pathname || "").replace(/\/+$/, "").toLowerCase() === "/host/dashboard";
  const effectiveMediaSection = isOnDashboardRoute ? activeSection : "about";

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

  // WebRTC Hook (stays mounted inside HostWorkspaceLayout across all /host/* routes)
  const hostWebRTC = useHostWebRTC({
    isAudioExperience,
    isHostOnline: hostStatus.isHostOnline,
    activeSection: effectiveMediaSection,
    activeCallStatus: activeCallEvent?.status,
    activeCallId: activeCallEvent?.callId || null,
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
    onUnmountActiveCall: () => {
      const currentCall = activeCallEventRef.current;
      if (currentCall?.status === "connected" || currentCall?.status === "ringing") {
        if (currentCall.callerId || currentCall.callId) {
          hostSocket.endCall({
            to: currentCall.callerId || null,
            callId: currentCall.callId || null,
          });
        }
        endIncomingCallRef.current?.(activeHostRef.current?.id);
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

  // Host Payouts Hook (Cashfree Reverse Penny Drop + 1-Click Full-Balance Instant Withdrawal)
  const hostPayouts = useHostPayouts({
    activeHost,
    syncHostBalance,
    setCurrentHost,
  });

  // Auto switch to calls section AND navigate to dashboard if an incoming call rings on a sub-page
  useEffect(() => {
    if (activeCallEvent?.status === "ringing" || activeCallEvent?.status === "connected") {
      setActiveSection("calls");
      if (
        activeCallEvent.status === "ringing" &&
        location.pathname !== "/host/dashboard"
      ) {
        navigate("/host/dashboard");
      }
    }
  }, [activeCallEvent?.status, location.pathname, navigate]);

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
          const serverOnline = Boolean(dashRes.host.isOnline ?? dashRes.host.online ?? false);
          setCurrentHost?.((prev) =>
            prev && String(prev.id) === String(activeHost.id)
              ? {
                  ...prev,
                  ...dashRes.host,
                  ...dashRes.stats,
                  online: serverOnline,
                  isOnline: serverOnline,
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
          .filter((tx) => String(tx.hostId) === String(activeHost.id))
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
            duration: tx.duration || formatTimerDisplay(tx.durationSeconds || 0),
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

  // Financial Analytics Computations (aligned to Asia/Kolkata IST day matching backend)
  const todayLedger = useMemo(() => {
    const toIstDateKey = (value) => {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    };
    const todayIstKey = toIstDateKey(new Date());
    return mergedLedger.filter((tx) => {
      if (!tx.timestamp) return false;
      return toIstDateKey(tx.timestamp) === todayIstKey;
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

  const todayCompletedLedger = useMemo(
    () => todayLedger.filter((tx) => tx.status === "completed"),
    [todayLedger]
  );

  const todayCallsCount = useMemo(
    () => Math.max(todayCompletedLedger.length, Number(activeHost?.todayCallCount) || 0),
    [todayCompletedLedger.length, activeHost?.todayCallCount]
  );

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

  const moreMenuRef = useRef(null);
  const audioMoreMenuRef = useRef(null);
  const hostTopMenuRef = useRef(null);

  // Click outside to dismiss menus
  useEffect(() => {
    const handleClickOutside = (e) => {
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
          callerId: data.callerId || data.fromCallerId || "",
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
      const currentCallId = activeCallEventRef.current?.callId;
      if (data?.callId && currentCallId && String(data.callId) !== String(currentCallId)) {
        return;
      }
      handleIceCandidateRef.current?.(data.candidate);
    });

    const unsubEarnings = hostSocket.subscribeCallEarningsUpdated((data) => {
      applyEarningsUpdateRef.current?.(data);
    });

    const unsubEnd = hostSocket.subscribeCallEnded((data) => {
      const currentCall = activeCallEventRef.current;
      if (data?.callId && currentCall?.callId && String(data.callId) !== String(currentCall.callId)) {
        return;
      }
      if (currentCall?.status === "connected") {
        handleEndActiveCallRef.current?.({ fromRemote: true, reason: data?.reason || null });
      } else if (currentCall?.status === "ringing") {
        cleanupCallWebRTCRef.current?.();
        endIncomingCallRef.current?.(activeHostRef.current?.id);
      } else {
        cleanupCallWebRTCRef.current?.();
      }
    });

    const unsubForceDisconnect = hostSocket.subscribeForceDisconnect((data) => {
      const currentCall = activeCallEventRef.current;
      if (data?.callId && currentCall?.callId && String(data.callId) !== String(currentCall.callId)) {
        return;
      }
      if (data?.message) {
        setAvailabilityFeedback({
          message: data.message,
          type: "offline",
        });
      }
      if (currentCall?.status === "connected") {
        handleEndActiveCallRef.current?.({ fromRemote: true, reason: data?.reason || null });
      } else if (currentCall?.status === "ringing") {
        cleanupCallWebRTCRef.current?.();
        endIncomingCallRef.current?.(activeHostRef.current?.id);
      } else {
        cleanupCallWebRTCRef.current?.();
      }
    });

    const unsubSettled = hostSocket.subscribeCallSettled(async (data) => {
      applySettledCallUpdateRef.current?.(data);
      const currentId = activeHostRef.current?.id;
      if (typeof data?.hostWalletBalance === "number" && currentId) {
        syncHostBalance?.(currentId, data.hostWalletBalance);
      }
      try {
        const dashRes = await hostApi.getHostDashboard(currentId || "");
        if (dashRes?.success) {
          if (Array.isArray(dashRes.recentCalls)) {
            hydrateDashboardCalls(dashRes.recentCalls);
          }
          if (dashRes.host) {
            const serverOnline = Boolean(dashRes.host.isOnline ?? dashRes.host.online ?? false);
            setCurrentHost?.((prev) =>
              prev
                ? {
                    ...prev,
                    ...dashRes.host,
                    ...dashRes.stats,
                    online: serverOnline,
                    isOnline: serverOnline,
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
      unsubForceDisconnect();
      unsubSettled();
    };
  }, [activeHost?.id, syncHostBalance, setCurrentHost, hydrateDashboardCalls, setAvailabilityFeedback]);

  // Safety & Moderation States
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportSuccessToast, setReportSuccessToast] = useState(false);
  const [selectedReportReason, setSelectedReportReason] = useState("");
  const [selectedBlockReason, setSelectedBlockReason] = useState("Inappropriate Sexual Conduct");
  const [reportNotes, setReportNotes] = useState("");

  const [showBlockConfirmModal, setShowBlockConfirmModal] = useState(false);
  const [blockSuccessToast, setBlockSuccessToast] = useState(false);

  const reportToastTimerRef = useRef(null);
  const blockToastTimerRef = useRef(null);
  const pinToastTimerRef = useRef(null);
  const photoToastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (reportToastTimerRef.current) clearTimeout(reportToastTimerRef.current);
      if (blockToastTimerRef.current) clearTimeout(blockToastTimerRef.current);
      if (pinToastTimerRef.current) clearTimeout(pinToastTimerRef.current);
      if (photoToastTimerRef.current) clearTimeout(photoToastTimerRef.current);
    };
  }, []);

  // Reset visual-only report reason if call is Audio
  useEffect(() => {
    if (isAudioExperience && selectedReportReason === "nudity") {
      setSelectedReportReason("");
    }
  }, [isAudioExperience, selectedReportReason]);

  // Safety Report Handler (100% Backend-Authoritative /api/auth/report using Host Bearer token)
  const handleSubmitSafetyReportAndDisconnect = useCallback(async () => {
    const callerId = activeCallEvent?.callerId || "";
    if (!callerId) {
      setShowReportModal(false);
      setAvailabilityFeedback({
        message: "No active caller to report. Contact support for offline complaints.",
        type: "reported",
      });
      return;
    }

    const callerName = activeCallEvent?.callerName || "Caller";
    const durationHHMMSS = formatDurationHHMMSS(hostCalls.callSeconds);
    const reasonFinal = selectedReportReason || "Harassment or Policy Violation";

    // Immediately release local media tracks for privacy, record report on backend FIRST, then terminate signaling
    cleanupCallWebRTC();

    let reportSucceeded = false;
    let reportMessage = "🚨 User reported to Admin moderation team. Your safety is our priority.";
    try {
      const reportRes = await hostApi.reportIncident({
        reportedUserId: callerId,
        reason: reasonFinal,
        callId: activeCallEvent?.callId || null,
        notes: reportNotes.trim(),
      });
      if (reportRes?.success) {
        reportSucceeded = true;
        if (reportRes.message) {
          reportMessage = `🚨 ${reportRes.message}`;
        }
      } else {
        reportMessage = `⚠️ Call ended, but report could not be saved: ${reportRes?.message || "Please try again."}`;
      }
    } catch (err) {
      reportMessage = `⚠️ Call ended, but report could not be saved: ${err?.message || "Network error."}`;
    }

    hostSocket.endCall({ to: callerId, callId: activeCallEvent?.callId || null });
    if (endIncomingCall) endIncomingCall(activeHost?.id);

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
    setSelectedReportReason("");
    setReportNotes("");

    setAvailabilityFeedback({
      message: reportMessage,
      type: "reported",
    });
    if (reportSucceeded) {
      setReportSuccessToast(true);
      if (reportToastTimerRef.current) clearTimeout(reportToastTimerRef.current);
      reportToastTimerRef.current = setTimeout(() => {
        setReportSuccessToast(false);
      }, 5000);
    }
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

  // Block Caller Handler (100% Backend-Authoritative /api/auth/block-user using Host Bearer token)
  const handleConfirmBlockCaller = useCallback(async () => {
    const callerId = activeCallEvent?.callerId || "";
    if (!callerId) {
      setShowBlockConfirmModal(false);
      setAvailabilityFeedback({
        message: "No active caller to block.",
        type: "reported",
      });
      return;
    }

    triggerHaptic([30, 80, 50]);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([200, 100, 200]);
    }

    const callerName = activeCallEvent?.callerName || "Caller";
    const callerAvatar = DEFAULT_APP_AVATAR;
    const callType = activeCallEvent?.type || "video";
    const durationHHMMSS = formatDurationHHMMSS(hostCalls.callSeconds);
    const callerIp = activeCallEvent?.callerIp || "";
    const callerSession = activeCallEvent?.callId || "";

    // Release local media immediately for host privacy, persist block BEFORE ending signaling (prevents 403 race)
    cleanupCallWebRTC();

    const blockReasonText = selectedBlockReason || "Inappropriate behavior during call";

    const serverBlockRes = await hostApi
      .blockUser({
        userId: callerId,
        hostId: activeHost?.id,
        reason: blockReasonText,
        ip: callerIp,
        session: callerSession,
      })
      .catch((err) => ({ success: false, message: err?.message }));

    hostSocket.endCall({ to: callerId, callId: activeCallEvent?.callId || null });
    if (endIncomingCall) endIncomingCall(activeHost?.id);

    const blockSucceeded = Boolean(serverBlockRes?.success);

    if (blockSucceeded && blockCaller) {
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
    if (blockSucceeded) {
      setBlockSuccessToast(true);
      if (blockToastTimerRef.current) clearTimeout(blockToastTimerRef.current);
      blockToastTimerRef.current = setTimeout(() => {
        setBlockSuccessToast(false);
      }, 4500);
    }
    setAvailabilityFeedback({
      message: blockSucceeded
        ? serverBlockRes?.message || `Caller blocked: ${blockReasonText}`
        : `⚠️ Call ended, but blocking failed on server: ${serverBlockRes?.message || "Please contact support."}`,
      type: "reported",
    });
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
  const [currentPinInput, setCurrentPinInput] = useState("");
  const [newPinInput, setNewPinInput] = useState("");
  const [confirmPinInput, setConfirmPinInput] = useState("");
  const [showNewPin, setShowNewPin] = useState(false);
  const [pinChangeError, setPinChangeError] = useState("");
  const [pinSuccessToast, setPinSuccessToast] = useState(false);

  const handleChangePinSubmit = useCallback(async (e) => {
    if (e) e.preventDefault();
    setPinChangeError("");
    const cleanCurrentPin = currentPinInput.trim();
    const cleanPin = newPinInput.trim();
    const cleanConfirm = confirmPinInput.trim();

    if (!cleanCurrentPin) {
      setPinChangeError("Please enter your current Security PIN.");
      triggerHaptic(20);
      return;
    }
    if (!cleanPin || cleanPin.length < 4 || cleanPin.length > 12) {
      setPinChangeError("Security PIN must be between 4 and 12 characters.");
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
      const res = await updateHostProfile(activeHost.id, {
        currentPin: cleanCurrentPin,
        pin: cleanPin,
      });
      if (res?.success === false) {
        setPinChangeError(res.message || "Failed to update Security PIN.");
        return;
      }

      setCurrentPinInput("");
      setNewPinInput("");
      setConfirmPinInput("");
      setShowChangePinModal(false);
      setPinSuccessToast(true);
      if (pinToastTimerRef.current) clearTimeout(pinToastTimerRef.current);
      pinToastTimerRef.current = setTimeout(() => setPinSuccessToast(false), 3500);
    } catch (err) {
      setPinChangeError(err?.message || "Failed to update Security PIN.");
    }
  }, [currentPinInput, newPinInput, confirmPinInput, activeHost?.id, updateHostProfile]);

  const openChangePinModal = useCallback(() => {
    setCurrentPinInput("");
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
      if (photoToastTimerRef.current) clearTimeout(photoToastTimerRef.current);
      photoToastTimerRef.current = setTimeout(() => setPhotoSuccessToast(false), 3500);
    } catch (err) {
      setPhotoError(err?.message || "Failed to update profile photo.");
    } finally {
      setIsUploadingHostPhoto(false);
    }
  }, [photoDraft, activeHost?.id, updateHostProfile, isUploadingHostPhoto]);

  // Safe Logout: terminate any active call, stop camera/mic tracks, await offline status, then log out
  const handleSafeLogout = useCallback(async () => {
    const currentCall = activeCallEventRef.current;
    if (currentCall?.status === "connected" || currentCall?.status === "ringing") {
      if (currentCall.callerId || currentCall.callId) {
        hostSocket.endCall({
          to: currentCall.callerId || null,
          callId: currentCall.callId || null,
        });
      }
      endIncomingCallRef.current?.(activeHostRef.current?.id);
    }
    cleanupCallWebRTCRef.current?.();
    if (activeHostRef.current?.id) {
      await hostApi
        .updateStatus(activeHostRef.current.id, { online: false, isOnline: false })
        .catch(() => {});
    }
    logoutHost?.();
    navigate("/host/login", { replace: true });
  }, [logoutHost, navigate]);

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
    // Menus
    hostTopMenuOpen,
    setHostTopMenuOpen,
    moreMenuOpen,
    setMoreMenuOpen,
    audioMoreMenuOpen,
    setAudioMoreMenuOpen,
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
    currentPinInput,
    setCurrentPinInput,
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
    handleSafeLogout,
  };
}

export default useHostDashboard;
