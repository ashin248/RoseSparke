import { useState, useEffect, useCallback, useRef } from "react";
import adminApi, { adminTokenStorage } from "../../services/adminApi";
import { isCrossOriginApi } from "../../utils/apiClient";
import { DEFAULT_APP_AVATAR, resolveAvatarSrc } from "../../utils/imageUpload";
import { clearLegacyAdminCredentials } from "../../utils/adminAuth";

function matchesBannedEntry(entry, idStr) {
  if (typeof entry === "object" && entry !== null) {
    return (
      (entry.id !== undefined && entry.id !== null && String(entry.id) === idStr) ||
      (entry.userId !== undefined && entry.userId !== null && String(entry.userId) === idStr) ||
      (entry.callerId !== undefined && entry.callerId !== null && String(entry.callerId) === idStr)
    );
  }
  return String(entry) === idStr;
}

/**
 * Custom hook for Safety Moderation, Client Management, and Admin Authentication/Sync.
 */
export function useModerationActions({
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
  authUser,
  setAuthUser,
  setUserBalance,
  activeCallEvent,
  releaseCallLock,
}) {
  const [isAdminAuthLoading, setIsAdminAuthLoading] = useState(true);
  const adminAuthSeqRef = useRef(0);

  // Sync complete Admin panel data (ladies directory, clients, abuse reports) directly from MongoDB
  const syncAdminData = useCallback(async () => {
    try {
      const [ladiesRes, clientsRes, reportsRes] = await Promise.all([
        adminApi.getLadies().catch(() => null),
        adminApi.getClients().catch(() => null),
        adminApi.getReports().catch(() => null),
      ]);

      if (ladiesRes && ladiesRes.success && Array.isArray(ladiesRes.ladies)) {
        setHosts(
          ladiesRes.ladies.map((h) => {
            const resolvedPhoto = resolveAvatarSrc(h.image || h.avatar);
            return {
              ...h,
              id: String(h._id || h.id),
              image: resolvedPhoto,
              avatar: resolvedPhoto,
              online: Boolean(h.isOnline || h.online),
              isOnline: Boolean(h.isOnline || h.online),
              isBusy: Boolean(h.isBusy),
            };
          })
        );
      }

      const clientCodeMap = new Map();
      if (clientsRes && clientsRes.success && Array.isArray(clientsRes.clients)) {
        const sanitizedClients = clientsRes.clients.map((c) => {
          const cid = String(c._id || c.id);
          if (c.userCode) {
            clientCodeMap.set(cid, String(c.userCode));
          }
          const nextClient = {
            ...c,
            id: cid,
            avatar: DEFAULT_APP_AVATAR,
          };
          delete nextClient.email;
          return nextClient;
        });
        setClients(sanitizedClients);
      }

      if (reportsRes && reportsRes.success && Array.isArray(reportsRes.reports)) {
        setReportedUsers(
          reportsRes.reports.map((r) => {
            const uid = String(r.reportedUserId || r.userId);
            const nextReport = {
              ...r,
              id: String(r._id || r.id),
              userId: uid,
              userCode: r.userCode || clientCodeMap.get(uid) || "",
              userAvatar: DEFAULT_APP_AVATAR,
            };
            delete nextReport.userEmail;
            delete nextReport.email;
            return nextReport;
          })
        );
      }
    } catch (syncErr) {
      console.warn("[syncAdminData] Error:", syncErr?.message);
    }
  }, [setHosts, setClients, setReportedUsers]);

  // Purge any legacy plaintext admin credentials from localStorage on mount
  useEffect(() => {
    clearLegacyAdminCredentials();
  }, []);

  // Restore Admin session strictly from backend JWT/cookie when on /admin* or when an admin token exists
  useEffect(() => {
    let isMounted = true;
    const startSeq = adminAuthSeqRef.current;

    async function restoreAdminSession() {
      const hasAdminToken = Boolean(adminTokenStorage.get());
      const pathname =
        typeof window !== "undefined" ? window.location.pathname : "";
      const isProtectedAdminRoute =
        pathname.startsWith("/admin") && pathname !== "/admin/login";

      if (!hasAdminToken && (isCrossOriginApi() || !isProtectedAdminRoute)) {
        if (isMounted) {
          setIsAdminAuthLoading(false);
        }
        return;
      }

      try {
        const res = await adminApi.getMetrics();
        if (!isMounted || adminAuthSeqRef.current !== startSeq) return;
        if (res?.success === true) {
          setAdminSession({
            isAuthenticated: true,
            adminId: res?.admin?.id || "admin",
            adminName: res?.admin?.name || "Administrator",
            loginTime: new Date().toISOString(),
          });
        } else {
          setAdminSession({ isAuthenticated: false, adminId: null });
        }
      } catch {
        if (isMounted && adminAuthSeqRef.current === startSeq) {
          setAdminSession({ isAuthenticated: false, adminId: null });
        }
      } finally {
        if (isMounted) {
          setIsAdminAuthLoading(false);
        }
      }
    }

    restoreAdminSession();
    return () => {
      isMounted = false;
    };
  }, [setAdminSession]);

  // Sync admin data whenever adminSession becomes authenticated
  useEffect(() => {
    if (adminSession?.isAuthenticated) {
      syncAdminData();
    }
  }, [adminSession?.isAuthenticated, syncAdminData]);

  // Check if User is Banned
  const isUserBanned = useCallback(
    (userId) => {
      if (!userId) return false;
      const idStr = String(userId);
      const inBannedList = (bannedUsers || []).some((u) => {
        if (typeof u === "object" && u !== null) {
          return (
            String(u.id || u.userId || u.callerId) === idStr ||
            String(u.ip) === idStr ||
            String(u.session) === idStr
          );
        }
        return String(u) === idStr;
      });
      const inClientList = (clients || []).some(
        (c) => String(c.id) === idStr && (c.isBanned || c.status === "banned")
      );
      const inReportedList = (reportedUsers || []).some(
        (r) => String(r.userId) === idStr && r.status === "banned"
      );
      return inBannedList || inClientList || inReportedList;
    },
    [bannedUsers, clients, reportedUsers]
  );

  // Check if a caller is blocked by a specific host
  const isUserBlockedByHost = useCallback(
    (hostId, userId) => {
      if (!userId || !hostId) return false;
      const idStr = String(userId);
      if (isUserBanned(idStr)) return true;
      const host = (hosts || []).find((h) => String(h.id) === String(hostId));
      if (!host) return false;
      const blockedList = Array.isArray(host.blockedUserIds) ? host.blockedUserIds : [];
      return blockedList.some((b) => String(b) === idStr);
    },
    [hosts, isUserBanned]
  );

  // 1. Report Misconduct Incident & Auto-Block User
  const reportUser = useCallback(
    ({ hostId, hostName, userId, userName, reason, notes, callDuration, callType, severity }) => {
      const idStr = String(userId || `user_${Date.now()}`);
      const matchingClient = (clients || []).find(
        (c) => String(c.id) === idStr || c.nickname === userName
      );
      const matchingHost = (hosts || []).find((h) => String(h.id) === String(hostId));

      let reasonTag = "Other";
      const lower = (reason || "").toLowerCase();
      if (lower.includes("nudity") || lower.includes("indecency") || lower.includes("explicit")) {
        reasonTag = "Nudity";
      } else if (lower.includes("abuse") || lower.includes("harass") || lower.includes("verbal")) {
        reasonTag = "Abusive Language";
      } else if (lower.includes("underage") || lower.includes("minor")) {
        reasonTag = "Underage Caller";
      } else if (lower.includes("fraud") || lower.includes("policy")) {
        reasonTag = "Fraud / Violation";
      }

      const incident = {
        id: `rep_${Date.now()}`,
        reportedByHostId: hostId || "anonymous",
        hostName: hostName || matchingHost?.name || "Host",
        hostAvatar: matchingHost?.image || matchingHost?.avatar || "",
        userId: idStr,
        userCode: matchingClient?.userCode || "",
        userName: userName || matchingClient?.nickname || "Reported User",
        userPhone: matchingClient?.phone || "",
        userAvatar: DEFAULT_APP_AVATAR,
        reason: reason || "Inappropriate behavior",
        reasonTag,
        notes: notes || "",
        timestamp: "Today, Just now",
        date: new Date().toISOString(),
        callDuration: callDuration || "00:00",
        callType: callType || "video",
        severity: severity || "urgent",
        status: "pending",
        actionTimestamp: null,
      };

      setReportedUsers((prev) => [incident, ...prev]);
      return incident;
    },
    [clients, hosts, setReportedUsers]
  );

  // 2. Admin Moderation: One-Click Permanent Ban
  const banUser = useCallback(
    async (userId, reason = "Severe Violations of Community Guidelines") => {
      if (!userId) return { success: false, message: "User ID is required." };
      const idStr = String(userId);

      try {
        const res = await adminApi.banClient(idStr, true, reason);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to ban user on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to ban user on server.",
        };
      }

      const actionTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      setBannedUsers((prev) => [...new Set([...(prev || []), idStr])]);

      setClients((prev) =>
        prev.map((c) =>
          String(c.id) === idStr
            ? { ...c, isBanned: true, status: "banned", bannedReason: reason }
            : c
        )
      );

      setReportedUsers((prev) =>
        prev.map((r) =>
          String(r.userId) === idStr
            ? {
                ...r,
                status: "banned",
                adminAction: "banned",
                actionTimestamp: `Today, ${actionTime}`,
              }
            : r
        )
      );

      if (
        authUser &&
        (String(authUser.id) === idStr ||
          (authUser.userCode && String(authUser.userCode).toUpperCase() === idStr.toUpperCase()))
      ) {
        try {
          localStorage.removeItem("rosesparke_auth_token");
          localStorage.removeItem("rosesparke_auth_user");
        } catch {}
        setAuthUser(null);
      }

      return {
        success: true,
        message: `User ${userId} has been permanently banned and session terminated.`,
      };
    },
    [authUser, setBannedUsers, setClients, setReportedUsers, setAuthUser]
  );

  // 3. Admin Moderation: Freeze User Wallet (100% Backend-Authoritative)
  const freezeUserWallet = useCallback(
    async (userId, reason = "Wallet frozen by Administrator") => {
      if (!userId) return { success: false, confiscatedCoins: 0, message: "User ID is required." };
      const idStr = String(userId);

      let res;
      try {
        res = await adminApi.freezeClient(idStr, reason);
        if (!res?.success) {
          return {
            success: false,
            confiscatedCoins: 0,
            message: res?.message || "Failed to freeze wallet on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          confiscatedCoins: 0,
          message: err?.data?.message || err?.message || "Failed to freeze wallet on server.",
        };
      }

      const targetClient = (clients || []).find((c) => String(c.id) === idStr);
      const frozenCount = Number(res.frozenCoins ?? targetClient?.coinBalance ?? 0);
      const actionTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      setClients((prev) =>
        prev.map((c) =>
          String(c.id) === idStr
            ? {
                ...c,
                isWalletFrozen: true,
                frozenCoins: frozenCount,
              }
            : c
        )
      );

      if (authUser && String(authUser.id) === idStr) {
        setAuthUser((prev) => (prev ? { ...prev, isWalletFrozen: true, frozenCoins: frozenCount } : prev));
      }

      setReportedUsers((prev) =>
        prev.map((r) =>
          String(r.userId) === idStr
            ? {
                ...r,
                status: "frozen",
                adminAction: "frozen",
                actionTimestamp: `Today, ${actionTime}`,
              }
            : r
        )
      );

      return { success: true, confiscatedCoins: frozenCount };
    },
    [clients, authUser, setClients, setAuthUser, setReportedUsers]
  );

  // 4. Admin Moderation: Unfreeze User Wallet (100% Backend-Authoritative)
  const unfreezeUserWallet = useCallback(
    async (userId) => {
      if (!userId) return { success: false, message: "User ID is required." };
      const idStr = String(userId);

      let res;
      try {
        res = await adminApi.unfreezeClient(idStr);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to unfreeze wallet on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to unfreeze wallet on server.",
        };
      }

      const restoredCoins = res?.user?.coinBalance;
      setClients((prev) =>
        prev.map((c) => {
          if (String(c.id) === idStr) {
            return {
              ...c,
              isWalletFrozen: false,
              ...(typeof restoredCoins === "number" ? { coinBalance: restoredCoins } : {}),
              frozenCoins: 0,
            };
          }
          return c;
        })
      );

      if (authUser && String(authUser.id) === idStr) {
        if (typeof restoredCoins === "number") {
          setUserBalance(restoredCoins);
        }
        setAuthUser((prev) =>
          prev
            ? {
                ...prev,
                isWalletFrozen: false,
                frozenCoins: 0,
                ...(typeof restoredCoins === "number" ? { coinBalance: restoredCoins } : {}),
              }
            : prev
        );
      }

      return { success: true };
    },
    [authUser, setClients, setAuthUser, setUserBalance]
  );

  // 5. Admin Moderation: Resolve / Dismiss Report
  const resolveReport = useCallback(
    async (reportId, actionTaken = "Resolved by Administrator") => {
      if (!reportId) return { success: false, message: "Report ID is required." };

      try {
        const res = await adminApi.resolveReport(reportId, actionTaken);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to resolve report on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to resolve report on server.",
        };
      }

      const actionTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setReportedUsers((prev) =>
        prev.map((r) =>
          String(r.id) === String(reportId)
            ? {
                ...r,
                status: "resolved",
                adminAction: "resolved",
                actionTaken,
                actionTimestamp: `Today, ${actionTime}`,
              }
            : r
        )
      );
      return { success: true };
    },
    [setReportedUsers]
  );

  const dismissReport = useCallback(
    (reportId) => {
      return resolveReport(reportId);
    },
    [resolveReport]
  );

  // 6. Admin Moderation: Warn User (100% Backend-Authoritative)
  const warnUser = useCallback(
    async (reportId, actionTaken = "Official Warning Issued by Moderator") => {
      if (!reportId) return { success: false, message: "Report ID is required." };
      try {
        const res = await adminApi.warnReport(reportId, actionTaken);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to issue warning on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to issue warning on server.",
        };
      }

      setReportedUsers((prev) =>
        prev.map((r) => (String(r.id) === String(reportId) ? { ...r, status: "warned", actionTaken } : r))
      );
      return { success: true };
    },
    [setReportedUsers]
  );

  // 7. Admin Moderation: Unban User (Pardon)
  const unbanUser = useCallback(
    async (userId) => {
      if (!userId) return { success: false, message: "User ID is required." };
      const idStr = String(userId);

      try {
        const res = await adminApi.banClient(idStr, false);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to unban user on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to unban user on server.",
        };
      }

      const actionTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      setBannedUsers((prev) => (prev || []).filter((u) => !matchesBannedEntry(u, idStr)));
      setClients((prev) =>
        prev.map((c) =>
          String(c.id) === idStr
            ? { ...c, isBanned: false, status: "active", banReason: null, bannedReason: null }
            : c
        )
      );
      setReportedUsers((prev) =>
        prev.map((r) =>
          String(r.userId) === idStr
            ? {
                ...r,
                status: "resolved",
                adminAction: "unbanned",
                actionTimestamp: `Today, ${actionTime}`,
              }
            : r
        )
      );
      return { success: true };
    },
    [setBannedUsers, setClients, setReportedUsers]
  );

  // 8. Host Caller Block (Updates local host block list while backend /api/auth/block-user handles 3-strike platform bans)
  const blockCaller = useCallback(
    ({ hostId, userId, reason = "Inappropriate behavior during call", autoBanned = false }) => {
      if (!userId) return { success: false, message: "Missing userId" };
      const idStr = String(userId);

      if (hostId) {
        setHosts((prev) =>
          prev.map((h) => {
            if (String(h.id) === String(hostId)) {
              const currentBlocked = Array.isArray(h.blockedUserIds) ? h.blockedUserIds : [];
              return {
                ...h,
                blockedUserIds: [...new Set([...currentBlocked, idStr])],
              };
            }
            return h;
          })
        );
        setCurrentHost((prev) => {
          if (prev && String(prev.id) === String(hostId)) {
            const currentBlocked = Array.isArray(prev.blockedUserIds) ? prev.blockedUserIds : [];
            return {
              ...prev,
              blockedUserIds: [...new Set([...currentBlocked, idStr])],
            };
          }
          return prev;
        });
      }

      if (autoBanned) {
        setBannedUsers((prev) => [...new Set([...(prev || []), idStr])]);
        setClients((prev) =>
          prev.map((c) =>
            String(c.id) === idStr
              ? { ...c, isBanned: true, status: "banned", bannedReason: reason }
              : c
          )
        );
      }

      const targetHostId = hostId || activeCallEvent?.hostId;
      if (releaseCallLock) {
        releaseCallLock(targetHostId);
      }

      return {
        success: true,
        message: "Caller has been blocked from calling you.",
      };
    },
    [activeCallEvent, releaseCallLock, setBannedUsers, setHosts, setCurrentHost, setClients]
  );

  // 9. Client Coins Management for Admin
  const updateClientCoins = useCallback(
    async (clientId, newCoins, addedDelta, options = {}) => {
      if (!clientId) return { success: false, message: "Client ID is required." };
      const idStr = String(clientId);
      const amt = Math.max(0, Number(newCoins) || 0);

      try {
        const res = await adminApi.updateClientCoins(idStr, amt, undefined, options);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to update client coins on server.",
          };
        }
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to update client coins on server.",
        };
      }

      setClients((prev) =>
        prev.map((c) => {
          if (String(c.id) === idStr) {
            const prevBalance = Number(c.coinBalance) || 0;
            const currentPurchased =
              typeof c.totalPurchasedCoins === "number"
                ? c.totalPurchasedCoins
                : prevBalance + (Number(c.totalSpentCoins) || 0);
            const delta =
              addedDelta !== undefined
                ? Math.max(0, Number(addedDelta) || 0)
                : Math.max(0, amt - prevBalance);
            return {
              ...c,
              coinBalance: amt,
              totalPurchasedCoins: currentPurchased + delta,
            };
          }
          return c;
        })
      );
      if (authUser && String(authUser.id) === idStr) {
        setUserBalance(amt);
      }

      return { success: true, coinBalance: amt };
    },
    [authUser, setClients, setUserBalance]
  );

  // 10. Toggle Client Ban for Admin
  const toggleBanClient = useCallback(
    async (clientId, reason = "Suspended by Administrator") => {
      if (!clientId) {
        throw new Error("Client ID is required.");
      }
      const idStr = String(clientId);
      const currentClient = (clients || []).find((c) => String(c.id) === idStr);
      const nextBanned = !currentClient?.isBanned;
      const prevClients = clients;
      const prevBanned = bannedUsers;

      setClients((prev) =>
        prev.map((c) =>
          String(c.id) === idStr
            ? {
                ...c,
                isBanned: nextBanned,
                status: nextBanned ? "banned" : "active",
                banReason: nextBanned ? reason : null,
              }
            : c
        )
      );

      setBannedUsers((prev) => {
        const list = prev || [];
        const exists = list.some((entry) => matchesBannedEntry(entry, idStr));
        if (nextBanned) {
          return exists ? list : [...list, idStr];
        }
        return list.filter((entry) => !matchesBannedEntry(entry, idStr));
      });

      try {
        const res = await adminApi.banClient(idStr, nextBanned, reason);
        if (!res?.success) {
          setClients(prevClients);
          setBannedUsers(prevBanned);
          throw new Error(res?.message || "Failed to update client ban status on server.");
        }
        return { success: true, isBanned: nextBanned };
      } catch (err) {
        setClients(prevClients);
        setBannedUsers(prevBanned);
        throw err;
      }
    },
    [clients, bannedUsers, setClients, setBannedUsers]
  );

  // 11. Admin Authentication (100% backend-authoritative)
  const loginAdmin = useCallback(
    async (usernameOrPassword, maybePassword) => {
      if (
        typeof usernameOrPassword === "object" &&
        usernameOrPassword !== null &&
        usernameOrPassword.verifiedByBackend === true
      ) {
        const session = {
          isAuthenticated: true,
          adminId: usernameOrPassword.adminId || "admin",
          adminName: usernameOrPassword.adminName || "Administrator",
          loginTime: new Date().toISOString(),
        };
        adminAuthSeqRef.current += 1;
        setAdminSession(session);
        setIsAdminAuthLoading(false);
        return { success: true };
      }

      let username = "admin";
      let password = "";

      if (maybePassword !== undefined) {
        username = String(usernameOrPassword || "").trim() || "admin";
        password = String(maybePassword || "");
      } else if (typeof usernameOrPassword === "object" && usernameOrPassword !== null) {
        username = String(usernameOrPassword.username || "").trim() || "admin";
        password = String(usernameOrPassword.password || "");
      } else {
        password = String(usernameOrPassword || "");
      }

      if (!password.trim()) {
        return {
          success: false,
          message: "Please enter your Admin Password.",
        };
      }

      try {
        const res = await adminApi.login(username, password);
        if (res?.success) {
          const session = {
            isAuthenticated: true,
            adminId: res?.admin?.id || username,
            adminName: res?.admin?.name || "Administrator",
            loginTime: new Date().toISOString(),
          };
          adminAuthSeqRef.current += 1;
          setAdminSession(session);
          setIsAdminAuthLoading(false);
          return { success: true, admin: res.admin };
        }
        return {
          success: false,
          status: res?.status,
          code: res?.code,
          retryAfterSeconds: res?.retryAfterSeconds,
          message: res?.message || "Invalid username or password. Please check your credentials.",
        };
      } catch (err) {
        return {
          success: false,
          status: err?.status,
          code: err?.code,
          retryAfterSeconds: err?.retryAfterSeconds,
          message:
            err?.data?.message ||
            err?.message ||
            "Unable to authenticate with administrator backend.",
        };
      }
    },
    [setAdminSession]
  );

  const updateAdminPasswordStore = useCallback(async (currentPassword, newPassword, username) => {
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      !currentPassword.trim() ||
      !newPassword.trim()
    ) {
      return {
        success: false,
        message: "Backend authentication is required to update admin password.",
      };
    }

    try {
      const res = username
        ? await adminApi.changePassword(currentPassword.trim(), newPassword.trim(), username)
        : await adminApi.changePassword(currentPassword.trim(), newPassword.trim());

      if (!res || res.success === false) {
        return {
          success: false,
          status: res?.status,
          code: res?.code,
          retryAfterSeconds: res?.retryAfterSeconds,
          message: res?.message || "Failed to update admin password on server.",
        };
      }

      clearLegacyAdminCredentials();
      return res;
    } catch (err) {
      return {
        success: false,
        status: err?.status,
        code: err?.code,
        retryAfterSeconds: err?.retryAfterSeconds,
        message: err?.data?.message || err?.message || "Failed to update admin password on server.",
      };
    }
  }, []);

  const logoutAdmin = useCallback(async () => {
    try {
      await adminApi.logout?.();
    } catch (err) {
      console.warn("[logoutAdmin] Backend logout error:", err);
    } finally {
      clearLegacyAdminCredentials();
      adminAuthSeqRef.current += 1;
      setAdminSession({ isAuthenticated: false, adminId: null });
      setIsAdminAuthLoading(false);
    }
  }, [setAdminSession]);

  return {
    isAdminAuthLoading,
    syncAdminData,
    isUserBanned,
    isUserBlockedByHost,
    reportUser,
    banUser,
    freezeUserWallet,
    unfreezeUserWallet,
    resolveReport,
    dismissReport,
    warnUser,
    unbanUser,
    blockCaller,
    updateClientCoins,
    toggleBanClient,
    loginAdmin,
    logoutAdmin,
    updateAdminPassword: updateAdminPasswordStore,
  };
}

export default useModerationActions;
