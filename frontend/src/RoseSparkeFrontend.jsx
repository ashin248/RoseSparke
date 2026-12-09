import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldAlert } from "lucide-react";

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
import Toast from "./components/Toast";

import { normalizeReward, getTotalWonCoins } from "./utils/rewardsManager";
import { useScreenProtection } from "./hooks/useScreenProtection";
import { triggerHaptic } from "./utils/haptics";
import { playCallSound } from "./utils/soundEffects";
import { DEFAULT_APP_AVATAR } from "./utils/imageUpload";

const EMPTY_ARRAY = [];
const MAX_CALL_HISTORY = 100;
const INSTALL_PROMPT_EVENT = "rosesparke:installprompt";
const APP_INSTALLED_EVENT = "rosesparke:appinstalled";

function getHostOnlineStatus(host) {
  if (!host) return false;
  return Boolean(host.isOnline !== undefined ? host.isOnline : host.online);
}

function getHostServicePreference(host) {
  return String(host?.servicePreference || host?.serviceType || "both").toLowerCase();
}

export default function RoseSparkeFrontend() {
  const { isProtected: isPrivacyProtected } = useScreenProtection();

  const {
    authUser,
    userBalance,
    setUserBalance,
    coinPackages,
    callPricing,
    isConfigLoaded,
    hosts,
    currentHost,
    activeCallEvent,
    acquireCallLock,
    releaseCallLock,
    updateHostStatus,
    isUserBanned,
    isUserBlockedByHost,
    recordCallTransaction,
    endIncomingCall,
  } = useRoseSparkeStore();

  const [activeTab, setActiveTab] = useState("discover");
  const [currentLanguage, setCurrentLanguage] = useState(null);
  const [usersList, setUsersList] = useState(() => (Array.isArray(hosts) ? hosts : []));
  const [historyData, setHistoryData] = useState([]);

  const [activeCall, setActiveCall] = useState(null);
  const [selectedProfileUser, setSelectedProfileUser] = useState(null);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState(null);
  const [callEndSummary, setCallEndSummary] = useState(null);
  const [selectedPack, setSelectedPack] = useState(null);
  const [insufficientBalanceInfo, setInsufficientBalanceInfo] = useState(null);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [toast, setToast] = useState(null);
  const [rewardsList, setRewardsList] = useState([]);
  const [showRewardsModal, setShowRewardsModal] = useState(false);
  const [showBannedModal, setShowBannedModal] = useState(false);

  const currentUser = useMemo(() => {
    if (!authUser) return null;

    return {
      ...authUser,
      id: authUser.id,
      userCode: authUser.userCode || "",
      name: authUser.nickname || authUser.name || "",
      avatar: DEFAULT_APP_AVATAR,
      image: DEFAULT_APP_AVATAR,
      coinBalance: userBalance ?? authUser.coinBalance ?? 0,
    };
  }, [authUser, userBalance]);

  const coinBalance = userBalance ?? authUser?.coinBalance ?? 0;
  const hostList = Array.isArray(hosts) ? hosts : EMPTY_ARRAY;
  const isCurrentUserBanned = Boolean(authUser?.id && isUserBanned?.(authUser.id));

  const masterLanguageMap = useMemo(
    () => new Map((Array.isArray(languages) ? languages : []).map((language) => [language.name.toLowerCase(), language])),
    []
  );

  const availableLanguages = useMemo(() => {
    const languageNames = new Set();

    hostList.forEach((host) => {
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
        return knownLanguage || {
          code: name.slice(0, 2).toLowerCase(),
          name,
          nativeName: name,
          label: name,
        };
      })
      .sort((first, second) => {
        if (first.name.toLowerCase() === "english") return -1;
        if (second.name.toLowerCase() === "english") return 1;
        return first.name.localeCompare(second.name);
      });
  }, [hostList, masterLanguageMap]);

  useEffect(() => {
    if (!availableLanguages.length) {
      setCurrentLanguage(null);
      return;
    }

    setCurrentLanguage((selectedLanguage) => {
      const matchingLanguage = availableLanguages.find(
        (language) => language.name.toLowerCase() === selectedLanguage?.name?.toLowerCase()
      );
      return matchingLanguage || availableLanguages[0];
    });
  }, [availableLanguages]);

  useEffect(() => {
    setUsersList(hostList);
  }, [hostList]);

  const refreshCallHistory = useCallback(async () => {
    if (!authUser?.id) {
      setHistoryData([]);
      return;
    }
    try {
      const res = await authApi.getCallHistory();
      if (res?.success && Array.isArray(res.history)) {
        setHistoryData(res.history.slice(0, MAX_CALL_HISTORY));
      }
    } catch (err) {
      console.warn("[CallHistory] Unable to fetch server call history:", err?.message);
    }
  }, [authUser?.id]);

  useEffect(() => {
    refreshCallHistory();
  }, [refreshCallHistory]);

  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  const refreshRewards = useCallback(async () => {
    if (!authUser?.id) {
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
  }, [authUser?.id]);

  useEffect(() => {
    refreshRewards();
  }, [refreshRewards]);

  // Handle Cashfree mobile UPI redirect return (?order_id=...)
  useEffect(() => {
    if (!authUser?.id || typeof window === "undefined") return undefined;
    const params = new URLSearchParams(window.location.search);
    const redirectOrderId = params.get("order_id");
    if (!redirectOrderId) return undefined;

    params.delete("order_id");
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}${window.location.hash}`;
    window.history.replaceState({}, document.title, cleanUrl);

    let cancelled = false;
    (async () => {
      try {
        let result = null;
        try {
          result = await verifyPayment({
            orderId: redirectOrderId,
            paymentMethod: "Cashfree Redirect",
            userId: authUser.id,
          });
        } catch {
          result = await checkOrderStatus(redirectOrderId);
        }

        if (cancelled) return;

        if (typeof result?.newBalance === "number" && Number.isFinite(result.newBalance)) {
          setUserBalance?.(result.newBalance);
        }

        const normalizedStatus = String(
          result?.order?.status || result?.status || ""
        ).toUpperCase();
        const isPaid = Boolean(result?.isPaid || normalizedStatus === "PAID");

        if (isPaid) {
          const coins = Number(result?.coinsAdded ?? result?.order?.coins ?? 0);
          showToast(
            coins > 0
              ? `+${coins.toLocaleString()} coins added to your wallet!`
              : "Payment verified and wallet balance synced.",
            "coins"
          );
        } else if (normalizedStatus === "FAILED") {
          showToast("Payment failed or expired. Please try again.", "error");
        } else {
          showToast(
            "Payment is pending confirmation. Your wallet will update once confirmed.",
            "info"
          );
        }
      } catch (err) {
        if (!cancelled) {
          showToast(
            err?.message || "Unable to verify payment status after redirect.",
            "warning"
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authUser?.id, setUserBalance, showToast]);

  // Listen to real-time Socket.IO wallet & call settlement updates
  useEffect(() => {
    if (!authUser?.id) return undefined;

    socketService.connect({
      ...authUser,
      role: authUser.role || "client",
    });

    const handleWalletUpdated = (data) => {
      if (typeof data?.coinBalance === "number" && Number.isFinite(data.coinBalance)) {
        setUserBalance?.(data.coinBalance);
      }
      if (data?.source === "payment" && Number(data?.coinsAdded) > 0) {
        showToast(
          `+${Number(data.coinsAdded).toLocaleString()} coins added to your wallet!`,
          "coins"
        );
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
    };

    const handleForceDisconnectNotice = (data) => {
      if (data?.reason === "account_banned") {
        setShowBannedModal(true);
        showToast(data?.message || "Your account has been restricted.", "error");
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
  }, [authUser, setUserBalance, showToast, refreshRewards]);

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

  useEffect(() => {
    if (!activeCall?.user?.id) return;

    const targetHost = hostList.find(
      (host) => String(host.id) === String(activeCall.user.id)
    );

    if (targetHost && !getHostOnlineStatus(targetHost) && !activeCallEvent) {
      showToast("The call has ended because the host went offline.", "info");
      setActiveCall(null);
    }
  }, [activeCall, activeCallEvent, hostList, showToast]);

  const activeUsers = useMemo(() => {
    const mergedHosts = [...usersList];

    if (currentHost?.id) {
      const currentHostIndex = mergedHosts.findIndex(
        (host) => String(host.id) === String(currentHost.id)
      );

      if (currentHostIndex >= 0) {
        mergedHosts[currentHostIndex] = {
          ...mergedHosts[currentHostIndex],
          ...currentHost,
        };
      } else {
        mergedHosts.push(currentHost);
      }
    }

    return mergedHosts.map((host) => {
      const liveHost =
        hostList.find((item) => String(item.id) === String(host.id)) ||
        (currentHost?.id && String(currentHost.id) === String(host.id) ? currentHost : null);

      if (!liveHost) return host;

      const callerBlocked = Boolean(
        (authUser?.id && isUserBlockedByHost?.(liveHost.id, authUser.id)) ||
        (authUser?.id && isUserBanned?.(authUser.id)) ||
        (Array.isArray(liveHost.blockedUserIds) &&
          liveHost.blockedUserIds.some((blockedId) => String(blockedId) === String(authUser?.id)))
      );

      const online = callerBlocked ? false : getHostOnlineStatus(liveHost);

      return {
        ...host,
        ...liveHost,
        online,
        isOnline: online,
        isBusy: Boolean(liveHost.isBusy ?? host.isBusy),
        isCallerBlocked: callerBlocked,
      };
    });
  }, [usersList, hostList, currentHost, authUser?.id, isUserBlockedByHost, isUserBanned]);

  const sortedHosts = useMemo(() => {
    const onlineHosts = activeUsers.filter((host) => getHostOnlineStatus(host));
    return currentLanguage
      ? sortUsersByLanguage(onlineHosts, currentLanguage)
      : onlineHosts;
  }, [activeUsers, currentLanguage]);

  const handleLanguageChange = (language) => {
    setCurrentLanguage(language);
    triggerHaptic(10);
    showToast(`Language: ${language.label || language.name}`, "info");
  };

  const startCall = (selectedHost, callType) => {
    if (!authUser?.id) {
      showToast("Please sign in before starting a call.", "warning");
      return;
    }

    if (isUserBanned?.(authUser.id) || isUserBlockedByHost?.(selectedHost.id, authUser.id)) {
      triggerHaptic([30, 80, 40]);
      showToast("This host is currently unavailable.", "warning");
      return;
    }

    const hostData =
      (currentHost?.id && String(currentHost.id) === String(selectedHost.id) ? currentHost : null) ||
      hostList.find((host) => String(host.id) === String(selectedHost.id)) ||
      selectedHost;

    if (!getHostOnlineStatus(hostData)) {
      triggerHaptic([20, 50, 20]);
      showToast(`${hostData.name || "This host"} is currently offline.`, "warning");
      return;
    }

    const servicePreference = getHostServicePreference(hostData);
    const supportsCallType = callType === "voice"
      ? servicePreference.includes("both") || servicePreference.includes("audio") || servicePreference.includes("voice")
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

    if (authUser.isWalletFrozen) {
      triggerHaptic([30, 80, 40]);
      showToast("Your wallet is currently frozen by moderation. Calls are paused.", "warning");
      return;
    }

    if (!isConfigLoaded) {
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
      callerId: authUser.id,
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
    playCallSound();
    setActiveCall({
      id: lockResult.callEvent?.callId || `call_${Date.now()}`,
      user: { ...hostData, isBusy: true, callStatus: "ringing" },
      type: callType,
      callEvent: lockResult.callEvent,
    });
  };

  const handleVoiceCall = (host) => startCall(host, "voice");
  const handleVideoCall = (host) => startCall(host, "video");

  const releaseHostCall = (hostId) => {
    if (!hostId) return;

    if (typeof releaseCallLock === "function") {
      releaseCallLock(hostId);
    } else if (typeof endIncomingCall === "function") {
      endIncomingCall(hostId);
    }

    updateHostStatus?.(hostId, { isBusy: false, callStatus: null });
    setUsersList((previousHosts) =>
      previousHosts.map((host) =>
        String(host.id) === String(hostId)
          ? { ...host, isBusy: false, callStatus: null }
          : host
      )
    );
  };

  const handleCallEnded = (summary) => {
    const host = summary?.user;
    if (!host?.id) {
      setActiveCall(null);
      return;
    }

    releaseHostCall(host.id);
    setActiveCall(null);

    const isConnected = Boolean(summary.isConnected);
    const customerAmount = Number(summary.totalBilledRupees ?? summary.customerAmount ?? 0);
    const coinsDeducted = Number(summary.coinsDeducted ?? 0);

    const hostEarnings = Number(summary.hostEarningsRupees ?? summary.providerAmount ?? 0);
    const adminCommission = Number(summary.adminCommissionRupees ?? summary.platformAmount ?? 0);
    const rewardsAmount = Number(summary.rewardFundRupees ?? summary.rewardsRupees ?? summary.rewardsAmount ?? 0);
    const cashfreeFee = Number(summary.cashfreeFeeRupees ?? summary.cashfreeAmount ?? summary.gatewayRupees ?? 0);

    if (isConnected && (coinsDeducted > 0 || customerAmount > 0)) {
      if (
        typeof summary.remainingBalance === "number" &&
        Number.isFinite(summary.remainingBalance)
      ) {
        setUserBalance?.(summary.remainingBalance);
      } else {
        authApi.getMe().then((meRes) => {
          if (meRes?.success && typeof meRes?.user?.coinBalance === "number") {
            setUserBalance?.(meRes.user.coinBalance);
          }
        }).catch(() => {});
      }

      if (typeof recordCallTransaction === "function") {
        recordCallTransaction({
          callId: summary.callId || `call_${Date.now()}`,
          callerId: authUser?.id || "",
          callerName: currentUser?.name || "",
          hostId: host.id,
          hostName: host.name || "",
          callType: summary.callType || (activeCall?.type === "video" ? "video" : "audio"),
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

      showToast(
        `Call ended: ${summary.duration || "00:00"} • ${coinsDeducted} coins used`,
        "success"
      );
      setCallEndSummary(summary);
      refreshRewards();
    } else {
      showToast(`Call ended with ${host.name || "host"} (${summary.duration || ""})`, "info");
    }

    refreshCallHistory();
  };

  const liveSelectedProfileUser = useMemo(() => {
    if (!selectedProfileUser) return null;
    const match = activeUsers.find((h) => String(h.id) === String(selectedProfileUser.id));
    return match || selectedProfileUser;
  }, [selectedProfileUser, activeUsers]);

  const handleCallClose = () => {
    if (activeCall?.user?.id) {
      releaseHostCall(activeCall.user.id);
    }
    setActiveCall(null);
  };

  const handleRewardClaimed = async (rewardId) => {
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
        showToast(`🎉 ${rewardCoins} coins added from your reward.`, "coins");
      } else {
        showToast("Better luck next time! Keep participating to earn rewards.", "info");
      }
    }

    return {
      ...res,
      reward: updatedCard || res?.reward,
    };
  };

  const handleCoinPackSelection = (pack) => {
    if (!pack) return;
    if (!authUser?.id) {
      showToast("Please sign in before purchasing coins.", "warning");
      return;
    }
    setSelectedPack(pack);
  };

  const handleConfirmPurchase = (pack, result) => {
    if (!result?.success || result?.isPaid === false) {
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
      authApi.getMe().then((meRes) => {
        if (meRes?.success && typeof meRes?.user?.coinBalance === "number") {
          setUserBalance?.(meRes.user.coinBalance);
        }
      }).catch(() => {});
    }

    if (creditedCoins > 0) {
      showToast(
        `+${creditedCoins.toLocaleString()} coins added to your wallet!`,
        "coins"
      );
    } else {
      showToast("Payment verified and wallet balance synced.", "success");
    }

    setSelectedPack(null);
  };

  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden bg-[#070712] text-white transition-all ${
        isPrivacyProtected ? "pointer-events-none blur-3xl" : ""
      }`}
    >
      {isPrivacyProtected && (
        <div className="fixed inset-0 z-[9999999] flex flex-col items-center justify-center bg-black p-6 text-center text-white">
          <ShieldAlert className="mb-3 h-12 w-12 animate-pulse text-rose-500" />
          <h2 className="text-base font-bold">Privacy Protection Active</h2>
          <p className="mt-1 max-w-xs text-xs text-gray-400">
            Screenshots and screen recordings are restricted while privacy protection is active.
          </p>
        </div>
      )}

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
      />

      <main className="min-h-0 w-full flex-1 overflow-y-auto overscroll-y-contain px-3.5 pb-3 pt-1.5 scroll-smooth">
        {activeTab === "discover" && (
          <div className="animate-in space-y-3 fade-in duration-300">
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
          <div className="animate-in space-y-4 fade-in duration-200">
            <HistorySection
              items={historyData}
              onVoiceCall={handleVoiceCall}
              onVideoCall={handleVideoCall}
              onSelectItem={setSelectedHistoryItem}
              showToast={showToast}
            />
          </div>
        )}

        {activeTab === "store" && (
          <div className="animate-in space-y-4 fade-in duration-200">
            <RewardsBox
              unscratchedCount={rewardsList.filter((reward) => !reward.isScratched).length}
              totalWonCoins={getTotalWonCoins(rewardsList)}
              onClick={() => {
                triggerHaptic(10);
                setShowRewardsModal(true);
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              {(Array.isArray(coinPackages) ? coinPackages : []).map((pack) => (
                <CoinPackCard
                  key={pack.id}
                  pack={pack}
                  onBuy={handleCoinPackSelection}
                />
              ))}
            </div>
          </div>
        )}
      </main>

      <BottomNavigation activeTab={activeTab} setActiveTab={setActiveTab} />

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
          showToast={showToast}
        />
      )}

      {selectedHistoryItem && (
        <HistoryDetailModal
          historyItem={selectedHistoryItem}
          onClose={() => setSelectedHistoryItem(null)}
          onCallAgain={(item) =>
            item?.callType === "video" || item?.lastCallType === "video"
              ? handleVideoCall(item)
              : handleVoiceCall(item)
          }
        />
      )}

      {callEndSummary && (
        <CallEndSummaryModal
          summaryData={callEndSummary}
          onClose={() => setCallEndSummary(null)}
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
        <div className="animate-in fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl fade-in duration-200">
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-rose-500/30 bg-[#0F0F22] p-6 text-center text-white shadow-2xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-rose-500/40 bg-rose-500/20 text-rose-400">
              <ShieldAlert className="h-8 w-8 animate-pulse" />
            </div>

            <div>
              <span className="rounded-full border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-rose-400">
                Action Required
              </span>
              <h3 className="mt-2 text-lg font-bold text-white">
                Account Restricted
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-gray-400">
                Your account has been restricted by the platform administrator. You cannot initiate audio or video calls while this restriction is active.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowBannedModal(false)}
              className="w-full cursor-pointer rounded-xl bg-white/10 py-3 text-xs font-semibold text-white transition-colors hover:bg-white/15"
            >
              Close Notice
            </button>
          </div>
        </div>
      )}

      <AppDownloadModal
        isOpen={showDownloadModal}
        onClose={() => setShowDownloadModal(false)}
        installPrompt={installPrompt}
        showToast={showToast}
      />

      <RewardsModal
        isOpen={showRewardsModal}
        onClose={() => setShowRewardsModal(false)}
        rewards={rewardsList}
        onRewardClaimed={handleRewardClaimed}
        coinBalance={coinBalance}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
