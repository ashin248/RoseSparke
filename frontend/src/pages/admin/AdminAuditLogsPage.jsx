import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ScrollText,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from "lucide-react";
import adminApi from "../../services/adminApi";

const formatIst = (val) => {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
};

const getRoleBadgeClass = (role) => {
  if (role === "admin") return "bg-amber-500/20 border-amber-500/35 text-amber-300";
  if (role === "host") return "bg-pink-500/20 border-pink-500/35 text-pink-300";
  if (role === "client") return "bg-teal-500/20 border-teal-500/35 text-teal-300";
  return "bg-white/10 border-white/20 text-gray-300";
};

export default function AdminAuditLogsPage() {
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [logs, setLogs] = useState([]);
  const [actionsList, setActionsList] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedId, setExpandedId] = useState(null);

  const fetchSeqRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchLogs = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.getAuditLogs({
        page,
        limit: 50,
        ...(roleFilter !== "all" ? { role: roleFilter } : {}),
        ...(actionFilter !== "all" ? { action: actionFilter } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
      });
      if (seq !== fetchSeqRef.current) return;
      if (res?.success) {
        setLogs(Array.isArray(res.logs) ? res.logs : []);
        if (Array.isArray(res.actions)) setActionsList(res.actions);
        if (res.pagination) setPagination(res.pagination);
      } else {
        setError(res?.message || "Failed to load audit logs.");
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(err?.message || "Network error loading audit logs.");
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [page, roleFilter, actionFilter, debouncedSearch, fromDate, toDate]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="min-h-screen w-full bg-[#05060f] text-white p-4 sm:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/admin/dashboard"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                <ScrollText className="w-6 h-6 text-teal-400" />
                <span>Global Compliance Audit Logs</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                Immutable security, moderation, payout, refund &amp; identity-access trail ({pagination.total.toLocaleString()} records).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-200 inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-teal-400 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh Logs</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Filters */}
        <div className="p-4 rounded-2xl bg-[#0a0c1a] border border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search userId, IP, Order ID, Payout ID, Ticket..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#05060f] border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-teal-500"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by role"
            className="px-3 py-2 rounded-xl bg-[#05060f] border border-white/10 text-white cursor-pointer"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admin</option>
            <option value="host">Host</option>
            <option value="client">Client</option>
          </select>

          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by action"
            className="px-3 py-2 rounded-xl bg-[#05060f] border border-white/10 text-white font-mono cursor-pointer"
          >
            <option value="all">All Actions</option>
            {actionsList.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-1/2 px-2 py-2 rounded-xl bg-[#05060f] border border-white/10 text-white font-mono text-[11px] [color-scheme:dark]"
            />
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-1/2 px-2 py-2 rounded-xl bg-[#05060f] border border-white/10 text-white font-mono text-[11px] [color-scheme:dark]"
            />
          </div>
        </div>

        {/* Table */}
        <div className="rounded-3xl bg-[#0a0c1a] border border-white/10 overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[780px]">
              <thead className="bg-[#05060f] border-b border-white/10 text-[11px] font-mono text-gray-400 uppercase">
                <tr>
                  <th className="py-3.5 px-4">Timestamp (IST)</th>
                  <th className="py-3.5 px-4">Action</th>
                  <th className="py-3.5 px-4">Role &amp; Actor ID</th>
                  <th className="py-3.5 px-4">IP Address</th>
                  <th className="py-3.5 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {loading && logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-gray-400">
                      Loading audit records...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-gray-500">
                      No audit logs found matching filters.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => {
                    const isExpanded = expandedId === log.id;
                    return (
                      <React.Fragment key={log.id}>
                        <tr
                          onClick={() => setExpandedId(isExpanded ? null : log.id)}
                          className="hover:bg-white/[0.025] cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-gray-300 whitespace-nowrap">
                            {formatIst(log.createdAt)}
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-cyan-300">
                            {log.action}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold uppercase mr-2 ${getRoleBadgeClass(
                                log.userRole
                              )}`}
                            >
                              {log.userRole || "system"}
                            </span>
                            <span className="font-mono text-gray-200">{log.userId}</span>
                          </td>
                          <td className="py-3 px-4 font-mono text-gray-400">
                            {log.ipAddress || "—"}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 text-[11px] font-mono cursor-pointer"
                            >
                              <span>{isExpanded ? "Hide JSON" : "Inspect"}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[#05060f]">
                            <td colSpan={5} className="p-4 space-y-2">
                              <div className="text-[11px] text-gray-400 font-mono">
                                User-Agent: <span className="text-gray-300">{log.userAgent || "—"}</span>
                              </div>
                              <pre className="p-3 rounded-xl bg-black/50 border border-white/10 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-72">
                                {JSON.stringify(log.details || {}, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="p-4 border-t border-white/10 flex items-center justify-between text-xs font-mono text-gray-400">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total.toLocaleString()} records)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={!pagination.hasMore || loading}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
