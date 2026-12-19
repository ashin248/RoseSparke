
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Users,
  Search,
  Coins,
  Ban,
  CheckCircle2,
  X,
  Mail,
  Video,
  PhoneCall,
  Clock,
  Calendar,
  Flag,
  KeyRound,
  ShieldCheck,
  Copy,
  Check,
  AlertCircle,
  Snowflake,
  Unlock,
  Trash2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import adminApi from "../../services/adminApi";
import { DEFAULT_APP_AVATAR } from "../../utils/imageUpload";
import { triggerHaptic } from "../../utils/haptics";
import {
  playAdminSuccessSound,
  playAdminStepSound,
  playAdminErrorSound,
  triggerAdminHaptic,
} from "../../utils/adminAuth";

const EMPTY_CLIENTS = [];
const EMPTY_SESSIONS = [];

const formatNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : "0";
};

const getClientSessions = (client) => {
  return Array.isArray(client?.sessions) ? client.sessions : EMPTY_SESSIONS;
};

const getClientName = (client) => {
  return client?.nickname || client?.name || "User";
};

const getInitial = (name) => {
  return String(name || "U").charAt(0).toUpperCase();
};

function ClientAvatar({ name, sizeClass, borderClass, textClass }) {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-gradient-to-tr from-cyan-600 to-blue-600 ${borderClass} flex items-center justify-center font-bold text-white ${textClass} shrink-0`}
      >
        {getInitial(name)}
      </div>
    );
  }

  return (
    <img
      src={DEFAULT_APP_AVATAR}
      alt={name}
      onError={() => setHasError(true)}
      className={`${sizeClass} rounded-full object-cover ${borderClass} shrink-0`}
    />
  );
}

const CLIENTS_PAGE_LIMIT = 24;

export default function AdminClientsList() {
  const {
    updateClientCoins,
    toggleBanClient,
    freezeUserWallet,
    unfreezeUserWallet,
    deleteClient,
  } = useRoseSparkeStore();

  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [serverClients, setServerClients] = useState(EMPTY_CLIENTS);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: CLIENTS_PAGE_LIMIT,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });
  const [serverStats, setServerStats] = useState(null);
  const [notice, setNotice] = useState(null);
  const [isLoadingClients, setIsLoadingClients] = useState(true);
  const [isRefreshingClients, setIsRefreshingClients] = useState(false);

  const [adjustingClientId, setAdjustingClientId] = useState(null);
  const [coinInput, setCoinInput] = useState("500");
  const [coinMode, setCoinMode] = useState("add");
  const [coinFundingSource, setCoinFundingSource] = useState("paid");
  const [coinNetAmountINR, setCoinNetAmountINR] = useState("");
  const [isSavingCoins, setIsSavingCoins] = useState(false);
  const [togglingBanId, setTogglingBanId] = useState(null);
  const [busyActionClientId, setBusyActionClientId] = useState(null);

  const [historyClientId, setHistoryClientId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  // Dedicated User ID Section (Only standard Admin place where Email is revealed, strictly audit-logged)
  const [userIdModalOpen, setUserIdModalOpen] = useState(false);
  const [userIdLookupInput, setUserIdLookupInput] = useState("");
  const [userIdLoading, setUserIdLoading] = useState(false);
  const [userIdIdentity, setUserIdIdentity] = useState(null);
  const [userIdError, setUserIdError] = useState("");
  const [copiedField, setCopiedField] = useState("");

  const searchInputRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const copiedTimerRef = useRef(null);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchClientsPage = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setIsLoadingClients(true);
    try {
      const res = await adminApi.getClients({
        page,
        limit: CLIENTS_PAGE_LIMIT,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      });
      if (seq !== fetchSeqRef.current) return;
      if (res?.success && Array.isArray(res.clients)) {
        const sanitized = res.clients.map((c) => {
          const next = {
            ...c,
            id: String(c._id || c.id),
            avatar: DEFAULT_APP_AVATAR,
          };
          delete next.email;
          return next;
        });
        setServerClients(sanitized);
        if (res.pagination) {
          setPagination({
            page: Number(res.pagination.page) || page,
            limit: Number(res.pagination.limit) || CLIENTS_PAGE_LIMIT,
            total: Number(res.pagination.total) || sanitized.length,
            totalPages: Math.max(1, Number(res.pagination.totalPages) || 1),
            hasMore: Boolean(res.pagination.hasMore),
          });
        }
        if (res.stats) {
          setServerStats(res.stats);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoadingClients(false);
      }
    }
  }, [page, debouncedSearch, statusFilter]);

  useEffect(() => {
    fetchClientsPage();
  }, [fetchClientsPage]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const showNotice = (message, type = "success") => {
    setNotice({ message, type });

    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }

    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  };

  const closeNotice = () => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }

    setNotice(null);
  };

  const handleOpenCoinModal = (client) => {
    if (!client?.id || isSavingCoins) return;

    triggerHaptic(10);
    playAdminStepSound();

    setAdjustingClientId(client.id);
    setCoinInput("500");
    setCoinMode("add");
    setCoinFundingSource("paid");
    setCoinNetAmountINR("");
  };

  const executeSaveCoins = async (targetClient, newTotal, addedDelta, coinOptions) => {
    if (
      !targetClient?.id ||
      isSavingCoins ||
      typeof updateClientCoins !== "function"
    ) {
      return;
    }

    setIsSavingCoins(true);
    try {
      const res = await updateClientCoins(
        targetClient.id,
        newTotal,
        addedDelta,
        coinOptions
      );

      if (res?.success === false) {
        throw new Error(
          res?.message ||
            res?.error ||
            "Unable to update the client's coin balance."
        );
      }

      playAdminSuccessSound();
      triggerAdminHaptic("success");

      showNotice(
        `Updated ${getClientName(targetClient)}'s balance: now ${formatNumber(newTotal)} coins`,
        "success"
      );

      setAdjustingClientId(null);
      await fetchClientsPage();
    } catch (error) {
      console.error("Failed to update client coins:", error);

      playAdminErrorSound();
      triggerAdminHaptic("error");

      showNotice(
        error?.message || "Unable to update the client's coin balance.",
        "error"
      );
    } finally {
      setIsSavingCoins(false);
    }
  };

  const handleSaveCoins = async (event) => {
    event.preventDefault();

    if (
      !adjustingClient?.id ||
      isSavingCoins ||
      typeof updateClientCoins !== "function"
    ) {
      return;
    }

    const trimmedInput = String(coinInput ?? "").trim();
    const amount = trimmedInput === "" ? NaN : Number(trimmedInput);
    const currentBalance = Number(adjustingClient.coinBalance) || 0;
    const isInvalidAmount =
      !Number.isSafeInteger(amount) ||
      (coinMode === "add" ? amount <= 0 : amount < 0) ||
      !Number.isFinite(currentBalance);

    if (isInvalidAmount) {
      showNotice(
        coinMode === "add"
          ? "Please enter a valid positive whole number of coins."
          : "Please enter a valid whole number of coins (0 or greater).",
        "error"
      );
      return;
    }

    const newTotal =
      coinMode === "add"
        ? currentBalance + amount
        : amount;

    if (!Number.isSafeInteger(newTotal) || newTotal < 0) {
      showNotice("The requested coin balance is invalid.", "error");
      return;
    }

    const addedDelta =
      coinMode === "add"
        ? amount
        : Math.max(0, amount - currentBalance);

    const trimmedNetInr = String(coinNetAmountINR ?? "").trim();
    if (addedDelta > 0 && coinFundingSource !== "promotional" && trimmedNetInr !== "") {
      const parsedNet = Number(trimmedNetInr);
      if (!Number.isFinite(parsedNet) || parsedNet < 0) {
        showNotice("Please enter a valid non-negative Net Backing (₹) amount.", "error");
        return;
      }
    }

    const coinOptions =
      addedDelta > 0
        ? {
            fundingSource: coinFundingSource,
            ...(coinFundingSource !== "promotional" && trimmedNetInr !== ""
              ? { netAmountINR: Number(trimmedNetInr) }
              : {}),
          }
        : {};

    if (coinMode === "set" && newTotal === 0 && currentBalance > 0) {
      setConfirmAction({
        type: "zeroCoins",
        client: adjustingClient,
        newTotal,
        addedDelta,
        coinOptions,
      });
      return;
    }

    await executeSaveCoins(adjustingClient, newTotal, addedDelta, coinOptions);
  };

  const requestToggleBan = (client) => {
    if (!client?.id || togglingBanId === client.id) return;
    triggerHaptic(10);
    setConfirmAction({ type: "ban", client });
  };

  const executeToggleBan = async (client) => {
    if (
      !client?.id ||
      togglingBanId === client.id ||
      typeof toggleBanClient !== "function"
    ) {
      return;
    }

    const willBeBanned = !client.isBanned;
    setTogglingBanId(client.id);

    try {
      triggerHaptic(15);
      const res = await toggleBanClient(client.id);

      if (res?.success === false) {
        throw new Error(
          res?.message ||
            res?.error ||
            "Unable to update the client's ban status."
        );
      }

      if (willBeBanned) {
        playAdminErrorSound();
        triggerAdminHaptic("error");

        showNotice(
          `Banned client ${getClientName(client)} from making calls.`,
          "success"
        );
      } else {
        playAdminSuccessSound();
        triggerAdminHaptic("success");

        showNotice(
          `Unbanned client ${getClientName(client)}. Account restored to Active.`,
          "success"
        );
      }
      await fetchClientsPage();
    } catch (error) {
      console.error("Failed to update client ban status:", error);

      playAdminErrorSound();
      triggerAdminHaptic("error");

      showNotice(
        error?.message || "Unable to update the client's ban status.",
        "error"
      );
    } finally {
      setTogglingBanId(null);
    }
  };

  const requestToggleFreeze = (client) => {
    if (!client?.id || busyActionClientId === client.id) return;
    triggerHaptic(10);
    setConfirmAction({
      type: client.isWalletFrozen ? "unfreeze" : "freeze",
      client,
    });
  };

  const requestDeleteClient = (client) => {
    if (!client?.id || busyActionClientId === client.id) return;
    triggerHaptic(15);
    setConfirmAction({ type: "delete", client });
  };

  const executeToggleFreeze = async (client, shouldFreeze) => {
    if (!client?.id || busyActionClientId === client.id) return;
    setBusyActionClientId(client.id);
    try {
      const res = shouldFreeze
        ? await freezeUserWallet(client.id, "Wallet frozen by Administrator")
        : await unfreezeUserWallet(client.id);
      if (res?.success === false) {
        throw new Error(
          res?.message || `Unable to ${shouldFreeze ? "freeze" : "unfreeze"} client wallet.`
        );
      }
      playAdminSuccessSound();
      triggerAdminHaptic("success");
      showNotice(
        shouldFreeze
          ? `Frozen coin wallet for ${getClientName(client)} (${formatNumber(res?.confiscatedCoins ?? client.coinBalance)} coins locked).`
          : `Unfroze coin wallet for ${getClientName(client)}.`,
        "success"
      );
      await fetchClientsPage();
    } catch (err) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice(err?.message || "Failed to update wallet freeze status.", "error");
    } finally {
      setBusyActionClientId(null);
    }
  };

  const executeDeleteClient = async (client) => {
    if (!client?.id || busyActionClientId === client.id) return;
    setBusyActionClientId(client.id);
    try {
      const res = await deleteClient(client.id);
      if (res?.success === false) {
        throw new Error(res?.message || "Unable to delete client account.");
      }
      playAdminSuccessSound();
      triggerAdminHaptic("success");
      showNotice(`Deleted client account ${getClientName(client)} (${client.displayId}).`, "success");
      await fetchClientsPage();
    } catch (err) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice(err?.message || "Failed to delete client account.", "error");
    } finally {
      setBusyActionClientId(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);

    if (action.type === "ban") {
      await executeToggleBan(action.client);
    } else if (action.type === "freeze") {
      await executeToggleFreeze(action.client, true);
    } else if (action.type === "unfreeze") {
      await executeToggleFreeze(action.client, false);
    } else if (action.type === "delete") {
      await executeDeleteClient(action.client);
    } else if (action.type === "zeroCoins") {
      await executeSaveCoins(
        action.client,
        action.newTotal,
        action.addedDelta,
        action.coinOptions
      );
    }
  };

  const handleOpenHistory = (client) => {
    if (!client?.id) return;

    triggerHaptic(10);
    playAdminStepSound();

    setHistoryClientId(client.id);
  };

  const fetchUserIdentityById = async (targetLookupId) => {
    const cleanTarget = String(targetLookupId || "").trim();
    if (!cleanTarget) {
      setUserIdError("Please enter a valid User ID (e.g. RSU-849201).");
      setUserIdIdentity(null);
      return;
    }

    setUserIdLoading(true);
    setUserIdError("");
    setUserIdIdentity(null);
    setCopiedField("");

    try {
      const res = await adminApi.getClientIdentity(cleanTarget);
      if (res?.success && res?.identity) {
        setUserIdIdentity(res.identity);
        playAdminSuccessSound();
      } else {
        setUserIdError(res?.message || "No user record found for this User ID.");
        playAdminErrorSound();
      }
    } catch (err) {
      setUserIdError(err?.message || "Unable to fetch User ID identity.");
      playAdminErrorSound();
    } finally {
      setUserIdLoading(false);
    }
  };

  const handleOpenUserIdSection = (clientOrCode = null) => {
    triggerHaptic(10);
    playAdminStepSound();
    setUserIdModalOpen(true);
    setUserIdError("");
    setUserIdIdentity(null);
    setCopiedField("");

    const initialCode =
      typeof clientOrCode === "string"
        ? clientOrCode
        : clientOrCode?.userCode || clientOrCode?.displayId || clientOrCode?.id || "";

    setUserIdLookupInput(initialCode);

    if (initialCode && initialCode !== "Pending ID") {
      fetchUserIdentityById(initialCode);
    }
  };

  const handleUserIdLookupSubmit = (event) => {
    event.preventDefault();
    if (userIdLoading) return;
    fetchUserIdentityById(userIdLookupInput);
  };

  const closeUserIdModal = () => {
    if (userIdLoading) return;
    setUserIdModalOpen(false);
    setUserIdIdentity(null);
    setUserIdError("");
    setCopiedField("");
  };

  const handleCopyIdentityValue = async (field, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      setCopiedField(field);
      triggerHaptic(10);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => {
        setCopiedField("");
        copiedTimerRef.current = null;
      }, 2000);
    } catch {}
  };

  const processedClients = useMemo(() => {
    const clientList = Array.isArray(serverClients) ? serverClients : EMPTY_CLIENTS;

    return clientList.map((client) => {
      const rawId =
        typeof client?.id === "string" ? client.id : "";
      const userCode =
        typeof client?.userCode === "string" && client.userCode.trim()
          ? client.userCode.trim().toUpperCase()
          : "";

      const displayId = userCode || rawId || "Pending ID";

      const nickname = getClientName(client);
      const coinBalance = Number(client?.coinBalance) || 0;
      const totalSpentCoins = Number(client?.totalSpentCoins) || 0;

      const suppliedPurchasedCoins =
        client?.totalPurchasedCoins != null
          ? Number(client.totalPurchasedCoins)
          : NaN;
      const totalPurchasedCoins =
        Number.isFinite(suppliedPurchasedCoins) && suppliedPurchasedCoins >= 0
          ? suppliedPurchasedCoins
          : Math.max(coinBalance + totalSpentCoins, 0);

      const rawPhone = String(client?.phone || "").trim();

      let joinedDateFormatted = "Recently";
      if (client?.createdAt) {
        const parsedDate = new Date(client.createdAt);
        if (!Number.isNaN(parsedDate.getTime())) {
          joinedDateFormatted = parsedDate.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });
        }
      }

      return {
        ...client,
        userCode,
        displayId,
        nickname,
        rawPhone,
        phone: rawPhone || "No phone",
        avatar: DEFAULT_APP_AVATAR,
        coinBalance,
        totalPurchasedCoins,
        totalCalls: Number(client?.totalCalls) || 0,
        totalSpentCoins,
        joinedDateFormatted,
      };
    });
  }, [serverClients]);

  const adjustingClient = useMemo(
    () => processedClients.find((c) => c.id === adjustingClientId) || null,
    [processedClients, adjustingClientId]
  );

  const historyClient = useMemo(
    () => processedClients.find((c) => c.id === historyClientId) || null,
    [processedClients, historyClientId]
  );

  const filteredClients = processedClients;

  const totalClientsCount = serverStats?.totalClients ?? pagination.total ?? processedClients.length;
  const activeClientsCount =
    serverStats?.activeClients ?? processedClients.filter((client) => !client.isBanned).length;
  const bannedClientsCount =
    serverStats?.bannedClients ?? processedClients.filter((client) => Boolean(client.isBanned)).length;
  const frozenClientsCount =
    serverStats?.frozenClients ??
    processedClients.filter((client) => Boolean(client.isWalletFrozen) && !client.isBanned).length;

  const totalLifetimePurchasedSum =
    serverStats?.totalLifetimePurchasedCoins ??
    processedClients.reduce((total, client) => total + client.totalPurchasedCoins, 0);

  const dateWiseSessions = useMemo(() => {
    if (!historyClient) return [];

    const sessions = getClientSessions(historyClient);
    const groups = new Map();

    sessions.forEach((session) => {
      const date = session?.date || "Date unavailable";

      if (!groups.has(date)) {
        groups.set(date, []);
      }

      groups.get(date).push(session);
    });

    return Array.from(groups, ([date, groupedSessions]) => ({
      date,
      sessions: groupedSessions,
    }));
  }, [historyClient]);

  const clearFilters = () => {
    setSearchTerm("");
    setDebouncedSearch("");
    setStatusFilter("all");
    setPage(1);
  };

  const closeCoinModal = () => {
    if (isSavingCoins) return;
    setAdjustingClientId(null);
  };

  const closeHistoryModal = () => {
    setHistoryClientId(null);
  };

  const handleRefreshClients = async () => {
    if (isRefreshingClients) return;
    triggerHaptic(10);
    setIsRefreshingClients(true);
    try {
      await fetchClientsPage();
    } finally {
      setIsRefreshingClients(false);
    }
  };

  const hasActiveFilter = Boolean(searchTerm.trim() || statusFilter !== "all");

  return (
    <div className="min-h-screen w-full bg-[#05060d] text-white flex flex-col justify-start selection:bg-teal-500 selection:text-white relative overflow-x-hidden font-sans px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-7xl w-full mx-auto relative z-10 space-y-5">
        {/* Clean Page Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/admin/dashboard"
              aria-label="Back to Dashboard"
              title="Back to Dashboard"
              className="w-9 h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] flex items-center justify-center text-gray-300 hover:text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">
                  Clients Directory
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.08] text-[11px] font-mono text-gray-300">
                  {formatNumber(totalClientsCount)}
                </span>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                {formatNumber(activeClientsCount)} active · {formatNumber(frozenClientsCount)} frozen · {formatNumber(bannedClientsCount)} banned · {formatNumber(totalLifetimePurchasedSum)} coins purchased
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={handleRefreshClients}
              disabled={isRefreshingClients || isLoadingClients}
              className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-gray-300 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh clients list"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingClients ? "animate-spin text-teal-300" : ""}`}
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenUserIdSection()}
              className="px-3.5 py-2 rounded-xl border border-violet-500/35 bg-violet-500/10 hover:bg-violet-500/20 text-violet-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-violet-300" />
              <span>User ID Lookup</span>
            </button>

            <Link
              to="/admin/reports"
              className="px-3.5 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Flag className="w-3.5 h-3.5 text-rose-300" />
              <span>Abuse Reports</span>
            </Link>
          </div>
        </header>

        {/* Feedback Notice */}
        {notice?.message && (
          <div
            role={notice.type === "error" ? "alert" : "status"}
            aria-live={notice.type === "error" ? "assertive" : "polite"}
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3 border ${
              notice.type === "error"
                ? "bg-rose-950/70 border-rose-500/35 text-rose-200"
                : "bg-emerald-950/60 border-emerald-500/35 text-emerald-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === "error" ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{notice.message}</span>
            </div>

            <button
              type="button"
              onClick={closeNotice}
              aria-label="Dismiss notification"
              className="text-white/70 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Unified Table Directory Card */}
        <section className="rounded-2xl bg-[#0a0b16] border border-white/[0.08] overflow-hidden shadow-2xl shadow-black/40">
          {/* Toolbar: Search + Status Filter Tabs */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] bg-white/[0.015] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search by nickname or User ID (RSU-...)..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                aria-label="Search clients"
                className="w-full bg-[#060710] border border-white/[0.09] focus:border-teal-500/70 rounded-xl pl-9 pr-14 py-2 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none transition-colors"
              />
              {searchTerm ? (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono text-gray-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                  Ctrl K
                </kbd>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
              {[
                {
                  value: "all",
                  label: "All",
                  count: totalClientsCount,
                  active: "bg-white/10 border-white/20 text-white",
                  dot: "bg-teal-400",
                },
                {
                  value: "active",
                  label: "Active",
                  count: activeClientsCount,
                  active: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
                  dot: "bg-emerald-400",
                },
                {
                  value: "frozen",
                  label: "Frozen",
                  count: frozenClientsCount,
                  active: "bg-cyan-500/15 border-cyan-500/35 text-cyan-300",
                  dot: "bg-cyan-400",
                },
                {
                  value: "banned",
                  label: "Banned",
                  count: bannedClientsCount,
                  active: "bg-rose-500/15 border-rose-500/35 text-rose-300",
                  dot: "bg-rose-400",
                },
              ].map((filter) => {
                const isActive = statusFilter === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setStatusFilter(filter.value);
                      setPage(1);
                    }}
                    aria-pressed={isActive}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors shrink-0 cursor-pointer ${
                      isActive
                        ? filter.active
                        : "bg-transparent border-transparent text-gray-400 hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${filter.dot}`} />
                    <span>{filter.label}</span>
                    <span className="text-[11px] font-mono opacity-75">
                      {formatNumber(filter.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Table Content / Loading / Empty State */}
          {isLoadingClients && processedClients.length === 0 ? (
            <div className="py-16 px-6 text-center text-gray-400 space-y-3">
              <div className="w-7 h-7 mx-auto border-2 border-teal-500/25 border-t-teal-400 rounded-full animate-spin" />
              <div className="text-xs sm:text-sm font-medium text-gray-300">
                Loading client accounts...
              </div>
            </div>
          ) : filteredClients.length === 0 ? (
            <div className="py-16 px-6 text-center text-gray-400 space-y-3">
              <div className="w-11 h-11 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-gray-500">
                <Users className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-white">
                  No clients found
                </div>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  {searchTerm.trim()
                    ? `No clients matched "${searchTerm.trim()}" with the current filter.`
                    : statusFilter !== "all"
                    ? "No clients are currently in this status."
                    : "No client accounts have been registered yet."}
                </p>
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-teal-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[900px]">
                <thead>
                  <tr className="bg-[#0d0e1c] border-b border-white/[0.07] text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    <th className="py-3 px-4 sm:px-5">Client</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4 text-right">Coins</th>
                    <th className="py-3 px-4 text-right">Purchased</th>
                    <th className="py-3 px-4 text-right">Activity</th>
                    <th className="py-3 px-4">Joined</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filteredClients.map((client) => {
                    const isBanned = Boolean(client.isBanned);
                    const isFrozen = Boolean(client.isWalletFrozen);

                    return (
                      <tr
                        key={client.id || client.displayId}
                        className={`transition-colors hover:bg-white/[0.025] ${
                          isBanned ? "bg-rose-950/[0.08]" : ""
                        }`}
                      >
                        {/* Client Identity */}
                        <td className="py-3.5 px-4 sm:px-5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              <ClientAvatar
                                name={client.nickname}
                                sizeClass="w-9 h-9"
                                borderClass={`border border-white/10 ${
                                  isBanned ? "opacity-60 grayscale-[35%]" : ""
                                }`}
                                textClass="text-xs"
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#0a0b16] ${
                                  isBanned
                                    ? "bg-rose-500"
                                    : isFrozen
                                    ? "bg-cyan-400"
                                    : "bg-emerald-400"
                                }`}
                              />
                            </div>

                            <div className="min-w-0">
                              <div
                                className={`font-semibold text-sm truncate ${
                                  isBanned ? "text-gray-300" : "text-white"
                                }`}
                              >
                                {client.nickname}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenUserIdSection(client)}
                                title="Inspect User ID & audit-logged email"
                                className="text-[11px] text-teal-400 hover:text-teal-300 font-mono inline-flex items-center gap-1 mt-0.5 cursor-pointer transition-colors"
                              >
                                <KeyRound className="w-3 h-3 shrink-0 opacity-80" />
                                <span>{client.displayId}</span>
                              </button>
                            </div>
                          </div>
                        </td>

                        {/* Contact / Identity Lookup */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="text-xs font-mono text-gray-300">
                            {client.rawPhone ? client.phone : "—"}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenUserIdSection(client)}
                            className="text-[11px] text-violet-300 hover:text-violet-200 font-medium inline-flex items-center gap-1 mt-0.5 transition-colors cursor-pointer"
                          >
                            <Mail className="w-3 h-3 shrink-0 opacity-80" />
                            <span>Inspect email</span>
                          </button>
                        </td>

                        {/* Coin Balance */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums font-semibold text-[13px] text-teal-400">
                          {formatNumber(client.coinBalance)}
                        </td>

                        {/* Total Purchased Coins */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums font-medium text-[13px] text-gray-200">
                          {formatNumber(client.totalPurchasedCoins)}
                        </td>

                        {/* Calls & Spent */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                          <div className="text-gray-200 font-medium">
                            {formatNumber(client.totalCalls)}{" "}
                            <span className="text-gray-500 font-sans text-[11px]">
                              {client.totalCalls === 1 ? "call" : "calls"}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500 mt-0.5">
                            {formatNumber(client.totalSpentCoins)} spent
                          </div>
                        </td>

                        {/* Joined Date */}
                        <td className="py-3.5 px-4 font-mono text-[11px] text-gray-400 whitespace-nowrap">
                          {client.joinedDateFormatted}
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                              isBanned
                                ? "bg-rose-500/10 text-rose-300 border-rose-500/30"
                                : isFrozen
                                ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/25"
                                : "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isBanned
                                  ? "bg-rose-400"
                                  : isFrozen
                                  ? "bg-cyan-400"
                                  : "bg-emerald-400"
                              }`}
                            />
                            {isBanned
                              ? "Banned"
                              : isFrozen
                              ? "Frozen"
                              : "Active"}
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenCoinModal(client)}
                              className="p-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 transition-colors cursor-pointer"
                              title="Adjust Coins"
                              aria-label={`Adjust coins for ${client.nickname}`}
                            >
                              <Coins className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenHistory(client)}
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-gray-300 hover:text-white border border-white/[0.08] transition-colors cursor-pointer"
                              title="Activity History"
                              aria-label={`View history for ${client.nickname}`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </button>

                            <span
                              className="w-px h-4 bg-white/10 mx-1"
                              aria-hidden="true"
                            />

                            <button
                              type="button"
                              disabled={Boolean(client.id) && busyActionClientId === client.id}
                              onClick={() => requestToggleFreeze(client)}
                              className={`p-1.5 rounded-lg border transition-colors disabled:opacity-40 cursor-pointer ${
                                isFrozen
                                  ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                  : "bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border-cyan-500/25"
                              }`}
                              title={isFrozen ? "Unfreeze Wallet" : "Freeze Wallet"}
                              aria-label={`${isFrozen ? "Unfreeze" : "Freeze"} wallet for ${client.nickname}`}
                            >
                              {isFrozen ? (
                                <Unlock className="w-3.5 h-3.5" />
                              ) : (
                                <Snowflake className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(client.id) && togglingBanId === client.id}
                              onClick={() => requestToggleBan(client)}
                              className={`p-1.5 rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                                isBanned
                                  ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                  : "bg-orange-500/10 hover:bg-orange-500/20 text-orange-300 border-orange-500/25"
                              }`}
                              title={isBanned ? "Unban Client" : "Ban Client"}
                              aria-label={`${isBanned ? "Unban" : "Ban"} ${client.nickname}`}
                            >
                              {isBanned ? (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Ban className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(client.id) && busyActionClientId === client.id}
                              onClick={() => requestDeleteClient(client)}
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 hover:border-rose-500/30 text-gray-400 hover:text-rose-300 border border-white/[0.08] transition-colors disabled:opacity-40 cursor-pointer"
                              title="Delete Client"
                              aria-label={`Delete ${client.nickname}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Unified Footer Summary & Pagination Bar */}
          {!isLoadingClients && filteredClients.length > 0 && (
            <div className="px-4 sm:px-5 py-3 border-t border-white/[0.07] bg-white/[0.015] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-gray-400">
              <div className="flex items-center gap-3 flex-wrap">
                <span>
                  Showing{" "}
                  <span className="font-mono font-semibold text-white">
                    {filteredClients.length}
                  </span>{" "}
                  of{" "}
                  <span className="font-mono font-semibold text-gray-200">
                    {formatNumber(pagination.total || totalClientsCount)}
                  </span>{" "}
                  clients
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-teal-300 hover:text-teal-200 font-medium underline underline-offset-2 cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>

              {pagination.totalPages > 1 ? (
                <div className="flex items-center gap-2 font-mono">
                  <span className="text-gray-400 mr-1">
                    Page {pagination.page} / {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page <= 1 || isLoadingClients}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-gray-200 inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={!pagination.hasMore || isLoadingClients}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-gray-200 inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="font-mono tabular-nums text-gray-400">
                  Total Purchased:{" "}
                  <span className="text-teal-400 font-semibold">
                    {formatNumber(totalLifetimePurchasedSum)} coins
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {adjustingClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeCoinModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="adjust-coins-title"
            className="w-full max-w-md rounded-3xl bg-[#0c0c1e] border border-teal-500/30 p-6 shadow-2xl relative text-left"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-amber-400" />
                <h3
                  id="adjust-coins-title"
                  className="text-base font-bold text-white"
                >
                  Adjust Client Coin Balance
                </h3>
              </div>

              <button
                type="button"
                disabled={isSavingCoins}
                onClick={closeCoinModal}
                aria-label="Close coin adjustment"
                className="p-1 rounded-lg text-gray-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3 mb-4">
              <ClientAvatar
                name={getClientName(adjustingClient)}
                sizeClass="w-11 h-11"
                borderClass="border border-white/10"
                textClass="text-base"
              />

              <div className="min-w-0 flex-1">
                <div className="font-bold text-white text-sm">
                  {getClientName(adjustingClient)}
                </div>
                <div className="text-xs text-gray-400 font-mono">
                  Current Balance:{" "}
                  <span className="text-amber-300 font-bold">
                    {formatNumber(adjustingClient.coinBalance)} coins
                  </span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveCoins} className="space-y-4">
              <div className="grid grid-cols-2 p-1 rounded-xl bg-black/40 border border-white/10">
                <button
                  type="button"
                  disabled={isSavingCoins}
                  onClick={() => setCoinMode("add")}
                  aria-pressed={coinMode === "add"}
                  className={`py-2 text-xs font-bold rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                    coinMode === "add"
                      ? "bg-teal-600 text-white"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  + Add Coins
                </button>

                <button
                  type="button"
                  disabled={isSavingCoins}
                  onClick={() => setCoinMode("set")}
                  aria-pressed={coinMode === "set"}
                  className={`py-2 text-xs font-bold rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                    coinMode === "set"
                      ? "bg-teal-600 text-white"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  Set Absolute Balance
                </button>
              </div>

              <div>
                <label
                  htmlFor="client-coin-amount"
                  className="block text-xs font-semibold text-gray-300 mb-1.5"
                >
                  {coinMode === "add"
                    ? "Amount of Coins to Credit"
                    : "New Total Coin Balance"}
                </label>

                <input
                  id="client-coin-amount"
                  type="number"
                  min={coinMode === "add" ? "1" : "0"}
                  step="1"
                  inputMode="numeric"
                  required
                  disabled={isSavingCoins}
                  value={coinInput}
                  onChange={(event) => setCoinInput(event.target.value)}
                  placeholder="e.g. 500"
                  className="w-full px-4 py-3 rounded-xl bg-[#030308] border border-white/10 text-white font-mono text-sm focus:outline-none focus:border-teal-500 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>

              <div className="flex items-center gap-2">
                {[100, 500, 1000, 5000].map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={isSavingCoins}
                    onClick={() => setCoinInput(String(value))}
                    className="flex-1 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono font-semibold text-gray-300 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {coinMode === "add" ? "+" : ""}
                    {formatNumber(value)}
                  </button>
                ))}
              </div>

              {(coinMode === "add" ||
                Number(coinInput) > (Number(adjustingClient?.coinBalance) || 0)) && (
                <div className="space-y-2.5 p-3 rounded-2xl bg-[#070712] border border-white/10">
                  <span className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                    Cash Backing / Funding Source
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "paid", label: "Paid Deposit" },
                      { id: "reward", label: "Reward Pool" },
                      { id: "promotional", label: "Free Promo" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isSavingCoins}
                        onClick={() => setCoinFundingSource(opt.id)}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          coinFundingSource === opt.id
                            ? opt.id === "paid"
                              ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-300"
                              : opt.id === "reward"
                              ? "bg-amber-500/20 border-amber-400/60 text-amber-300"
                              : "bg-rose-500/20 border-rose-400/60 text-rose-300"
                            : "bg-white/5 border-white/10 text-gray-400 hover:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {coinFundingSource !== "promotional" ? (
                    <div>
                      <label
                        htmlFor="client-coin-net-inr"
                        className="block text-[11px] text-gray-400 mb-1"
                      >
                        Optional Net Backing (₹) — leave blank to auto-calculate at standard coin rate
                      </label>
                      <input
                        id="client-coin-net-inr"
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isSavingCoins}
                        value={coinNetAmountINR}
                        onChange={(e) => setCoinNetAmountINR(e.target.value)}
                        placeholder={
                          coinFundingSource === "reward"
                            ? "Auto-deducted from 5% Reward Fund"
                            : "Auto-calculated (e.g., offline bank deposit ₹)"
                        }
                        className="w-full px-3 py-2 rounded-xl bg-[#030308] border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-teal-500"
                      />
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-300/90 leading-relaxed">
                      Free Promo coins carry ₹0 cash backing — calls funded by promo coins will credit ₹0 to Hosts and Admin.
                    </p>
                  )}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingCoins}
                  onClick={closeCoinModal}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSavingCoins}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 text-white font-bold text-xs shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSavingCoins ? "Saving..." : "Save Balance"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {historyClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeHistoryModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-history-title"
            className="w-full max-w-3xl max-h-[90vh] bg-[#0c0c1e] border border-teal-500/30 rounded-3xl p-6 sm:p-7 flex flex-col justify-between overflow-hidden shadow-2xl relative"
          >
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <ClientAvatar
                  name={getClientName(historyClient)}
                  sizeClass="w-12 h-12"
                  borderClass="border-2 border-teal-500/40"
                  textClass="text-base"
                />

                <div className="min-w-0">
                  <h2
                    id="client-history-title"
                    className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2"
                  >
                    <span>
                      {getClientName(historyClient)}'s Session &amp; Call
                      History
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        const target = historyClient;
                        closeHistoryModal();
                        handleOpenUserIdSection(target);
                      }}
                      title="Open User ID section (audit-logged email lookup)"
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/20 hover:bg-teal-500/30 text-teal-300 border border-teal-500/30 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>{historyClient.displayId}</span>
                    </button>
                  </h2>

                  <p className="text-xs text-gray-400 mt-0.5 font-mono truncate">
                    Phone: {historyClient.phone || "No phone"} • Email protected in User ID section
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeHistoryModal}
                aria-label="Close history"
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Coin Balance
                </span>
                <span className="text-base font-bold font-mono text-teal-400 mt-0.5 block">
                  {formatNumber(historyClient.coinBalance)}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Total Purchased
                </span>
                <span className="text-base font-bold font-mono text-cyan-400 mt-0.5 block">
                  {formatNumber(historyClient.totalPurchasedCoins)}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Calls Made
                </span>
                <span className="text-base font-bold font-mono text-white mt-0.5 block">
                  {formatNumber(historyClient.totalCalls)}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Total Spent
                </span>
                <span className="text-base font-bold font-mono text-amber-300 mt-0.5 block">
                  {formatNumber(historyClient.totalSpentCoins)} coins
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1 my-2">
              {dateWiseSessions.length === 0 ? (
                <div className="py-12 text-center text-gray-400 text-xs">
                  No sessions recorded for this client.
                </div>
              ) : (
                dateWiseSessions.map(({ date, sessions }) => (
                  <div key={date} className="space-y-3">
                    <div className="text-xs font-bold text-teal-300 uppercase tracking-wider flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-teal-400" />
                      <span>{date}</span>
                    </div>

                    <div className="space-y-2">
                      {sessions.map((session, sessionIndex) => (
                        <div
                          key={session.id || `${date}-${sessionIndex}`}
                          className="p-4 rounded-2xl bg-[#090918] border border-white/10 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-emerald-400" />

                              <span className="font-bold text-white">
                                {session.onlineTime || "—"} –{" "}
                                {session.offlineTime || "—"}
                              </span>

                              <span className="text-gray-400 font-mono">
                                ({session.duration || "—"})
                              </span>
                            </div>

                            <span className="font-mono font-bold text-amber-400">
                              Spent: {formatNumber(session.coinsSpent)} Coins
                            </span>
                          </div>

                          {Array.isArray(session.events) &&
                            session.events.length > 0 && (
                              <div className="divide-y divide-white/5 border-t border-white/5 pt-2">
                                {session.events.map((event, eventIndex) => {
                                  const isRecharge =
                                    event?.type === "recharge";

                                  return (
                                    <div
                                      key={
                                        event.id ||
                                        `${session.id || sessionIndex}-event-${eventIndex}`
                                      }
                                      className="py-1.5 flex items-center justify-between gap-3 text-[11px] text-gray-300"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        {isRecharge ? (
                                          <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                        ) : event?.callType === "video" ? (
                                          <Video className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                                        ) : (
                                          <PhoneCall className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                                        )}

                                        {isRecharge ? (
                                          <>
                                            <span className="font-semibold text-emerald-400">
                                              Recharge
                                            </span>
                                            <span className="text-gray-400">
                                              via {event.method || "—"}
                                            </span>
                                            {event.txId && (
                                              <span className="text-gray-500 font-mono text-[10px] truncate">
                                                ({event.txId})
                                              </span>
                                            )}
                                          </>
                                        ) : (
                                          <>
                                            <span className="font-semibold text-white truncate">
                                              Call with {event.hostName || "Host"}
                                            </span>
                                            <span className="text-gray-500 font-mono text-[10px] shrink-0">
                                              ({event.duration || "—"})
                                            </span>
                                          </>
                                        )}
                                      </div>

                                      <div className="font-mono font-bold shrink-0">
                                        {isRecharge ? (
                                          <span className="text-emerald-400">
                                            +{formatNumber(event.coinsAdded)} Coins
                                          </span>
                                        ) : (
                                          <span className="text-amber-400">
                                            -{formatNumber(event.coinsSpent)} Coins
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-white/10 text-right">
              <button
                type="button"
                onClick={closeHistoryModal}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs"
              >
                Close History
              </button>
            </div>
          </div>
        </div>
      )}

      {userIdModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeUserIdModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-id-section-title"
            className="w-full max-w-lg rounded-3xl bg-[#0c0c1e] border border-violet-500/40 p-6 shadow-2xl relative text-left space-y-4"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-violet-600/20 border border-violet-500/40 flex items-center justify-center text-violet-300 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3
                    id="user-id-section-title"
                    className="text-base font-bold text-white flex items-center gap-2"
                  >
                    <span>User ID Identity Section</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
                      AUDIT-LOGGED
                    </span>
                  </h3>
                  <p className="text-[11px] text-gray-400">
                    Dedicated User ID lookup — the only standard Admin view displaying a user&apos;s email (Law Enforcement Dossiers are separately audit-logged).
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={userIdLoading}
                onClick={closeUserIdModal}
                aria-label="Close User ID lookup"
                className="p-1.5 rounded-lg text-gray-400 hover:text-white disabled:opacity-50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUserIdLookupSubmit} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={userIdLookupInput}
                  onChange={(event) => setUserIdLookupInput(event.target.value)}
                  placeholder="Enter User ID (e.g. RSU-849201)"
                  aria-label="Enter User ID to look up email"
                  disabled={userIdLoading}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#04040c] border border-white/10 text-xs sm:text-sm font-mono text-white placeholder-gray-500 focus:outline-none focus:border-violet-500"
                />
              </div>

              <button
                type="submit"
                disabled={userIdLoading || !userIdLookupInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white text-xs font-bold shadow-md disabled:opacity-50 cursor-pointer shrink-0"
              >
                {userIdLoading ? "Looking up..." : "Lookup"}
              </button>
            </form>

            {userIdError && (
              <div className="p-3 rounded-2xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{userIdError}</span>
              </div>
            )}

            {userIdIdentity && (
              <div className="p-4 rounded-2xl bg-[#070714] border border-violet-500/30 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/5">
                  <div>
                    <div className="text-[10px] text-gray-400 uppercase tracking-wider">
                      User ID Number
                    </div>
                    <div className="text-base font-mono font-black text-teal-300 mt-0.5">
                      {userIdIdentity.userCode || "N/A"}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleCopyIdentityValue("userCode", userIdIdentity.userCode)
                    }
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-gray-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === "userCode" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedField === "userCode" ? "Copied" : "Copy ID"}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5">
                    <div className="text-[10px] text-gray-400 uppercase tracking-wider">
                      Nickname
                    </div>
                    <div className="font-bold text-white mt-0.5 truncate">
                      {userIdIdentity.nickname || "User"}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5">
                    <div className="text-[10px] text-gray-400 uppercase tracking-wider">
                      Sign-In Provider &amp; Status
                    </div>
                    <div className="font-mono text-gray-200 mt-0.5 capitalize">
                      {userIdIdentity.authProvider || "email"} •{" "}
                      <span
                        className={
                          userIdIdentity.isBanned ? "text-rose-400 font-bold" : "text-emerald-400"
                        }
                      >
                        {userIdIdentity.isBanned ? "Banned" : "Active"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-violet-950/30 border border-violet-500/35 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] text-violet-300 uppercase tracking-wider font-bold">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>Registered Email ID</span>
                    </div>
                    <div className="font-mono text-sm text-white font-semibold mt-0.5 break-all">
                      {userIdIdentity.email || "Unavailable"}
                    </div>
                  </div>

                  {userIdIdentity.email && (
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyIdentityValue("email", userIdIdentity.email)
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 border border-violet-400/30 text-[11px] text-violet-100 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedField === "email" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedField === "email" ? "Copied" : "Copy"}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px] text-emerald-300/90 bg-emerald-950/25 border border-emerald-500/25 rounded-xl px-3 py-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Privacy Audit: This User ID email inspection has been recorded in the Compliance AuditLog.
                  </span>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-white/10 text-right">
              <button
                type="button"
                disabled={userIdLoading}
                onClick={closeUserIdModal}
                className="px-5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmAction && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setConfirmAction(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-confirm-title"
            className="w-full max-w-md rounded-3xl bg-[#0c0c1e] border border-rose-500/40 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2.5 text-rose-300">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
              <h3 id="client-confirm-title" className="text-base font-bold text-white">
                {confirmAction.type === "zeroCoins"
                  ? "Confirm Zeroing Coin Balance"
                  : confirmAction.type === "freeze"
                  ? "Confirm Freeze Client Wallet"
                  : confirmAction.type === "unfreeze"
                  ? "Confirm Unfreeze Client Wallet"
                  : confirmAction.type === "delete"
                  ? "Confirm Delete Client Account"
                  : confirmAction.client?.isBanned
                  ? "Confirm Unban User"
                  : "Confirm Ban User"}
              </h3>
            </div>

            <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
              {confirmAction.type === "zeroCoins" ? (
                <>
                  Set <span className="font-bold text-white">{getClientName(confirmAction.client)}</span>&apos;s
                  coin balance from{" "}
                  <span className="font-mono font-bold text-amber-300">
                    {formatNumber(confirmAction.client?.coinBalance)} coins
                  </span>{" "}
                  to <span className="font-mono font-bold text-rose-300">0 coins</span>?
                </>
              ) : confirmAction.type === "freeze" ? (
                <>
                  Freeze the coin wallet for{" "}
                  <span className="font-bold text-white">{getClientName(confirmAction.client)}</span>{" "}
                  ({formatNumber(confirmAction.client?.coinBalance)} coins)? They will be unable to spend coins or start calls until unfrozen.
                </>
              ) : confirmAction.type === "unfreeze" ? (
                <>
                  Unfreeze and restore wallet spending access for{" "}
                  <span className="font-bold text-white">{getClientName(confirmAction.client)}</span>?
                </>
              ) : confirmAction.type === "delete" ? (
                <>
                  Soft-delete and permanently deactivate{" "}
                  <span className="font-bold text-white">{getClientName(confirmAction.client)}</span>{" "}
                  (<span className="font-mono">{confirmAction.client?.displayId}</span>)? Their active sessions will be terminated and they will be removed from the registry.
                </>
              ) : confirmAction.client?.isBanned ? (
                <>
                  Restore calling and account access for{" "}
                  <span className="font-bold text-white">{getClientName(confirmAction.client)}</span>?
                </>
              ) : (
                <>
                  Ban <span className="font-bold text-white">{getClientName(confirmAction.client)}</span> from
                  making calls and accessing the platform?
                </>
              )}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  (confirmAction.type === "ban" && confirmAction.client?.isBanned) ||
                  confirmAction.type === "unfreeze"
                    ? "bg-emerald-600 hover:bg-emerald-500"
                    : confirmAction.type === "freeze"
                    ? "bg-cyan-600 hover:bg-cyan-500"
                    : "bg-rose-600 hover:bg-rose-500"
                }`}
              >
                {confirmAction.type === "zeroCoins"
                  ? "Set Balance to 0"
                  : confirmAction.type === "freeze"
                  ? "Freeze Wallet"
                  : confirmAction.type === "unfreeze"
                  ? "Unfreeze Wallet"
                  : confirmAction.type === "delete"
                  ? "Yes, Delete Client"
                  : confirmAction.client?.isBanned
                  ? "Unban User"
                  : "Confirm Ban"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
