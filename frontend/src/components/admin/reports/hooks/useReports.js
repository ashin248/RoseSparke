import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useRoseSparkeStore } from "../../../../context/RoseSparkeStore";
import adminApi from "../../../../services/adminApi";
import { DEFAULT_APP_AVATAR } from "../../../../utils/imageUpload";
import { triggerAdminHaptic } from "../../../../utils/adminAuth";
import { getEffectiveReportStatus, isPublicGrievance } from "../utils/reportFormatters";

const PAGE_LIMIT = 50;

export function useReports() {
  const navigate = useNavigate();
  const {
    adminSession,
    logoutAdmin,
    reportedUsers = [],
    clients = [],
  } = useRoseSparkeStore();

  const isAuthenticated = adminSession?.isAuthenticated === true;
  const [isLoadingReports, setIsLoadingReports] = useState(true);
  const [page, setPage] = useState(1);
  const [pagedReports, setPagedReports] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });

  const fetchReportsPage = useCallback(
    async (targetPage = page) => {
      if (!isAuthenticated) {
        setIsLoadingReports(false);
        return;
      }
      setIsLoadingReports(true);
      try {
        const res = await adminApi.getReports({
          page: targetPage,
          limit: PAGE_LIMIT,
        });
        if (res?.success && Array.isArray(res.reports)) {
          const normalized = res.reports.map((r) => {
            const uid = String(r.resolvedTargetUserId || r.reportedUserId || r.userId || "");
            const nextReport = {
              ...r,
              id: String(r._id || r.id),
              userId: uid,
              userAvatar: DEFAULT_APP_AVATAR,
              isGrievance: Boolean(r.isGrievance || r.source === "grievance"),
            };
            delete nextReport.userEmail;
            delete nextReport.email;
            return nextReport;
          });
          setPagedReports(normalized);
          const total = Number(res.total) || normalized.length;
          const totalPages = Math.max(1, Number(res.totalPages) || Math.ceil(total / PAGE_LIMIT));
          setPagination({
            page: Number(res.page) || targetPage,
            limit: Number(res.limit) || PAGE_LIMIT,
            total,
            totalPages,
            hasMore: Boolean(res.hasMore ?? targetPage < totalPages),
          });
        }
      } catch {
        // Fallback to store cache
      } finally {
        setIsLoadingReports(false);
      }
    },
    [isAuthenticated, page]
  );

  useEffect(() => {
    fetchReportsPage(page);
  }, [fetchReportsPage, page]);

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

  // Merge store optimistic status updates onto the active page results
  const allReports = useMemo(() => {
    const base = pagedReports.length > 0 || pagination.total === 0 ? pagedReports : reportedUsers || [];
    if (!reportedUsers?.length || base === reportedUsers) return base;
    const storeById = new Map(reportedUsers.map((r) => [String(r.id), r]));
    return base.map((r) => {
      const storeMatch = storeById.get(String(r.id));
      return storeMatch ? { ...r, status: storeMatch.status, actionTaken: storeMatch.actionTaken ?? r.actionTaken } : r;
    });
  }, [pagedReports, reportedUsers, pagination.total]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let banned = 0;
    let frozen = 0;
    let resolved = 0;
    let dismissed = 0;
    let grievances = 0;

    allReports.forEach((r) => {
      const st = getEffectiveReportStatus(r, getClientData(r.userId));
      if (st.isPending) pending += 1;
      if (st.isBanned) banned += 1;
      if (st.isFrozen) frozen += 1;
      if (st.isResolved) resolved += 1;
      if (st.isDismissed) dismissed += 1;
      if (isPublicGrievance(r)) grievances += 1;
    });

    return { pending, banned, frozen, resolved, dismissed, grievances };
  }, [allReports, getClientData]);

  return {
    adminSession,
    allReports,
    clients,
    isLoadingReports,
    page,
    setPage,
    pagination,
    refreshReports: () => fetchReportsPage(page),
    notice,
    pendingCount: statusCounts.pending,
    bannedCount: statusCounts.banned,
    frozenCount: statusCounts.frozen,
    resolvedCount: statusCounts.resolved,
    dismissedCount: statusCounts.dismissed,
    grievanceCount: statusCounts.grievances,
    showNotification,
    dismissNotification,
    handleSignOut,
    getClientData,
  };
}
