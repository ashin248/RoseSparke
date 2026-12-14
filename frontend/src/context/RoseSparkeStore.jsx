import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { loadInitialStoreState } from "./store/storeDefaults";
import { useUserAuth } from "./store/useUserAuth";
import { useHostActions } from "./store/useHostActions";
import { useBillingActions } from "./store/useBillingActions";
import { useCallLockActions } from "./store/useCallLockActions";
import { useModerationActions } from "./store/useModerationActions";
import configApi from "../services/configApi";
import { callPricing, applyServerPricingConfig, calculateCallBilling } from "../config/pricing";

export const RoseSparkeContext = createContext(null);

export function RoseSparkeProvider({ children }) {
  // 1. Clean in-memory state; authoritative data is fetched from backend APIs
  const [initialData] = useState(() => loadInitialStoreState());

  const [platformConfig, setPlatformConfig] = useState({
    coinPackages: [],
    callTimingTable: [],
    hourlyRevenueSplitTable: [],
    callPricing: { ...callPricing },
    payoutMinAmount: 0,
    dailyAutoLimitINR: 0,
    mobileOnlyMode: false,
    screenProtectionEnabled: false,
    isConfigLoaded: false,
    configError: false,
  });

  const configRetryRef = useRef(null);

  const loadPlatformConfig = useCallback((attempt = 0) => {
    let cancelled = false;
    configApi
      .getPricing()
      .then((res) => {
        if (cancelled || !res?.success) return;
        const hydratedPricing = applyServerPricingConfig(res.callPricing);
        setPlatformConfig({
          coinPackages: Array.isArray(res.coinPackages) ? res.coinPackages : [],
          callTimingTable: Array.isArray(res.callTimingTable) ? res.callTimingTable : [],
          hourlyRevenueSplitTable: Array.isArray(res.hourlyRevenueSplitTable)
            ? res.hourlyRevenueSplitTable
            : [],
          callPricing: { ...hydratedPricing },
          payoutMinAmount: Number(res.payoutMinAmount) || 0,
          dailyAutoLimitINR: Number(res.dailyAutoLimitINR) || 0,
          mobileOnlyMode: Boolean(res.mobileOnlyMode),
          screenProtectionEnabled: Boolean(res.screenProtectionEnabled),
          isConfigLoaded: true,
          configError: false,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("[RoseSparkeStore] Failed to load platform config:", err?.message);
        if (attempt < 3) {
          const delayMs = 1500 * Math.pow(2, attempt);
          configRetryRef.current = setTimeout(() => {
            loadPlatformConfig(attempt + 1);
          }, delayMs);
        } else {
          setPlatformConfig((prev) => ({ ...prev, configError: true }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const cancel = loadPlatformConfig(0);
    return () => {
      cancel?.();
      if (configRetryRef.current) {
        clearTimeout(configRetryRef.current);
        configRetryRef.current = null;
      }
    };
  }, [loadPlatformConfig]);

  const [hosts, setHosts] = useState(initialData.hosts);
  const hostsRef = useRef(initialData.hosts);
  useEffect(() => {
    hostsRef.current = hosts;
  }, [hosts]);

  const [currentHost, setCurrentHost] = useState(initialData.currentHost);
  const currentHostRef = useRef(initialData.currentHost);
  useEffect(() => {
    currentHostRef.current = currentHost;
  }, [currentHost]);

  const [adminSession, setAdminSession] = useState(initialData.adminSession);
  const prevAdminAuthRef = useRef(Boolean(initialData.adminSession?.isAuthenticated));
  useEffect(() => {
    const isAdminNow = Boolean(adminSession?.isAuthenticated);
    if (prevAdminAuthRef.current !== isAdminNow) {
      prevAdminAuthRef.current = isAdminNow;
      loadPlatformConfig(0);
    }
  }, [adminSession?.isAuthenticated, loadPlatformConfig]);

  const [userBalance, setUserBalance] = useState(initialData.userBalance);
  const userBalanceRef = useRef(initialData.userBalance);
  useEffect(() => {
    userBalanceRef.current = userBalance;
  }, [userBalance]);

  const [reportedUsers, setReportedUsers] = useState(initialData.reportedUsers);
  const [activeCallEvent, setActiveCallEvent] = useState(null);
  const [bannedUsers, setBannedUsers] = useState(initialData.bannedUsers);
  const [callTransactions, setCallTransactions] = useState(initialData.callTransactions);
  const [clients, setClients] = useState(initialData.clients);

  // 2. Inter-hook ref bridges for mutual dependencies without re-render cascades
  const releaseCallLockRef = useRef(null);
  const releaseCallLockBridge = useCallback(
    (hostId) => releaseCallLockRef.current?.(hostId),
    []
  );

  // 3. User Authentication Hook
  const userAuth = useUserAuth({
    setUserBalance,
  });

  // 4. Host Management & Presence Hook
  const hostActions = useHostActions({
    hosts,
    setHosts,
    setCurrentHost,
    isAdminAuthenticated: Boolean(adminSession?.isAuthenticated),
  });

  // 5. Billing & Wallet Hook
  const billingActions = useBillingActions({
    hostsRef,
    currentHostRef,
    setHosts,
    setCurrentHost,
    userBalanceRef,
    setUserBalance,
    setClients,
    setCallTransactions,
    authUser: userAuth.authUser,
    payoutMinAmount: platformConfig.payoutMinAmount,
  });

  // 6. Moderation, Incident Reports & Admin Actions Hook
  const moderationActions = useModerationActions({
    clients,
    setClients,
    hosts,
    setHosts,
    setCurrentHost,
    bannedUsers,
    setBannedUsers,
    reportedUsers,
    setReportedUsers,
    adminSession,
    setAdminSession,
    authUser: userAuth.authUser,
    setAuthUser: userAuth.setAuthUser,
    setUserBalance,
    activeCallEvent,
    releaseCallLock: releaseCallLockBridge,
  });

  // 7. In-Memory Call Locking Hook (Concurrency enforced authoritatively on backend sockets)
  const callLockActions = useCallLockActions({
    hosts,
    setHosts,
    currentHost,
    setCurrentHost,
    activeCallEvent,
    setActiveCallEvent,
    callPricing: platformConfig.callPricing,
    isUserBanned: moderationActions.isUserBanned,
    isUserBlockedByHost: moderationActions.isUserBlockedByHost,
  });

  useEffect(() => {
    releaseCallLockRef.current = callLockActions.releaseCallLock;
  }, [callLockActions.releaseCallLock]);

  // 8. Compose complete context value
  const value = useMemo(
    () => ({
      // Dynamic Server Config
      coinPackages: platformConfig.coinPackages,
      callTimingTable: platformConfig.callTimingTable,
      hourlyRevenueSplitTable: platformConfig.hourlyRevenueSplitTable,
      callPricing: platformConfig.callPricing,
      payoutMinAmount: platformConfig.payoutMinAmount,
      dailyAutoLimitINR: platformConfig.dailyAutoLimitINR,
      mobileOnlyMode: platformConfig.mobileOnlyMode,
      screenProtectionEnabled: platformConfig.screenProtectionEnabled,
      isConfigLoaded: platformConfig.isConfigLoaded,
      configError: platformConfig.configError,
      reloadConfig: () => loadPlatformConfig(0),

      // State
      hosts,
      currentHost,
      adminSession,
      userBalance,
      reportedUsers,
      activeCallEvent,
      bannedUsers,
      callTransactions,
      clients,
      authUser: userAuth.authUser,
      currentUser: userAuth.authUser,
      isAuthLoading: userAuth.isAuthLoading,
      isHostAuthLoading: hostActions.isHostAuthLoading,
      isAdminAuthLoading: moderationActions.isAdminAuthLoading,

      // Host Actions
      updateHostStatus: hostActions.updateHostStatus,
      addHostDirectly: hostActions.addHostDirectly,
      toggleHostOnline: hostActions.toggleHostOnline,
      updateHostProfile: hostActions.updateHostProfile,
      removeHost: hostActions.removeHost,
      loginHost: hostActions.loginHost,
      logoutHost: hostActions.logoutHost,
      setCurrentHost,

      // Billing Actions
      syncHostBalance: billingActions.syncHostBalance,
      hostWithdraw: billingActions.hostWithdraw,
      setUserBalance: billingActions.setUserBalance,
      recordCallTransaction: billingActions.recordCallTransaction,
      coinToRupeeRatio: platformConfig.callPricing.coinToRupeeRatio,
      calculateCallBilling,

      // Call Lock Actions
      acquireCallLock: callLockActions.acquireCallLock,
      releaseCallLock: callLockActions.releaseCallLock,
      answerIncomingCall: callLockActions.answerIncomingCall,
      declineIncomingCall: callLockActions.declineIncomingCall,
      endIncomingCall: callLockActions.endIncomingCall,

      // Moderation Actions
      banUser: moderationActions.banUser,
      unbanUser: moderationActions.unbanUser,
      freezeUserWallet: moderationActions.freezeUserWallet,
      unfreezeUserWallet: moderationActions.unfreezeUserWallet,
      resolveReport: moderationActions.resolveReport,
      dismissReport: moderationActions.dismissReport,
      warnReport: moderationActions.warnReport,
      deleteClient: moderationActions.deleteClient,
      isUserBanned: moderationActions.isUserBanned,
      updateClientCoins: moderationActions.updateClientCoins,
      toggleBanClient: moderationActions.toggleBanClient,
      loginAdmin: moderationActions.loginAdmin,
      logoutAdmin: moderationActions.logoutAdmin,
      isUserBlockedByHost: moderationActions.isUserBlockedByHost,
      blockCaller: moderationActions.blockCaller,
      syncAdminData: moderationActions.syncAdminData,

      // User Auth Actions
      sendUserOtp: userAuth.sendUserOtp,
      verifyUserOtp: userAuth.verifyUserOtp,
      loginWithGoogle: userAuth.loginWithGoogle,
      logoutUser: userAuth.logoutUser,
      updateUserProfile: userAuth.updateUserProfile,
      updateUserNickname: userAuth.updateUserNickname,
      checkNicknameAvailability: userAuth.checkNicknameAvailability,
      blockHost: userAuth.blockHost,
      unblockHost: userAuth.unblockHost,
      deleteUserAccount: userAuth.deleteUserAccount,
    }),
    [
      platformConfig,
      loadPlatformConfig,
      hosts,
      currentHost,
      adminSession,
      userBalance,
      reportedUsers,
      activeCallEvent,
      bannedUsers,
      callTransactions,
      clients,
      userAuth,
      hostActions,
      billingActions,
      callLockActions,
      moderationActions,
    ]
  );

  return <RoseSparkeContext.Provider value={value}>{children}</RoseSparkeContext.Provider>;
}

// Custom Hook to consume Store
export function useRoseSparkeStore() {
  const context = useContext(RoseSparkeContext);
  if (!context) {
    throw new Error("useRoseSparkeStore must be used within a <RoseSparkeProvider>");
  }
  return context;
}

export default useRoseSparkeStore;
