import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ShieldAlert,
  Search,
  X,
  Phone,
  Video,
  Coins,
  Receipt,
} from "lucide-react";

import {
  languages,
  sortUsersByLanguage,
} from "./config/packages";
import { canStartCall } from "./config/pricing";
import { useRoseSparkeStore } from "./context/RoseSparkeStore";
import authApi from "./services/authApi";
import socketService from "./services/socketService";
import { verifyPayment, checkOrderStatus } from "./services/paymentApi";
import {
  getRewards as fetchRewardsApi,
  claimReward as claimRewardApi,
} from "./services/rewardApi";

import Header from "./components/Header";
import UserCard from "./components/UserCard";
import UserProfileModal from "./components/UserProfileModal";
import HistorySection from "./components/HistorySection";
import HistoryDetailModal from "./components/HistoryDetailModal";
import CoinPackCard from "./components/CoinPackCard";
import BottomNavigation from "./components/BottomNavigation";
import CallModal from "./components/CallModal";
import CallEndSummaryModal from "./components/CallEndSummaryModal";
import InsufficientBalanceModal from "./components/InsufficientBalanceModal";
import PurchaseModal from "./components/PurchaseModal";
import AppDownloadModal from "./components/AppDownloadModal";
import RewardsBox from "./components/rewards/RewardsBox";
import RewardsModal from "./components/rewards/RewardsModal";
import WalletHistorySection from "./components/WalletHistorySection";
import ReportHostModal from "./components/ReportHostModal";
import Toast from "./components/Toast";

import { normalizeReward } from "./utils/rewardsManager";
import { triggerHaptic } from "./utils/haptics";
import { DEFAULT_APP_AVATAR } from "./utils/imageUpload";

const EMPTY_ARRAY = [];
const MAX_CALL_HISTORY = 100;
const INSTALL_PROMPT_EVENT = "rosesparke:installprompt";
const APP_INSTALLED_EVENT = "rosesparke:appinstalled";
const verifiedRedirectOrderIds = new Set();

function getHostOnlineStatus(host) {
  if (!host) return false;
  return Boolean(host.isOnline !== undefined ? host.isOnline : host.online);
}

function getHostServicePreference(host) {
  return String(host?.servicePreference || host?.serviceType || "both").toLowerCase();
}

export default function RoseSparkeFrontend() {
  const location = useLocation();
  const {
    authUser,
    userBalance,
    setUserBalance,
    coinPackages,
    callPricing,
    isConfigLoaded,
    configError,
    reloadConfig,
    hosts,
    activeCallEvent,
    acquireCallLock,
    releaseCallLock,
    updateHostStatus,
    isUserBanned,
    isUserBlockedByHost,
    recordCallTransaction,
    endIncomingCall,
    logoutUser,
    blockHost,
  } = useRoseSparkeStore();

  const [activeTab, setActiveTab] = useState(() =>
    location.state?.openTab === "store" || location.state?.openTab === "history"
      ? location.state.openTab
      : "discover"
  );
  const [storeSubTab, setStoreSubTab] = useState("packs");
  const [walletRefreshSeq, setWalletRefreshSeq] = useState(0);
  const [currentLanguage, setCurrentLanguage] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [usersList, setUsersList] = useState(() => (Array.isArray(hosts) ? hosts : []));
  const [historyData, setHistoryData] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  const [activeCall, setActiveCall] = useState(null);
  const [selectedProfileUser, setSelectedProfileUser] = useState(null);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState(null);
  const [reportTargetHost, setReportTargetHost] = useState(null);
  const [callEndSummary, setCallEndSummary] = useState(null);
  const [selectedPack, setSelectedPack] = useState(null);
  const [insufficientBalanceInfo, setInsufficientBalanceInfo] = useState(null);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [toast, setToast] = useState(null);
  const [rewardsList, setRewardsList] = useState([]);
  const [showRewardsModal, setShowRewardsModal] = useState(false);
  const [showBannedModal, setShowBannedModal] = useState(false);

  useEffect(() => {
    if (location.state?.openTab === "store" || location.state?.openTab === "history") {
      setActiveTab(location.state.openTab);
    }
  }, [location.state?.openTab]);

  const lastPaymentToastAtRef = useRef(0);
  const authUserRef = useRef(authUser);
  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  const currentUser = useMemo(() => {
    if (!authUser) return null;

    return {
      ...authUser,
      id: authUser.id || authUser._id,
      userCode: authUser.userCode || "",
      name: authUser.nickname || authUser.name || "",
      avatar: DEFAULT_APP_AVATAR,
      image: DEFAULT_APP_AVATAR,
      coinBalance: userBalance ?? authUser.coinBalance ?? 0,
    };
  }, [authUser, userBalance]);

  const authUserId = authUser?.id || authUser?._id || null;
  const coinBalance = userBalance ?? authUser?.coinBalance ?? 0;
  const hostList = Array.isArray(hosts) ? hosts : EMPTY_ARRAY;
  const isCurrentUserBanned = Boolean(
    authUser?.isBanned === true || (authUserId && isUserBanned?.(authUserId))
  );

  const blockedHostIdSet = useMemo(() => {
    const ids = Array.isArray(authUser?.blockedHostIds) ? authUser.blockedHostIds : [];
    return new Set(ids.map((id) => String(id)));
  }, [authUser?.blockedHostIds]);

  const masterLanguageMap = useMemo(
    () =>
      new Map(
        (Array.isArray(languages) ? languages : []).map((language) => [
          language.name.toLowerCase(),
          language,
        ])
      ),
    []
  );

  // Only list languages spoken by currently online, unblocked hosts
  const availableLanguages = useMemo(() => {
    const languageNames = new Set();

    hostList.forEach((host) => {
      if (!getHostOnlineStatus(host)) return;
      if (blockedHostIdSet.has(String(host.id || host._id))) return;
      if (!Array.isArray(host.languages)) return;

      host.languages.forEach((language) => {
        if (typeof language === "string" && language.trim()) {
          languageNames.add(language.trim());
        }
      });
    });

    return Array.from(languageNames)
      .map((name) => {
        const knownLanguage = masterLanguageMap.get(name.toLowerCase());
        return (
          knownLanguage || {
            code: name.toLowerCase(),
            name,
            nativeName: name,
            label: name,
          }
        );
      })
      .sort((first, second) => {
        if (first.name.toLowerCase() === "english") return -1;
        if (second.name.toLowerCase() === "english") return 1;
        return first.name.localeCompare(second.name);
      });
  }, [hostList, blockedHostIdSet, masterLanguageMap]);

  useEffect(() => {
    if (!currentLanguage || currentLanguage.code === "ALL") return;
    const stillAvailable = availableLanguages.some(
      (language) => language.name.toLowerCase() === currentLanguage.name?.toLowerCase()
    );
    if (!stillAvailable) {
      setCurrentLanguage(null);
    }
  }, [availableLanguages, currentLanguage]);

  useEffect(() => {
    setUsersList(hostList);
  }, [hostList]);

  const refreshCallHistory = useCallback(async () => {
    if (!authUserId) {
      setHistoryData([]);
      setIsLoadingHistory(false);
      return;
    }
    try {
      const res = await authApi.getCallHistory();
      if (res?.success && Array.isArray(res.history)) {
        setHistoryData(res.history.slice(0, MAX_CALL_HISTORY));
      }
    } catch (err) {
      console.warn("[CallHistory] Unable to fetch server call history:", err?.message);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [authUserId]);

  useEffect(() => {
    refreshCallHistory();
  }, [refreshCallHistory]);

  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  const clearToast = useCallback(() => {
    setToast(null);
  }, []);

  const showPaymentCreditedToast = useCallback(
    (coins) => {
      const now = Date.now();
      if (now - lastPaymentToastAtRef.current < 4000) return;
      lastPaymentToastAtRef.current = now;
      showToast(
        coins > 0
          ? `+${Number(coins).toLocaleString()} coins added to your wallet!`
          : "Payment verified and wallet balance synced.",
        coins > 0 ? "coins" : "success"
      );
    },
    [showToast]
  );

  const refreshRewards = useCallback(async () => {
    if (!authUserId) {
      setRewardsList([]);
      return;
    }
    try {
      const res = await fetchRewardsApi();
      const normalized = Array.isArray(res?.rewards)
        ? res.rewards.map(normalizeReward).filter(Boolean)
        : [];
      setRewardsList(normalized);
    } catch (err) {
      console.warn("[Rewards] Unable to fetch server rewards:", err?.message);
    }
  }, [authUserId]);

  useEffect(() => {
    refreshRewards();
  }, [refreshRewards]);

  // Handle Cashfree mobile UPI redirect return (?order_id=...) safely under StrictMode
  useEffect(() => {
    if (!authUserId || typeof window === "undefined") return undefined;
    const params = new URLSearchParams(window.location.search);
    const redirectOrderId = params.get("order_id");
    if (!redirectOrderId || verifiedRedirectOrderIds.has(redirectOrderId)) {
      return undefined;
    }

    verifiedRedirectOrderIds.add(redirectOrderId);
    params.delete("order_id");
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}${window.location.hash}`;
    window.history.replaceState({}, document.title, cleanUrl);

    (async () => {
      try {
        let result = null;
        try {
          result = await verifyPayment({
            orderId: redirectOrderId,
            paymentMethod: "Cashfree Redirect",
          });
        } catch {
          result = await checkOrderStatus(redirectOrderId);
        }

        if (typeof result?.newBalance === "number" && Number.isFinite(result.newBalance)) {
          setUserBalance?.(result.newBalance);
        }

        const normalizedStatus = String(
          result?.order?.status || result?.status || ""
        ).toUpperCase();
        const isPaid = Boolean(result?.isPaid || normalizedStatus === "PAID");

        if (isPaid) {
          const coins = Number(result?.coinsAdded ?? result?.order?.coins ?? 0);
          showPaymentCreditedToast(coins);
        } else if (normalizedStatus === "FAILED" || normalizedStatus === "EXPIRED") {
          showToast("Payment failed or expired. Please try again.", "error");
        } else {
          showToast(
            "Payment is pending confirmation. Your wallet will update once confirmed.",
            "info"
          );
        }
      } catch (err) {
        showToast(
          err?.message || "Unable to verify payment status after redirect.",
          "warning"
        );
      }
    })();

    return undefined;
  }, [authUserId, setUserBalance, showPaymentCreditedToast, showToast]);

  // Listen to real-time Socket.IO wallet & call settlement updates
  useEffect(() => {
    if (!authUserId) return undefined;

    const latestUser = authUserRef.current || { id: authUserId };
    socketService.connect({
      ...latestUser,
      id: authUserId,
      role: latestUser.role || "client",
    });

    const handleWalletUpdated = (data) => {
      if (typeof data?.coinBalance === "number" && Number.isFinite(data.coinBalance)) {
        setUserBalance?.(data.coinBalance);
      }
      if (data?.source === "payment" && Number(data?.coinsAdded) > 0) {
        showPaymentCreditedToast(Number(data.coinsAdded));
      }
    };

    const handleCallSettled = (data) => {
      if (
        typeof data?.callerRemainingBalance === "number" &&
        Number.isFinite(data.callerRemainingBalance)
      ) {
        setUserBalance?.(data.callerRemainingBalance);
      }
      setCallEndSummary((prev) => {
        if (!prev) return prev;
        if (data?.callId && prev.callId && String(data.callId) !== String(prev.callId)) {
          return prev;
        }
        const settledSec =
          typeof data?.durationSeconds === "number" && Number.isFinite(data.durationSeconds)
            ? Math.max(0, Math.floor(data.durationSeconds))
            : prev.durationSeconds;
        const mins = Math.floor((settledSec || 0) / 60);
        const secs = (settledSec || 0) % 60;
        const formattedDuration = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
        return {
          ...prev,
          duration: formattedDuration,
          durationSeconds: settledSec,
          billedSeconds:
            typeof data?.billedSeconds === "number" ? data.billedSeconds : prev.billedSeconds,
          billedMinutes:
            typeof data?.billedMinutes === "number" ? data.billedMinutes : prev.billedMinutes,
          coinsDeducted:
            typeof data?.coinsDeducted === "number" ? data.coinsDeducted : prev.coinsDeducted,
          customerAmount:
            typeof data?.netBilledRupees === "number" ? data.netBilledRupees : prev.customerAmount,
          totalBilledRupees:
            typeof data?.netBilledRupees === "number"
              ? data.netBilledRupees
              : prev.totalBilledRupees,
          remainingBalance:
            typeof data?.callerRemainingBalance === "number"
              ? data.callerRemainingBalance
              : prev.remainingBalance,
          serverSynced: true,
        };
      });
      if (data?.rewardCreated) {
        refreshRewards();
      }
      refreshCallHistory();
    };

    const handleForceDisconnectNotice = (data) => {
      if (data?.reason === "account_banned") {
        setShowBannedModal(true);
      }
    };

    socketService.on("wallet:balance-updated", handleWalletUpdated);
    socketService.on("call:settled", handleCallSettled);
    socketService.on("call:force-disconnect", handleForceDisconnectNotice);

    return () => {
      socketService.off("wallet:balance-updated", handleWalletUpdated);
      socketService.off("call:settled", handleCallSettled);
      socketService.off("call:force-disconnect", handleForceDisconnectNotice);
    };
  }, [authUserId, setUserBalance, showPaymentCreditedToast, refreshRewards, refreshCallHistory]);

  useEffect(() => {
    if (window.__deferredInstallPrompt) {
      setInstallPrompt(window.__deferredInstallPrompt);
    }

    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      window.__deferredInstallPrompt = event;
      setInstallPrompt(event);
    };

    const handleInstallPrompt = (event) => {
      if (event.detail) setInstallPrompt(event.detail);
    };

    const handleAppInstalled = () => {
      window.__deferredInstallPrompt = null;
      setInstallPrompt(null);
      setShowDownloadModal(false);
      showToast("RoseSparke app installed on your device.", "success");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener(INSTALL_PROMPT_EVENT, handleInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener(APP_INSTALLED_EVENT, handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener(INSTALL_PROMPT_EVENT, handleInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener(APP_INSTALLED_EVENT, handleAppInstalled);
    };
  }, [showToast]);

  useEffect(() => {
    if (isCurrentUserBanned) {
      setShowBannedModal(true);
    }
  }, [isCurrentUserBanned]);

  const releaseHostCall = useCallback(
    (hostId, { clearBusy = true } = {}) => {
      if (!hostId) return;

      if (typeof releaseCallLock === "function") {
        releaseCallLock(hostId);
      } else if (typeof endIncomingCall === "function") {
        endIncomingCall(hostId);
      }

      if (clearBusy) {
        updateHostStatus?.(hostId, { isBusy: false, callStatus: null });
        setUsersList((previousHosts) =>
          previousHosts.map((host) =>
            String(host.id) === String(hostId)
              ? { ...host, isBusy: false, callStatus: null }
              : host
          )
        );
      }
    },
    [releaseCallLock, endIncomingCall, updateHostStatus]
  );

  useEffect(() => {
    if (!activeCall?.user?.id) return;

    const targetHost = hostList.find(
      (host) => String(host.id) === String(activeCall.user.id)
    );

    if (targetHost && !getHostOnlineStatus(targetHost) && !activeCallEvent) {
      showToast("The call has ended because the host went offline.", "info");
      releaseHostCall(activeCall.user.id);
      setActiveCall(null);
      refreshCallHistory();
    }
  }, [activeCall, activeCallEvent, hostList, showToast, releaseHostCall, refreshCallHistory]);

  const activeUsers = useMemo(() => {
    return usersList.map((host) => {
      const liveHost =
        hostList.find((item) => String(item.id) === String(host.id)) || null;

      const resolved = liveHost ? { ...host, ...liveHost } : host;
      const hostIdStr = String(resolved.id || resolved._id || "");
      const blockedByClient = blockedHostIdSet.has(hostIdStr);

      const callerBlocked = Boolean(
        blockedByClient ||
          (authUserId && isUserBlockedByHost?.(resolved.id, authUserId)) ||
          isCurrentUserBanned ||
          (Array.isArray(resolved.blockedUserIds) &&
            resolved.blockedUserIds.some((blockedId) => String(blockedId) === String(authUserId)))
      );

      const online = callerBlocked ? false : getHostOnlineStatus(resolved);

      return {
        ...resolved,
        online,
        isOnline: online,
        isBusy: Boolean(resolved.isBusy),
        isCallerBlocked: callerBlocked,
        isBlockedByClient: blockedByClient,
      };
    });
  }, [usersList, hostList, authUserId, isCurrentUserBanned, isUserBlockedByHost, blockedHostIdSet]);

  const onlineDiscoverHosts = useMemo(
    () => activeUsers.filter((host) => getHostOnlineStatus(host) && !host.isBlockedByClient),
    [activeUsers]
  );

  const sortedHosts = useMemo(() => {
    let filtered = onlineDiscoverHosts;

    // 1. Language filter (actually filters online hosts when a language is chosen)
    if (currentLanguage && currentLanguage.code !== "ALL" && currentLanguage.name) {
      const targetLang = currentLanguage.name.toLowerCase();
      filtered = filtered.filter(
        (host) =>
          Array.isArray(host.languages) &&
          host.languages.some((lang) => String(lang).trim().toLowerCase() === targetLang)
      );
    }

    // 2. Audio / Video filter
    if (serviceFilter === "audio") {
      filtered = filtered.filter((host) => {
        const pref = getHostServicePreference(host);
        return pref.includes("both") || pref.includes("audio") || pref.includes("voice");
      });
    } else if (serviceFilter === "video") {
      filtered = filtered.filter((host) => {
        const pref = getHostServicePreference(host);
        return pref.includes("both") || pref.includes("video");
      });
    }

    // 3. Available Now toggle (excludes busy hosts)
    if (availableOnly) {
      filtered = filtered.filter((host) => !host.isBusy);
    }

    // 4. Search query filter (matches host name, languages, or bio)
    const cleanQuery = searchQuery.trim().toLowerCase();
    if (cleanQuery) {
      filtered = filtered.filter((host) => {
        const nameMatch = String(host.name || "").toLowerCase().includes(cleanQuery);
        const bioMatch = String(host.bio || "").toLowerCase().includes(cleanQuery);
        const langMatch =
          Array.isArray(host.languages) &&
          host.languages.some((lang) => String(lang).toLowerCase().includes(cleanQuery));
        return nameMatch || bioMatch || langMatch;
      });
    }

    return sortUsersByLanguage(filtered, currentLanguage);
  }, [onlineDiscoverHosts, currentLanguage, serviceFilter, availableOnly, searchQuery]);

  const hasActiveDiscoverFilters = Boolean(
    searchQuery.trim() ||
      serviceFilter !== "all" ||
      availableOnly ||
      (currentLanguage && currentLanguage.code !== "ALL")
  );

  const resetDiscoverFilters = () => {
    triggerHaptic(10);
    setSearchQuery("");
    setServiceFilter("all");
    setAvailableOnly(false);
    setCurrentLanguage(null);
  };

  const unscratchedRewardsCount = useMemo(
    () => rewardsList.filter((reward) => reward && !reward.isScratched).length,
    [rewardsList]
  );

  const handleBlockHost = useCallback(
    async (hostId, { silent = false } = {}) => {
      if (!hostId || typeof blockHost !== "function") return;
      const res = await blockHost(String(hostId));
      if (res?.success) {
        if (!silent) {
          showToast("Host blocked and hidden from Discover.", "info");
        }
      } else if (!silent) {
        showToast(res?.message || "Unable to block host right now.", "error");
      }
      return res;
    },
    [blockHost, showToast]
  );

  // Merge live Socket.IO host presence/preferences into Call History items
  const liveHistoryData = useMemo(() => {
    if (!Array.isArray(historyData) || historyData.length === 0) return EMPTY_ARRAY;
    const hostById = new Map(
      activeUsers.map((h) => [String(h.id || h._id), h])
    );
    return historyData.map((item) => {
      const hid = String(item.hostId || item.id || item._id || "");
      const liveHost = hostById.get(hid);
      if (!liveHost) {
        const online = Boolean(item.isOnline ?? item.online);
        return { ...item, online, isOnline: online };
      }
      const online = getHostOnlineStatus(liveHost);
      return {
        ...item,
        id: liveHost.id,
        online,
        isOnline: online,
        isBusy: Boolean(liveHost.isBusy),
        servicePreference: liveHost.servicePreference || item.servicePreference,
        serviceType: liveHost.serviceType || item.serviceType,
        image: liveHost.image || item.image,
        avatar: liveHost.avatar || item.avatar,
      };
    });
  }, [historyData, activeUsers]);

  const liveSelectedHistoryItem = useMemo(() => {
    if (!selectedHistoryItem) return null;
    const targetId = String(selectedHistoryItem.callId || selectedHistoryItem._id || selectedHistoryItem.id || "");
    const match = liveHistoryData.find(
      (h) => String(h.callId || h._id || h.id || "") === targetId
    );
    return match || selectedHistoryItem;
  }, [selectedHistoryItem, liveHistoryData]);

  const handleLanguageChange = (language) => {
    setCurrentLanguage(language);
    triggerHaptic(10);
    showToast(
      language ? `Language filter: ${language.label || language.name}` : "Showing all languages",
      "info"
    );
  };

  const startCall = (selectedHost, callType) => {
    if (activeCall) {
      return;
    }

    if (!authUserId) {
      showToast("Please sign in before starting a call.", "warning");
      return;
    }

    if (isCurrentUserBanned) {
      triggerHaptic([30, 80, 40]);
      setShowBannedModal(true);
      showToast("Your account is currently restricted from making calls.", "error");
      return;
    }

    const targetHostId = selectedHost?.id || selectedHost?._id;
    if (!targetHostId) {
      showToast("This host is currently unavailable.", "warning");
      return;
    }

    if (isUserBlockedByHost?.(targetHostId, authUserId)) {
      triggerHaptic([30, 80, 40]);
      showToast("This host is currently unavailable.", "warning");
      return;
    }

    const hostData =
      hostList.find((host) => String(host.id) === String(targetHostId)) || selectedHost;

    if (!getHostOnlineStatus(hostData)) {
      triggerHaptic([20, 50, 20]);
      showToast(`${hostData.name || "This host"} is currently offline.`, "warning");
      return;
    }

    const servicePreference = getHostServicePreference(hostData);
    const supportsCallType =
      callType === "voice"
        ? servicePreference.includes("both") ||
          servicePreference.includes("audio") ||
          servicePreference.includes("voice")
        : servicePreference.includes("both") || servicePreference.includes("video");

    if (!supportsCallType) {
      triggerHaptic(15);
      showToast(
        callType === "voice"
          ? "This host is currently accepting video calls only."
          : "This host is currently accepting audio calls only.",
        "warning"
      );
      return;
    }

    if (hostData.isBusy) {
      triggerHaptic(10);
      showToast("This host is currently on another call.", "warning");
      return;
    }

    if (authUser?.isWalletFrozen) {
      triggerHaptic([30, 80, 40]);
      showToast("Your wallet is currently frozen by moderation. Calls are paused.", "warning");
      return;
    }

    if (!isConfigLoaded) {
      if (configError) {
        reloadConfig?.();
      }
      showToast("Loading platform rates, please try again in a moment.", "info");
      return;
    }

    const balanceCheck = canStartCall(coinBalance, callType, null, callPricing);
    if (!balanceCheck.canStart) {
      triggerHaptic([20, 50, 20]);
      setInsufficientBalanceInfo({
        minRequired: balanceCheck.minRequired,
        currentBalance: coinBalance,
      });
      return;
    }

    if (typeof acquireCallLock !== "function") {
      showToast("Calling is temporarily unavailable. Please try again later.", "error");
      return;
    }

    const lockResult = acquireCallLock(hostData.id, {
      callerName: currentUser?.name || "",
      callerId: authUserId,
      callerImage: DEFAULT_APP_AVATAR,
      hostId: hostData.id,
      type: callType === "voice" ? "audio" : "video",
    });

    if (!lockResult?.success) {
      triggerHaptic([20, 50, 20]);
      showToast(
        lockResult?.warning || lockResult?.message || "This host is currently on another call.",
        "warning"
      );
      return;
    }

    setUsersList((previousHosts) =>
      previousHosts.map((host) =>
        String(host.id) === String(hostData.id)
          ? { ...host, isBusy: true, callStatus: "ringing" }
          : host
      )
    );

    triggerHaptic(15);
    setActiveCall({
      id: lockResult.callEvent?.callId || `call_${Date.now()}`,
      user: { ...hostData, isBusy: true, callStatus: "ringing" },
      type: callType,
      callEvent: lockResult.callEvent,
    });
  };

  const handleVoiceCall = (host) => startCall(host, "voice");
  const handleVideoCall = (host) => startCall(host, "video");

  const handleCallEnded = (summary) => {
    const host = summary?.user;
    if (!host?.id) {
      setActiveCall(null);
      return;
    }

    const preserveBusy = Boolean(summary?.wasHostBusy);
    releaseHostCall(host.id, { clearBusy: !preserveBusy });
    setActiveCall(null);

    const isConnected = Boolean(summary.isConnected);
    const customerAmount = Number(summary.totalBilledRupees ?? summary.customerAmount ?? 0);
    const coinsDeducted = Number(summary.coinsDeducted ?? 0);

    const hostEarnings = Number(summary.hostEarningsRupees ?? summary.providerAmount ?? 0);
    const adminCommission = Number(summary.adminCommissionRupees ?? summary.platformAmount ?? 0);
    const rewardsAmount = Number(
      summary.rewardFundRupees ?? summary.rewardsRupees ?? summary.rewardsAmount ?? 0
    );
    const cashfreeFee = Number(
      summary.cashfreeFeeRupees ?? summary.cashfreeAmount ?? summary.gatewayRupees ?? 0
    );

    if (isConnected) {
      if (
        typeof summary.remainingBalance === "number" &&
        Number.isFinite(summary.remainingBalance) &&
        summary.serverSynced
      ) {
        setUserBalance?.(summary.remainingBalance);
      } else {
        authApi
          .getMe()
          .then((meRes) => {
            if (meRes?.success && typeof meRes?.user?.coinBalance === "number") {
              setUserBalance?.(meRes.user.coinBalance);
            }
          })
          .catch(() => {});
      }

      if (typeof recordCallTransaction === "function" && (coinsDeducted > 0 || customerAmount > 0)) {
        recordCallTransaction({
          callId: summary.callId || `call_${Date.now()}`,
          callerId: authUserId || "",
          callerName: currentUser?.name || "",
          hostId: host.id,
          hostName: host.name || "",
          callType: summary.callType === "video" ? "video" : "audio",
          duration: summary.duration,
          durationSeconds: summary.durationSeconds,
          totalBilledRupees: customerAmount,
          hostEarningsRupees: hostEarnings,
          adminCommissionRupees: adminCommission,
          rewardsRupees: rewardsAmount,
          rewardFundRupees: rewardsAmount,
          cashfreeFeeRupees: cashfreeFee,
          gatewayRupees: cashfreeFee,
          timestamp: new Date().toISOString(),
        });
      }

      if (coinsDeducted > 0) {
        showToast(
          `Call ended: ${summary.duration || "00:00"} • ${coinsDeducted.toLocaleString()} coins used`,
          "success"
        );
      }
      setCallEndSummary(summary);
      refreshRewards();
    } else if (summary.duration && summary.duration !== "00:00") {
      showToast(`Call ended with ${host.name || "host"} (${summary.duration})`, "info");
    }

    refreshCallHistory();
  };

  const liveSelectedProfileUser = useMemo(() => {
    if (!selectedProfileUser) return null;
    const match = activeUsers.find((h) => String(h.id) === String(selectedProfileUser.id));
    return match || selectedProfileUser;
  }, [selectedProfileUser, activeUsers]);

  const handleCallClose = useCallback(() => {
    setActiveCall((prev) => {
      if (prev?.user?.id) {
        releaseHostCall(prev.user.id);
      }
      return null;
    });
  }, [releaseHostCall]);

  const handleRewardClaimed = async (rewardId) => {
    if (isCurrentUserBanned) {
      throw new Error("Restricted accounts cannot claim rewards.");
    }
    if (authUser?.isWalletFrozen) {
      throw new Error("Wallet is frozen. Reward claims are temporarily paused.");
    }

    const res = await claimRewardApi(rewardId);
    const updatedCard = normalizeReward(res?.reward);

    if (updatedCard) {
      setRewardsList((prev) =>
        prev.map((item) =>
          String(item.id || item._id) === String(updatedCard.id || updatedCard._id)
            ? updatedCard
            : item
        )
      );
    } else {
      await refreshRewards();
    }

    if (typeof res?.newBalance === "number" && Number.isFinite(res.newBalance)) {
      setUserBalance?.(res.newBalance);
    }

    const rewardCoins = Number(res?.coinsAdded ?? 0);
    if (!res?.alreadyClaimed) {
      if (!updatedCard?.isBetterLuck && rewardCoins > 0) {
        showToast(`🎉 ${rewardCoins.toLocaleString()} coins added from your reward.`, "coins");
      } else {
        showToast("Better luck next time! Keep calling to win coin rewards.", "info");
      }
    }

    return {
      ...res,
      reward: updatedCard || res?.reward,
    };
  };

  const handleCoinPackSelection = (pack) => {
    if (!pack) return;
    if (!authUserId) {
      showToast("Please sign in before purchasing coins.", "warning");
      return;
    }
    if (isCurrentUserBanned) {
      setShowBannedModal(true);
      showToast("Restricted accounts cannot purchase coins.", "error");
      return;
    }
    if (authUser?.isWalletFrozen) {
      showToast("Your wallet is currently frozen. Coin purchases are paused.", "warning");
      return;
    }
    setSelectedPack(pack);
  };

  const handleConfirmPurchase = (pack, result) => {
    if (!result?.success || result?.isPaid !== true) {
      setSelectedPack(null);
      return;
    }

    const hasServerBalance =
      typeof result?.newBalance === "number" && Number.isFinite(result.newBalance);
    const creditedCoins = Number(
      result?.coinsAdded ?? result?.order?.coins ?? pack?.coins ?? 0
    );

    if (hasServerBalance) {
      setUserBalance?.(result.newBalance);
    } else {
      authApi
        .getMe()
        .then((meRes) => {
          if (meRes?.success && typeof meRes?.user?.coinBalance === "number") {
            setUserBalance?.(meRes.user.coinBalance);
          }
        })
        .catch(() => {});
    }

    showPaymentCreditedToast(creditedCoins);
    setWalletRefreshSeq((seq) => seq + 1);
    setSelectedPack(null);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070712] text-white transition-all">
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        coinBalance={coinBalance}
        currentUser={currentUser}
        currentLanguage={currentLanguage}
        setCurrentLanguage={handleLanguageChange}
        availableLanguages={availableLanguages}
        onOpenStore={() => setActiveTab("store")}
        onDownloadApp={() => setShowDownloadModal(true)}
        onNicknameUpdated={(updatedName) =>
          showToast(`Nickname updated to ${updatedName}.`, "success")
        }
      />

      <main className="min-h-0 w-full flex-1 overflow-y-auto overscroll-y-contain px-3.5 pb-3 pt-1.5 scroll-smooth">
        {activeTab === "discover" && (
          <div className="space-y-3">
            {/* Search Bar & Quick Filters */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#0d0e1c] px-3 py-2 focus-within:border-cyan-500/50">
                <Search className="h-4 w-4 shrink-0 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search hosts or language..."
                  aria-label="Search hosts"
                  className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder-gray-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-white/10 text-gray-300 hover:bg-white/20 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] font-semibold">
                {[
                  { id: "all", label: "All", icon: null },
                  { id: "audio", label: "Audio", icon: Phone },
                  { id: "video", label: "Video", icon: Video },
                ].map(({ id, label, icon: Icon }) => {
                  const active = serviceFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setServiceFilter(id);
                      }}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 transition-all ${
                        active
                          ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                          : "border-white/10 bg-white/5 text-gray-400 hover:text-white"
                      }`}
                    >
                      {Icon && <Icon className="h-3 w-3" />}
                      <span>{label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setAvailableOnly((prev) => !prev);
                  }}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 transition-all ${
                    availableOnly
                      ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                      : "border-white/10 bg-white/5 text-gray-400 hover:text-white"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      availableOnly ? "bg-emerald-400 animate-pulse" : "bg-gray-500"
                    }`}
                  />
                  <span>Available Now</span>
                </button>
              </div>
            </div>

            {sortedHosts.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 transition-all duration-300">
                {sortedHosts.map((host) => (
                  <UserCard
                    key={host.id}
                    user={host}
                    onVoiceCall={handleVoiceCall}
                    onVideoCall={handleVideoCall}
                    onSelectUser={setSelectedProfileUser}
                    showToast={showToast}
                  />
                ))}
              </div>
            ) : onlineDiscoverHosts.length > 0 && hasActiveDiscoverFilters ? (
              <div className="space-y-3 rounded-3xl border border-white/5 bg-[#0b0c13] px-4 py-12 text-center">
                <p className="text-sm font-semibold text-gray-200">No Matching Hosts</p>
                <p className="text-xs text-gray-500">
                  No online hosts match your current search or filter selection.
                </p>
                <button
                  type="button"
                  onClick={resetDiscoverFilters}
                  className="cursor-pointer rounded-xl border border-cyan-500/35 bg-cyan-500/15 px-4 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="space-y-2 rounded-3xl border border-white/5 bg-[#0b0c13] px-4 py-16 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                  <span className="h-3 w-3 animate-ping rounded-full bg-emerald-400" />
                </div>
                <p className="text-sm font-semibold text-gray-200">No Hosts Online</p>
                <p className="text-xs text-gray-500">
                  Hosts will appear here when they are online and available to receive calls.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === "history" && (
          <div className="space-y-4">
            {isLoadingHistory ? (
              <div className="py-16 text-center text-xs text-gray-400">
                Loading call history...
              </div>
            ) : (
              <HistorySection
                items={liveHistoryData}
                onVoiceCall={handleVoiceCall}
                onVideoCall={handleVideoCall}
                onSelectItem={setSelectedHistoryItem}
                showToast={showToast}
              />
            )}
          </div>
        )}

        {activeTab === "store" && (
          <div className="space-y-4">
            {/* Coin Store Sub-Tabs: Buy Coins vs Wallet & Transaction History */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#0c0d1c] p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setStoreSubTab("packs");
                }}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all ${
                  storeSubTab === "packs"
                    ? "bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Coins className="h-3.5 w-3.5" />
                <span>Buy Coins</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setStoreSubTab("history");
                }}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all ${
                  storeSubTab === "history"
                    ? "bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>Wallet History</span>
              </button>
            </div>

            {storeSubTab === "packs" ? (
              <>
                <RewardsBox
                  unscratchedCount={unscratchedRewardsCount}
                  onClick={() => {
                    triggerHaptic(10);
                    setShowRewardsModal(true);
                  }}
                />

                {!isConfigLoaded ? (
                  <div className="py-12 text-center space-y-3 rounded-2xl border border-white/5 bg-[#0b0c13] px-4">
                    <p className="text-xs text-gray-400">
                      {configError
                        ? "Unable to load coin packages right now."
                        : "Loading coin packages..."}
                    </p>
                    {configError && (
                      <button
                        type="button"
                        onClick={() => reloadConfig?.()}
                        className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {(Array.isArray(coinPackages) ? coinPackages : []).map((pack) => (
                      <CoinPackCard
                        key={pack.id}
                        pack={pack}
                        onBuy={handleCoinPackSelection}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <WalletHistorySection
                showToast={showToast}
                refreshTrigger={walletRefreshSeq}
              />
            )}
          </div>
        )}
      </main>

      <BottomNavigation
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        unscratchedRewardsCount={unscratchedRewardsCount}
      />

      {activeCall && (
        <CallModal
          callData={activeCall}
          customerBalance={coinBalance}
          releaseCallLock={releaseCallLock}
          showToast={showToast}
          onClose={handleCallClose}
          onCallEnded={handleCallEnded}
        />
      )}

      {liveSelectedProfileUser && (
        <UserProfileModal
          user={liveSelectedProfileUser}
          onClose={() => setSelectedProfileUser(null)}
          onVoiceCall={handleVoiceCall}
          onVideoCall={handleVideoCall}
          onBlockHost={handleBlockHost}
          onReportHost={(host) => setReportTargetHost(host)}
          showToast={showToast}
        />
      )}

      {liveSelectedHistoryItem && (
        <HistoryDetailModal
          historyItem={liveSelectedHistoryItem}
          onClose={() => setSelectedHistoryItem(null)}
          onCallAgain={(item) => {
            const callTypeStr = String(
              item?.callType || item?.lastCallType || item?.callDirection || ""
            ).toLowerCase();
            return callTypeStr.includes("video")
              ? handleVideoCall(item)
              : handleVoiceCall(item);
          }}
          onBlockHost={handleBlockHost}
          onReportHost={(host) => setReportTargetHost(host)}
        />
      )}

      {callEndSummary && (
        <CallEndSummaryModal
          summaryData={callEndSummary}
          onClose={() => setCallEndSummary(null)}
          onTopUpCoins={() => {
            setCallEndSummary(null);
            setActiveTab("store");
            setStoreSubTab("packs");
          }}
          onCallAgain={(host, callType) => {
            setCallEndSummary(null);
            return callType === "video" ? handleVideoCall(host) : handleVoiceCall(host);
          }}
          onReportHost={(host, callId) => {
            setCallEndSummary(null);
            setReportTargetHost({ ...host, callId });
          }}
          showToast={showToast}
        />
      )}

      {reportTargetHost && (
        <ReportHostModal
          host={reportTargetHost}
          callId={reportTargetHost.callId || null}
          onClose={() => setReportTargetHost(null)}
          onBlockHost={handleBlockHost}
          showToast={showToast}
        />
      )}

      {insufficientBalanceInfo && (
        <InsufficientBalanceModal
          minRequired={insufficientBalanceInfo.minRequired}
          currentBalance={insufficientBalanceInfo.currentBalance}
          onClose={() => setInsufficientBalanceInfo(null)}
          onBuyCoins={() => {
            setInsufficientBalanceInfo(null);
            setActiveTab("store");
          }}
        />
      )}

      {selectedPack && (
        <PurchaseModal
          pack={selectedPack}
          currentBalance={coinBalance}
          onClose={() => setSelectedPack(null)}
          onConfirmPurchase={handleConfirmPurchase}
        />
      )}

      {showBannedModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl"
        >
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-rose-500/30 bg-[#0F0F22] p-6 text-center text-white shadow-2xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-rose-500/40 bg-rose-500/20 text-rose-400">
              <ShieldAlert className="h-8 w-8 animate-pulse" />
            </div>

            <div>
              <span className="rounded-full border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-rose-400">
                Account Suspended
              </span>
              <h3 className="mt-2 text-lg font-bold text-white">
                Account Restricted
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-gray-400">
                Your account has been restricted by the platform administrator. Calls, purchases, and rewards are disabled while this restriction is active.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Link
                to="/grievance"
                onClick={() => setShowBannedModal(false)}
                className="w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 py-2.5 text-xs font-semibold text-white transition-colors block"
              >
                Appeal Suspension / Grievance Portal
              </Link>
              <button
                type="button"
                onClick={async () => {
                  setShowBannedModal(false);
                  await logoutUser?.();
                }}
                className="w-full cursor-pointer rounded-xl bg-rose-600 hover:bg-rose-500 py-3 text-xs font-bold text-white transition-colors"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      <AppDownloadModal
        isOpen={showDownloadModal}
        onClose={() => setShowDownloadModal(false)}
        installPrompt={installPrompt}
        onInstallPromptConsumed={() => setInstallPrompt(null)}
        showToast={showToast}
      />

      <RewardsModal
        isOpen={showRewardsModal}
        onClose={() => setShowRewardsModal(false)}
        rewards={rewardsList}
        onRewardClaimed={handleRewardClaimed}
        onRefresh={refreshRewards}
        coinBalance={coinBalance}
      />

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
