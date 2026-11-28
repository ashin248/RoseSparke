import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  STORAGE_KEY,
  buildInitialHosts,
  defaultPendingHosts,
  defaultReportedUsers,
  defaultCallTransactions,
  defaultClients,
  defaultHostInvites,
  loadInitialStoreState,
} from "./store/storeDefaults";
import { useUserAuth } from "./store/useUserAuth";
import { useHostActions } from "./store/useHostActions";
import { useBillingActions } from "./store/useBillingActions";
import { useCallLockActions } from "./store/useCallLockActions";
import { useModerationActions } from "./store/useModerationActions";
import configApi from "../services/configApi";
import { callPricing, applyServerPricingConfig, calculateCallBilling } from "../config/pricing";

// Re-export defaults and helpers for complete backward compatibility
export {
  STORAGE_KEY,
  buildInitialHosts,
  defaultPendingHosts,
  defaultReportedUsers,
  defaultCallTransactions,
  defaultClients,
  defaultHostInvites,
  loadInitialStoreState,
};

export const RoseSparkeContext = createContext(null);

export function RoseSparkeProvider({ children }) {
  // 1. Clean in-memory state; authoritative data is fetched from backend APIs
  const [initialData] = useState(() => loadInitialStoreState());

  const [platformConfig, setPlatformConfig] = useState({
    coinPackages: [],
    callTimingTable: [],
    hourlyRevenueSplitTable: [],
    callPricing,
    payoutMinAmount: 0,
    dailyAutoLimitINR: 0,
    mobileOnlyMode: false,
    screenProtectionEnabled: false,
    isConfigLoaded: false,
  });

  useEffect(() => {
    let active = true;
    configApi
      .getPricing()
      .then((res) => {
        if (!active || !res?.success) return;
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
        });
      })
      .catch((err) => {
        console.warn("[RoseSparkeStore] Failed to load platform config:", err?.message);
      });

    return () => {
      active = false;
    };
  }, []);

  const [hosts, setHosts] = useState(initialData.hosts);
  const hostsRef = useRef(initialData.hosts);
  useEffect(() => {
    hostsRef.current = hosts;
  }, [hosts]);

  const [pendingHosts, setPendingHosts] = useState(initialData.pendingHosts);
  const [currentHost, setCurrentHost] = useState(initialData.currentHost);
  const [adminSession, setAdminSession] = useState(initialData.adminSession);

  const [adminEarnings, setAdminEarnings] = useState(initialData.adminEarnings);

  const [rewardFund, setRewardFund] = useState(initialData.rewardFund ?? 0);
  const [cashfreeFees, setCashfreeFees] = useState(initialData.cashfreeFees ?? 0);

  const [userBalance, setUserBalance] = useState(initialData.userBalance);
  const userBalanceRef = useRef(initialData.userBalance);
  useEffect(() => {
    userBalanceRef.current = userBalance;
  }, [userBalance]);

  const [reportedUsers, setReportedUsers] = useState(initialData.reportedUsers);
  const [activeCallEvent, setActiveCallEvent] = useState(null);
  const [payoutLogs, setPayoutLogs] = useState(initialData.payoutLogs);
  const [bannedUsers, setBannedUsers] = useState(initialData.bannedUsers);
  const [callTransactions, setCallTransactions] = useState(
    initialData.callTransactions || defaultCallTransactions
  );
  const [clients, setClients] = useState(initialData.clients || defaultClients);
  const [hostInvites, setHostInvites] = useState(
    initialData.hostInvites || defaultHostInvites
  );

  // 2. Inter-hook ref bridges for mutual dependencies without re-render cascades
  const isUserBannedRef = useRef(null);
  const releaseCallLockRef = useRef(null);

  const isUserBannedBridge = useCallback(
    (id) => (isUserBannedRef.current ? isUserBannedRef.current(id) : false),
    []
  );
  const releaseCallLockBridge = useCallback(
    (hostId) => releaseCallLockRef.current?.(hostId),
    []
  );

  // 3. User Authentication Hook
  const userAuth = useUserAuth({
    clients,
    bannedUsers,
    isUserBanned: isUserBannedBridge,
    setUserBalance,
  });

  // 4. Host Management & Presences Hook
  const hostActions = useHostActions({
    hosts,
    setHosts,
    setCurrentHost,
    pendingHosts,
    setPendingHosts,
    setHostInvites,
  });

  // 5. Billing, 4-Way Splits & Wallet Hook
  const billingActions = useBillingActions({
    hostsRef,
    setHosts,
    setCurrentHost,
    setPayoutLogs,
    setAdminEarnings,
    setRewardFund,
    setCashfreeFees,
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

  useEffect(() => {
    isUserBannedRef.current = moderationActions.isUserBanned;
  }, [moderationActions.isUserBanned]);

  // 7. In-Memory Call Locking Hook (Concurrency enforced authoritatively on backend sockets)
  const callLockActions = useCallLockActions({
    hosts,
    setHosts,
    currentHost,
    setCurrentHost,
    activeCallEvent,
    setActiveCallEvent,
    isUserBanned: moderationActions.isUserBanned,
    isUserBlockedByHost: moderationActions.isUserBlockedByHost,
  });

  useEffect(() => {
    releaseCallLockRef.current = callLockActions.releaseCallLock;
  }, [callLockActions.releaseCallLock]);

  // 8. Helper to Reset Store to Initial Clean State
  const resetStoreToDefaults = useCallback(() => {
    const initial = loadInitialStoreState();
    setHosts(initial.hosts);
    setPendingHosts(initial.pendingHosts);
    setCurrentHost(initial.currentHost);
    setAdminSession(initial.adminSession);
    setAdminEarnings(initial.adminEarnings);
    setRewardFund(initial.rewardFund);
    setCashfreeFees(initial.cashfreeFees);
    setUserBalance(initial.userBalance);
    setReportedUsers(initial.reportedUsers);
    setActiveCallEvent(null);
    setPayoutLogs(initial.payoutLogs);
    setBannedUsers(initial.bannedUsers);
    setCallTransactions(initial.callTransactions);
    setClients(initial.clients);
    setHostInvites(initial.hostInvites);
  }, []);

  // 9. Compose complete context value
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

      // State
      hosts,
      pendingHosts,
      currentHost,
      adminSession,
      adminEarnings,
      rewardFund,
      cashfreeFees,
      userBalance,
      reportedUsers,
      activeCallEvent,
      payoutLogs,
      bannedUsers,
      callTransactions,
      clients,
      hostInvites,
      authUser: userAuth.authUser,
      currentUser: userAuth.authUser,
      isAuthLoading: userAuth.isAuthLoading,
      isHostAuthLoading: hostActions.isHostAuthLoading,
      isAdminAuthLoading: moderationActions.isAdminAuthLoading,

      // Host Actions
      registerHost: hostActions.registerHost,
      approveHost: hostActions.approveHost,
      rejectHost: hostActions.rejectHost,
      updateHostStatus: hostActions.updateHostStatus,
      addHostDirectly: hostActions.addHostDirectly,
      toggleHostOnline: hostActions.toggleHostOnline,
      updateHostProfile: hostActions.updateHostProfile,
      removeHost: hostActions.removeHost,
      updateHostPin: hostActions.updateHostPin,
      createHostInvite: hostActions.createHostInvite,
      revokeHostInvite: hostActions.revokeHostInvite,
      deleteHostInvite: hostActions.deleteHostInvite,
      markHostInviteUsed: hostActions.markHostInviteUsed,
      loginHost: hostActions.loginHost,
      logoutHost: hostActions.logoutHost,
      setCurrentHost,

      // Billing Actions
      addHostEarnings: billingActions.addHostEarnings,
      syncHostBalance: billingActions.syncHostBalance,
      hostWithdraw: billingActions.hostWithdraw,
      addAdminEarnings: billingActions.addAdminEarnings,
      adminWithdraw: billingActions.adminWithdraw,
      addRewardFund: billingActions.addRewardFund,
      addCashfreeFees: billingActions.addCashfreeFees,
      deductUserCoins: billingActions.deductUserCoins,
      addUserCoins: billingActions.addUserCoins,
      setUserBalance: billingActions.setUserBalance,
      processCallBilling: billingActions.processCallBilling,
      deductCallMinute: billingActions.deductCallMinute,
      recordCallTransaction: billingActions.recordCallTransaction,
      coinToRupeeRatio: platformConfig.callPricing.coinToRupeeRatio,
      calculateCallBilling,

      // Call Lock Actions
      acquireCallLock: callLockActions.acquireCallLock,
      requestCallLock: callLockActions.requestCallLock,
      releaseCallLock: callLockActions.releaseCallLock,
      triggerIncomingCall: callLockActions.triggerIncomingCall,
      answerIncomingCall: callLockActions.answerIncomingCall,
      declineIncomingCall: callLockActions.declineIncomingCall,
      endIncomingCall: callLockActions.endIncomingCall,

      // Moderation Actions
      reportUser: moderationActions.reportUser,
      banUser: moderationActions.banUser,
      unbanUser: moderationActions.unbanUser,
      freezeUserWallet: moderationActions.freezeUserWallet,
      unfreezeUserWallet: moderationActions.unfreezeUserWallet,
      resolveReport: moderationActions.resolveReport,
      isUserBanned: moderationActions.isUserBanned,
      warnUser: moderationActions.warnUser,
      dismissReport: moderationActions.dismissReport,
      updateClientCoins: moderationActions.updateClientCoins,
      toggleBanClient: moderationActions.toggleBanClient,
      loginAdmin: moderationActions.loginAdmin,
      logoutAdmin: moderationActions.logoutAdmin,
      updateAdminPassword: moderationActions.updateAdminPassword,
      isUserBlockedByHost: moderationActions.isUserBlockedByHost,
      blockCaller: moderationActions.blockCaller,
      syncAdminData: moderationActions.syncAdminData,

      // General Actions
      resetStoreToDefaults,

      // User Auth Actions
      loginUser: userAuth.loginUser,
      registerUser: userAuth.registerUser,
      sendUserOtp: userAuth.sendUserOtp,
      verifyUserOtp: userAuth.verifyUserOtp,
      resendUserOtp: userAuth.resendUserOtp,
      loginWithGoogle: userAuth.loginWithGoogle,
      logoutUser: userAuth.logoutUser,
      updateUserProfile: userAuth.updateUserProfile,
      updateUserNickname: userAuth.updateUserNickname,
      checkNicknameAvailability: userAuth.checkNicknameAvailability,
      forgotUserPassword: userAuth.forgotUserPassword,
      resetUserPassword: userAuth.resetUserPassword,
      browserQuickConnectUser: userAuth.browserQuickConnectUser,
      validateUserEmail: userAuth.validateUserEmail,
    }),
    [
      platformConfig,
      hosts,
      pendingHosts,
      currentHost,
      adminSession,
      adminEarnings,
      rewardFund,
      cashfreeFees,
      userBalance,
      reportedUsers,
      activeCallEvent,
      payoutLogs,
      bannedUsers,
      callTransactions,
      clients,
      hostInvites,
      userAuth,
      hostActions,
      billingActions,
      callLockActions,
      moderationActions,
      resetStoreToDefaults,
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
