import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useRoseSparkeStore } from "../../../../context/RoseSparkeStore";
import { triggerAdminHaptic } from "../../../../utils/adminAuth";
import { getEffectiveReportStatus } from "../utils/reportFormatters";

export function useReports() {
  const navigate = useNavigate();
  const {
    adminSession,
    logoutAdmin,
    reportedUsers = [],
    clients = [],
    syncAdminData,
  } = useRoseSparkeStore();

  const isAuthenticated = adminSession?.isAuthenticated === true;
  const [isLoadingReports, setIsLoadingReports] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!isAuthenticated || typeof syncAdminData !== "function") {
        if (active) setIsLoadingReports(false);
        return;
      }
      setIsLoadingReports(true);
      try {
        await syncAdminData();
      } finally {
        if (active) setIsLoadingReports(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [isAuthenticated, syncAdminData]);

  const [notice, setNotice] = useState(null);
  const noticeTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  const showNotification = useCallback((message, type = "success") => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setNotice({ message, type });
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissNotification = useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(null);
  }, []);

  const handleSignOut = useCallback(async () => {
    triggerAdminHaptic("tap");
    try {
      await logoutAdmin?.();
    } finally {
      navigate("/admin/login", { replace: true });
    }
  }, [logoutAdmin, navigate]);

  const getClientData = useCallback(
    (userId) => {
      return (clients || []).find((c) => String(c.id) === String(userId)) || null;
    },
    [clients]
  );

  // Summary Metrics consistent with effective row/card status
  const allReports = useMemo(() => reportedUsers || [], [reportedUsers]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let banned = 0;
    let frozen = 0;
    let resolved = 0;

    allReports.forEach((r) => {
      const st = getEffectiveReportStatus(r, getClientData(r.userId));
      if (st.isPending) pending += 1;
      if (st.isBanned) banned += 1;
      if (st.isFrozen) frozen += 1;
      if (st.isResolved) resolved += 1;
    });

    return { pending, banned, frozen, resolved };
  }, [allReports, getClientData]);

  return {
    adminSession,
    allReports,
    clients,
    isLoadingReports,
    notice,
    pendingCount: statusCounts.pending,
    bannedCount: statusCounts.banned,
    frozenCount: statusCounts.frozen,
    resolvedCount: statusCounts.resolved,
    showNotification,
    dismissNotification,
    handleSignOut,
    getClientData,
  };
}
