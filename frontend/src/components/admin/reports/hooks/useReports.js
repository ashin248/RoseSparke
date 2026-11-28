import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useRoseSparkeStore } from "../../../../context/RoseSparkeStore";
import { triggerAdminHaptic } from "../../../../utils/adminAuth";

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

  useEffect(() => {
    if (isAuthenticated && typeof syncAdminData === "function") {
      syncAdminData();
    }
  }, [isAuthenticated, syncAdminData]);

  const [notice, setNotice] = useState("");
  const noticeTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  const showNotification = useCallback((msg) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setNotice(msg);
    noticeTimerRef.current = setTimeout(() => {
      setNotice("");
      noticeTimerRef.current = null;
    }, 4500);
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

  // Summary Metrics
  const allReports = useMemo(() => reportedUsers || [], [reportedUsers]);
  const pendingCount = useMemo(
    () => allReports.filter((r) => r.status === "pending").length,
    [allReports]
  );
  const bannedCount = useMemo(
    () => allReports.filter((r) => r.status === "banned").length,
    [allReports]
  );
  const frozenCount = useMemo(
    () => allReports.filter((r) => r.status === "frozen").length,
    [allReports]
  );
  const resolvedCount = useMemo(
    () =>
      allReports.filter(
        (r) => r.status === "resolved" || r.status === "dismissed"
      ).length,
    [allReports]
  );

  return {
    adminSession,
    allReports,
    clients,
    notice,
    pendingCount,
    bannedCount,
    frozenCount,
    resolvedCount,
    showNotification,
    handleSignOut,
    getClientData,
  };
}
