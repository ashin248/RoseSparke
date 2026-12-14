/**
 * RoseSparke Host Call History Page
 * Fetches authoritative paginated call history from GET /api/auth/call-history
 * with date-range filtering, audio/video filtering, and caller search.
 */

import React, { useState, useEffect, useCallback } from "react";
import {
  Clock,
  ArrowLeft,
  PhoneCall,
  Video,
  Search,
  Calendar,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { useHostWorkspace } from "../../context/HostWorkspaceContext";
import hostApi from "../../services/host/hostApi";
import { triggerHaptic } from "../../utils/haptics";
import { DEFAULT_APP_AVATAR } from "../../utils/imageUpload";

const PAGE_LIMIT = 15;

const DATE_RANGE_OPTIONS = [
  { id: "all", label: "All Time" },
  { id: "today", label: "Today" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "custom", label: "Custom" },
];

const CALL_TYPE_OPTIONS = [
  { id: "all", label: "All" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
];

function formatTalktime(totalSeconds) {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

export function HostCallHistory() {
  const d = useHostWorkspace();
  const activeHost = d.activeHost;
  const hostId = activeHost?.id || "";

  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });
  const [summary, setSummary] = useState({
    totalCalls: 0,
    totalEarnings: 0,
    totalDurationSeconds: 0,
  });

  const [page, setPage] = useState(1);
  const [callType, setCallType] = useState("all");
  const [dateRange, setDateRange] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  // Debounce caller search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadHistory = useCallback(async () => {
    if (!hostId) return;
    setIsLoading(true);
    setError("");
    try {
      const res = await hostApi.getCallHistory({
        page,
        limit: PAGE_LIMIT,
        callType,
        dateRange,
        from: dateRange === "custom" ? fromDate : "",
        to: dateRange === "custom" ? toDate : "",
        search: debouncedSearch,
      });

      if (!res?.success) {
        setError(res?.message || "Failed to load call history.");
        return;
      }

      setRecords(Array.isArray(res.history) ? res.history : []);
      if (res.pagination) {
        setPagination(res.pagination);
      }
      if (res.summary) {
        setSummary(res.summary);
      }
    } catch (err) {
      setError(err?.message || "Unable to fetch call history from server.");
    } finally {
      setIsLoading(false);
    }
  }, [hostId, page, callType, dateRange, fromDate, toDate, debouncedSearch]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  if (!hostId) return null;

  const handleDateRangeSelect = (nextRange) => {
    triggerHaptic(10);
    setDateRange(nextRange);
    if (nextRange !== "custom") {
      setFromDate("");
      setToDate("");
    }
    setPage(1);
  };

  const handleCallTypeSelect = (nextType) => {
    triggerHaptic(10);
    setCallType(nextType);
    setPage(1);
  };

  return (
    <div className="w-full space-y-4 p-2 sm:p-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              d.navigate("/host/dashboard");
            }}
            aria-label="Back to Dashboard"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-purple-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Call History</h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            loadHistory();
          }}
          disabled={isLoading}
          className="px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="p-3 rounded-2xl bg-[#090b1c] border border-white/10">
          <span className="text-[10px] text-gray-400 font-semibold block">Calls</span>
          <span className="text-base font-black text-white font-mono">
            {summary.totalCalls}
          </span>
        </div>
        <div className="p-3 rounded-2xl bg-[#090b1c] border border-emerald-500/25">
          <span className="text-[10px] text-gray-400 font-semibold block">Earnings</span>
          <span className="text-base font-black text-emerald-400 font-mono">
            ₹{Number(summary.totalEarnings || 0).toFixed(2)}
          </span>
        </div>
        <div className="p-3 rounded-2xl bg-[#090b1c] border border-white/10">
          <span className="text-[10px] text-gray-400 font-semibold block">Talktime</span>
          <span className="text-base font-black text-purple-300 font-mono">
            {formatTalktime(summary.totalDurationSeconds)}
          </span>
        </div>
      </div>

      {/* Date Range & Type Filters */}
      <div className="p-3.5 rounded-2xl bg-[#090b1c] border border-white/10 space-y-3">
        {/* Date Pills */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
            <Calendar className="w-3 h-3 text-purple-400" />
            <span>Date Range (IST)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DATE_RANGE_OPTIONS.map((opt) => {
              const active = dateRange === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleDateRangeSelect(opt.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? "bg-[#7c1cf5] text-white shadow-md shadow-purple-950/50"
                      : "bg-[#121124] border border-white/10 text-gray-400 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom From / To Date Pickers */}
        {dateRange === "custom" && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div>
              <label
                htmlFor="host-history-from"
                className="block text-[10px] font-semibold text-gray-400 mb-1"
              >
                From Date
              </label>
              <input
                id="host-history-from"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-1.5 rounded-xl bg-[#0c0d1c] border border-white/15 focus:border-purple-400 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="host-history-to"
                className="block text-[10px] font-semibold text-gray-400 mb-1"
              >
                To Date
              </label>
              <input
                id="host-history-to"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-1.5 rounded-xl bg-[#0c0d1c] border border-white/15 focus:border-purple-400 text-xs text-white outline-none"
              />
            </div>
          </div>
        )}

        {/* Search & Audio/Video Toggle */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search by caller name..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search calls by caller name"
              className="w-full bg-[#0c0d1c] border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500/50"
            />
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-full bg-[#121124] border border-white/10 text-xs self-start sm:self-auto"
            role="group"
            aria-label="Filter call type"
          >
            {CALL_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={callType === opt.id}
                onClick={() => handleCallTypeSelect(opt.id)}
                className={`px-3 py-1 rounded-full font-bold text-xs transition-all cursor-pointer ${
                  callType === opt.id
                    ? "bg-[#7c1cf5] text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadHistory}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 font-bold text-[11px] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Call List */}
      {isLoading && records.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
          <span className="w-7 h-7 border-2 border-purple-500/30 border-t-purple-400 rounded-full animate-spin" />
          <span>Loading call history...</span>
        </div>
      ) : records.length === 0 ? (
        <div className="py-10 px-4 text-center border border-dashed border-white/10 rounded-2xl text-gray-400 text-xs space-y-1">
          <p className="font-bold text-gray-300">No calls found for this filter</p>
          <p className="text-[11px] text-gray-500">
            Try switching to &quot;All Time&quot; or clearing your search filter.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {records.map((call) => {
            const isVideo = String(call.callType || call.type || "").toLowerCase() === "video";
            const earnings = Number(call.hostEarnings ?? call.earnings ?? 0);
            return (
              <div
                key={call.id || call._id || call.callId}
                className="p-3 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center justify-between gap-3 shadow-md hover:border-purple-500/30 transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={DEFAULT_APP_AVATAR}
                    alt={`${call.callerName || "Caller"} avatar`}
                    loading="lazy"
                    className="w-11 h-11 rounded-full object-cover ring-1 ring-white/15 shrink-0"
                  />

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-bold text-white truncate">
                        {call.callerName || "Caller"}
                      </h4>
                      {call.callerCode && (
                        <span className="px-1.5 py-0.5 rounded bg-white/5 text-[9px] font-mono text-gray-400 shrink-0">
                          {call.callerCode}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-gray-400 mt-0.5 truncate">
                      {isVideo ? (
                        <span className="inline-flex items-center gap-1 text-fuchsia-400 font-semibold">
                          <Video className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Video</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-cyan-400 font-semibold">
                          <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Audio</span>
                        </span>
                      )}

                      <span className="text-white/30">•</span>
                      <span className="text-gray-300 font-mono text-xs">
                        {call.duration || "00:00"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-0.5">
                  <span className="text-emerald-400 font-black text-sm font-mono block">
                    +₹{Number.isFinite(earnings) ? earnings.toFixed(2) : "0.00"}
                  </span>
                  <span className="text-[10px] text-gray-500 font-mono block">
                    {call.time || ""}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      {pagination.total > 0 && (
        <div className="p-3 rounded-2xl bg-[#090b1c] border border-white/10 flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            disabled={page <= 1 || isLoading}
            onClick={() => {
              triggerHaptic(10);
              setPage((prev) => Math.max(1, prev - 1));
            }}
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Prev</span>
          </button>

          <span className="text-[11px] font-mono text-gray-400 text-center">
            Page <strong className="text-white">{pagination.page}</strong> of{" "}
            <strong className="text-white">{pagination.totalPages}</strong> • {pagination.total}{" "}
            {pagination.total === 1 ? "call" : "calls"}
          </span>

          <button
            type="button"
            disabled={!pagination.hasMore || page >= pagination.totalPages || isLoading}
            onClick={() => {
              triggerHaptic(10);
              setPage((prev) => prev + 1);
            }}
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default HostCallHistory;
