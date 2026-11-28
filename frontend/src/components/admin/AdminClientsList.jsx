
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Users,
  User,
  Search,
  Coins,
  Ban,
  CheckCircle2,
  X,
  Grid,
  List,
  Mail,
  Phone,
  Video,
  PhoneCall,
  Clock,
  Calendar,
  Flag,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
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

function ClientAvatar({ src, name, sizeClass, borderClass, textClass }) {
  const normalizedSrc = typeof src === "string" ? src.trim() : "";
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [normalizedSrc]);

  if (!normalizedSrc || hasError) {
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
      src={normalizedSrc}
      alt={name}
      onError={() => setHasError(true)}
      className={`${sizeClass} rounded-full object-cover ${borderClass} shrink-0`}
    />
  );
}

export default function AdminClientsList() {
  const { clients, updateClientCoins, toggleBanClient, syncAdminData } =
    useRoseSparkeStore();

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [viewMode, setViewMode] = useState("grid");
  const [notice, setNotice] = useState("");

  const [adjustingClient, setAdjustingClient] = useState(null);
  const [coinInput, setCoinInput] = useState("500");
  const [coinMode, setCoinMode] = useState("add");
  const [isSavingCoins, setIsSavingCoins] = useState(false);
  const [togglingBanId, setTogglingBanId] = useState(null);

  const [historyClient, setHistoryClient] = useState(null);

  const noticeTimerRef = useRef(null);

  useEffect(() => {
    if (typeof syncAdminData === "function") {
      syncAdminData();
    }
  }, [syncAdminData]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showNotice = (message) => {
    setNotice(message);

    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }

    noticeTimerRef.current = setTimeout(() => {
      setNotice("");
      noticeTimerRef.current = null;
    }, 3500);
  };

  const closeNotice = () => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }

    setNotice("");
  };

  const handleOpenCoinModal = (client) => {
    if (!client?.id || isSavingCoins) return;

    triggerHaptic(10);
    playAdminStepSound();

    setAdjustingClient(client);
    setCoinInput("500");
    setCoinMode("add");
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
          : "Please enter a valid whole number of coins (0 or greater)."
      );
      return;
    }

    const newTotal =
      coinMode === "add"
        ? currentBalance + amount
        : amount;

    if (!Number.isSafeInteger(newTotal) || newTotal < 0) {
      showNotice("The requested coin balance is invalid.");
      return;
    }

    const addedDelta =
      coinMode === "add"
        ? amount
        : Math.max(0, amount - currentBalance);

    setIsSavingCoins(true);
    try {
      const res = await updateClientCoins(
        adjustingClient.id,
        newTotal,
        addedDelta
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
        `Updated ${getClientName(adjustingClient)}'s balance: now ${formatNumber(newTotal)} coins`
      );

      setAdjustingClient(null);
    } catch (error) {
      console.error("Failed to update client coins:", error);

      playAdminErrorSound();
      triggerAdminHaptic("error");

      showNotice(
        error?.message || "Unable to update the client's coin balance."
      );
    } finally {
      setIsSavingCoins(false);
    }
  };

  const handleToggleBan = async (client) => {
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
          `Banned client ${getClientName(client)} from making calls.`
        );
      } else {
        playAdminSuccessSound();
        triggerAdminHaptic("success");

        showNotice(
          `Unbanned client ${getClientName(client)}. Account restored to Active.`
        );
      }
    } catch (error) {
      console.error("Failed to update client ban status:", error);

      playAdminErrorSound();
      triggerAdminHaptic("error");

      showNotice(error?.message || "Unable to update the client's ban status.");
    } finally {
      setTogglingBanId(null);
    }
  };

  const handleOpenHistory = (client) => {
    if (!client) return;

    triggerHaptic(10);
    playAdminStepSound();

    setHistoryClient(client);
  };

  const processedClients = useMemo(() => {
    const clientList = Array.isArray(clients) ? clients : EMPTY_CLIENTS;

    return clientList.map((client, index) => {
      const rawId =
        typeof client?.id === "string" ? client.id : "";

      const displayId = rawId
        ? rawId.startsWith("user_")
          ? `RSU-${10000 + index + 1}`
          : rawId
        : `RSU-${10000 + index + 1}`;

      const nickname = getClientName(client);
      const coinBalance = Number(client?.coinBalance) || 0;
      const totalSpentCoins = Number(client?.totalSpentCoins) || 0;

      const suppliedPurchasedCoins =
        client?.totalPurchasedCoins != null
          ? Number(client.totalPurchasedCoins)
          : NaN;
      const validSupplied =
        Number.isFinite(suppliedPurchasedCoins) && suppliedPurchasedCoins > 0
          ? suppliedPurchasedCoins
          : 0;
      const totalPurchasedCoins = Math.max(
        validSupplied,
        coinBalance + totalSpentCoins,
        0
      );

      return {
        ...client,
        displayId,
        nickname,
        email: client?.email || "No email",
        phone: client?.phone || "No phone",
        avatar: client?.avatar || "",
        coinBalance,
        totalPurchasedCoins,
        totalCalls: Number(client?.totalCalls) || 0,
        totalSpentCoins,
        joinedDateFormatted: client?.createdAt
          ? new Date(client.createdAt).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })
          : "Recently",
        borderTheme:
          index % 2 === 0
            ? "border-teal-500/35 shadow-[0_0_25px_rgba(20,184,166,0.15)]"
            : "border-purple-500/35 shadow-[0_0_25px_rgba(168,85,247,0.15)]",
      };
    });
  }, [clients]);

  const filteredClients = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();

    return processedClients.filter((client) => {
      const matchesSearch =
        !term ||
        client.nickname.toLowerCase().includes(term) ||
        client.email.toLowerCase().includes(term) ||
        client.phone.toLowerCase().includes(term) ||
        client.displayId.toLowerCase().includes(term) ||
        String(client.id || "").toLowerCase().includes(term);

      if (!matchesSearch) return false;

      if (statusFilter === "active") {
        return !client.isBanned;
      }

      if (statusFilter === "banned") {
        return Boolean(client.isBanned);
      }

      return true;
    });
  }, [processedClients, searchTerm, statusFilter]);

  const totalClientsCount = processedClients.length;

  const activeClientsCount = processedClients.filter(
    (client) => !client.isBanned
  ).length;

  const bannedClientsCount = processedClients.filter(
    (client) => Boolean(client.isBanned)
  ).length;

  const totalLifetimePurchasedSum = useMemo(() => {
    return processedClients.reduce(
      (total, client) => total + client.totalPurchasedCoins,
      0
    );
  }, [processedClients]);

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
    setStatusFilter("all");
  };

  const closeCoinModal = () => {
    if (isSavingCoins) return;
    setAdjustingClient(null);
  };

  const closeHistoryModal = () => {
    setHistoryClient(null);
  };

  return (
    <div className="min-h-screen w-full bg-[#030308] text-white flex flex-col justify-start selection:bg-teal-500 selection:text-white relative overflow-x-hidden font-sans p-4 sm:p-8">
      <div className="fixed top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-teal-600/10 blur-[150px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-blue-600/10 blur-[150px] pointer-events-none" />

      <div className="max-w-7xl w-full mx-auto relative z-10 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/admin/dashboard"
            className="flex items-center gap-2 text-sm font-semibold text-gray-300 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-pink-400" />
            <span>Back to Dashboard</span>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              to="/admin/reports"
              className="px-4 py-1.5 rounded-full border border-pink-500/40 bg-pink-950/20 hover:bg-pink-950/40 text-pink-300 text-xs font-bold flex items-center gap-2 transition-all shadow-sm"
            >
              <Flag className="w-3.5 h-3.5 text-pink-400" />
              <span>Abuse Reports</span>
            </Link>

            <div className="px-4 py-1.5 rounded-full border border-teal-500/40 bg-teal-950/20 text-teal-300 text-xs font-bold flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-teal-400" />
              <span>Clients &amp; Callers Registry</span>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="p-3.5 rounded-2xl bg-cyan-950/80 border border-cyan-500/40 text-xs sm:text-sm text-cyan-200 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-200 shadow-lg shadow-cyan-950/50"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{notice}</span>
            </div>

            <button
              type="button"
              onClick={closeNotice}
              aria-label="Dismiss notification"
              className="text-cyan-400 hover:text-white text-xs font-bold"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 py-1">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#090918] border border-[#202035] text-xs">
            <User className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span className="text-gray-400 font-medium">Total Clients:</span>
            <span className="font-mono font-bold text-white text-sm">
              {totalClientsCount}
            </span>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#061510] border border-emerald-500/30 text-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
            <span className="text-emerald-300 font-medium">Active:</span>
            <span className="font-mono font-bold text-emerald-300 text-sm">
              {activeClientsCount}
            </span>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#180a12] border border-pink-500/30 text-xs">
            <Ban className="w-3.5 h-3.5 text-pink-400" />
            <span className="text-pink-300 font-medium">Banned:</span>
            <span className="font-mono font-bold text-rose-400 text-sm">
              {bannedClientsCount}
            </span>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#06121c] border border-cyan-500/30 text-xs">
            <Coins className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-cyan-300 font-medium">Total Purchased:</span>
            <span className="font-mono font-bold text-cyan-300 text-sm">
              {formatNumber(totalLifetimePurchasedSum)}
            </span>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />

            <input
              type="search"
              placeholder="Search clients by name, ID, email..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              aria-label="Search clients"
              className="w-full bg-[#0b0b17] border border-[#23233b] rounded-xl pl-9 pr-4 py-2.5 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-teal-500 transition-colors"
            />
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-3 flex-wrap">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              {[
                {
                  value: "all",
                  label: "All Clients",
                  count: totalClientsCount,
                  activeClass:
                    "bg-teal-950/60 border-teal-500/40 text-teal-300",
                  countClass: "bg-teal-500/20 text-teal-300",
                },
                {
                  value: "active",
                  label: "Active",
                  count: activeClientsCount,
                  activeClass:
                    "bg-emerald-950/60 border-emerald-500/40 text-emerald-300",
                  countClass: "bg-emerald-500/20 text-emerald-300",
                },
                {
                  value: "banned",
                  label: "Banned",
                  count: bannedClientsCount,
                  activeClass:
                    "bg-pink-950/60 border-pink-500/40 text-pink-300",
                  countClass: "bg-pink-500/20 text-pink-300",
                },
              ].map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setStatusFilter(filter.value);
                  }}
                  aria-pressed={statusFilter === filter.value}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    statusFilter === filter.value
                      ? `${filter.activeClass} border shadow-sm`
                      : "bg-[#0b0b17] border border-[#23233b] text-gray-400 hover:text-white"
                  }`}
                >
                  <span>{filter.label}</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${filter.countClass}`}
                  >
                    {filter.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 bg-[#0b0b17] p-1 rounded-xl border border-[#23233b] shrink-0">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                className={`p-1.5 px-2.5 rounded-lg transition-all ${
                  viewMode === "grid"
                    ? "bg-teal-950/80 border border-teal-500/40 text-teal-300 shadow-sm"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Grid className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setViewMode("table")}
                aria-label="Table view"
                aria-pressed={viewMode === "table"}
                className={`p-1.5 px-2.5 rounded-lg transition-all ${
                  viewMode === "table"
                    ? "bg-teal-950/80 border border-teal-500/40 text-teal-300 shadow-sm"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {filteredClients.length === 0 ? (
          <div className="p-12 text-center rounded-3xl bg-[#090918] border border-[#232338] text-gray-400 space-y-3">
            <Users className="w-10 h-10 mx-auto text-gray-600" />

            <div className="text-base font-bold text-white">
              No clients found
            </div>

            <p className="text-xs text-gray-500 max-w-sm mx-auto">
              No clients matched your search query "{searchTerm}" or selected
              status filter.
            </p>

            <button
              type="button"
              onClick={clearFilters}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-teal-300 text-xs font-semibold"
            >
              Clear Filters
            </button>
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredClients.map((client) => {
              const isBanned = Boolean(client.isBanned);

              return (
                <div
                  key={client.id || client.displayId}
                  className={`rounded-3xl bg-[#070714] border ${client.borderTheme} p-5 sm:p-6 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="relative shrink-0">
                      <ClientAvatar
                        src={client.avatar}
                        name={client.nickname}
                        sizeClass="w-14 h-14"
                        borderClass="border-2 border-teal-500/40 shadow-sm"
                        textClass="text-lg"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-white text-base truncate">
                          {client.nickname}
                        </h3>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 shrink-0 ${
                            isBanned
                              ? "bg-[#240712] text-rose-400 border-rose-500/30"
                              : "bg-[#072412] text-emerald-400 border-emerald-500/30"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isBanned ? "bg-rose-400" : "bg-emerald-400"
                            }`}
                          />
                          {isBanned ? "Banned" : "Active"}
                        </span>
                      </div>

                      <div className="text-teal-400 text-xs font-mono font-semibold mt-0.5">
                        ID: {client.displayId}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center gap-1.5 text-gray-400 font-medium">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span>Email</span>
                        </div>
                        <div className="font-mono text-white truncate mt-0.5">
                          {client.email}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center gap-1.5 text-gray-400 font-medium">
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>Phone</span>
                        </div>
                        <div className="font-mono text-gray-300 mt-0.5">
                          {client.phone}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center gap-1.5 text-gray-400 font-medium">
                          <Coins className="w-3.5 h-3.5 text-teal-400" />
                          <span>Coin Balance</span>
                        </div>
                        <div className="font-mono font-bold text-teal-400 text-lg mt-0.5">
                          {formatNumber(client.coinBalance)}
                        </div>
                      </div>

                      <div>
                        <div className="text-gray-400 font-medium">
                          Total Purchase Coin
                        </div>
                        <div className="font-mono font-bold text-teal-400 text-lg mt-0.5">
                          {formatNumber(client.totalPurchasedCoins)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/5">
                    <div>
                      <span className="text-xs text-gray-400 font-medium block">
                        Total Calls
                      </span>
                      <span className="font-bold text-white text-base mt-0.5 block font-mono">
                        {formatNumber(client.totalCalls)}
                      </span>
                    </div>

                    <div>
                      <span className="text-xs text-gray-400 font-medium block">
                        Total Spent
                      </span>
                      <span className="font-bold text-gray-200 text-base mt-0.5 block font-mono">
                        {formatNumber(client.totalSpentCoins)} coins
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-gray-400 font-mono">
                    <Calendar className="w-3.5 h-3.5 shrink-0" />
                    <span>Joined: {client.joinedDateFormatted}</span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenCoinModal(client)}
                      className="py-1.5 px-3.5 rounded-xl bg-[#121222] border border-white/10 hover:border-amber-500/40 text-gray-200 hover:text-amber-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Coins className="w-3.5 h-3.5 text-amber-400" />
                      <span>Coins</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenHistory(client)}
                      className="py-1.5 px-3.5 rounded-xl bg-[#121222] border border-white/10 hover:border-teal-500/40 text-gray-200 hover:text-teal-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Clock className="w-3.5 h-3.5 text-teal-400" />
                      <span>History</span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(client.id) && togglingBanId === client.id}
                      onClick={() => handleToggleBan(client)}
                      className="py-1.5 px-3.5 rounded-xl bg-[#121222] border border-white/10 hover:border-rose-500/40 text-gray-200 hover:text-rose-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Ban className="w-3.5 h-3.5 text-rose-400" />
                      <span>{isBanned ? "Unban" : "Ban"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-3xl bg-[#070714] border border-[#232338] overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#0b0b17] border-b border-[#23233b] text-gray-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3.5 px-4">Client User</th>
                    <th className="py-3.5 px-4">Contact Info</th>
                    <th className="py-3.5 px-4">Coin Balance</th>
                    <th className="py-3.5 px-4">Total Purchase COIN</th>
                    <th className="py-3.5 px-4">Total Calls &amp; Spent</th>
                    <th className="py-3.5 px-4">Member Since</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Quick Actions</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-[#1e1e32]">
                  {filteredClients.map((client) => {
                    const isBanned = Boolean(client.isBanned);

                    return (
                      <tr
                        key={client.id || client.displayId}
                        className="hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <ClientAvatar
                              src={client.avatar}
                              name={client.nickname}
                              sizeClass="w-10 h-10"
                              borderClass="border border-white/10"
                              textClass="text-sm"
                            />

                            <div>
                              <div className="font-bold text-white text-sm">
                                {client.nickname}
                              </div>
                              <div className="text-[11px] text-teal-400 font-mono font-semibold">
                                ID: {client.displayId}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-gray-300">
                          <div>{client.email}</div>
                          <div className="text-gray-500 text-[11px]">
                            {client.phone}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono font-bold text-teal-400 text-sm">
                          {formatNumber(client.coinBalance)}
                        </td>

                        <td className="py-3.5 px-4 font-mono font-bold text-teal-300 text-sm">
                          {formatNumber(client.totalPurchasedCoins)}
                        </td>

                        <td className="py-3.5 px-4 text-gray-300 font-mono">
                          <div>{formatNumber(client.totalCalls)} calls</div>
                          <div className="text-[11px] text-gray-500">
                            {formatNumber(client.totalSpentCoins)} coins
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-gray-400 whitespace-nowrap">
                          {client.joinedDateFormatted}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
                              isBanned
                                ? "bg-[#240712] text-rose-400 border-rose-500/30"
                                : "bg-[#072412] text-emerald-400 border-emerald-500/30"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isBanned ? "bg-rose-400" : "bg-emerald-400"
                              }`}
                            />
                            {isBanned ? "Banned" : "Active"}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenCoinModal(client)}
                              className="p-1.5 rounded-lg bg-[#121222] hover:bg-white/10 text-amber-400 border border-white/10 transition-colors"
                              title="Adjust Coins"
                              aria-label={`Adjust coins for ${client.nickname}`}
                            >
                              <Coins className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenHistory(client)}
                              className="p-1.5 rounded-lg bg-[#121222] hover:bg-white/10 text-teal-400 border border-white/10 transition-colors"
                              title="Activity History"
                              aria-label={`View history for ${client.nickname}`}
                            >
                              <Clock className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(client.id) && togglingBanId === client.id}
                              onClick={() => handleToggleBan(client)}
                              className="p-1.5 rounded-lg bg-[#121222] hover:bg-rose-950/30 text-rose-400 border border-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                              title={isBanned ? "Unban" : "Ban"}
                              aria-label={`${isBanned ? "Unban" : "Ban"} ${client.nickname}`}
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {adjustingClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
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
                src={adjustingClient.avatar}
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
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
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
                  src={historyClient.avatar}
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

                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">
                      {historyClient.displayId}
                    </span>
                  </h2>

                  <p className="text-xs text-gray-400 mt-0.5 font-mono truncate">
                    {historyClient.email || "No email"} •{" "}
                    {historyClient.phone || "No phone"}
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
    </div>
  );
}
