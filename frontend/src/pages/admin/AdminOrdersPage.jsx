import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  CreditCard,
  Search,
  RefreshCw,
  Download,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
} from "lucide-react";
import adminApi from "../../services/adminApi";
import { triggerHaptic } from "../../utils/haptics";

const STATUS_TABS = [
  { key: "all", label: "All Orders" },
  { key: "paid", label: "Paid" },
  { key: "pending", label: "Pending" },
  { key: "failed", label: "Failed" },
  { key: "expired", label: "Expired" },
  { key: "refunded", label: "Refunded" },
  { key: "disputed", label: "Disputed" },
];

const formatDateTime = (val) => {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function OrderStatusBadge({ status, isExpired, refundStatus, refundedAmountINR, disputeStatus }) {
  const s = String(status || "").toLowerCase();
  return (
    <div className="flex flex-col items-end gap-1">
      {s === "paid" ? (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 border border-emerald-500/35 text-emerald-300">
          PAID
        </span>
      ) : isExpired || s === "expired" ? (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-600/30 border border-slate-400/35 text-slate-300">
          EXPIRED
        </span>
      ) : s === "created" || s === "processing" ? (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 border border-amber-500/35 text-amber-300">
          {s === "processing" ? "PROCESSING" : "PENDING"}
        </span>
      ) : (
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/20 border border-rose-500/35 text-rose-300">
          FAILED
        </span>
      )}

      {Number(refundedAmountINR) > 0 && (
        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-violet-500/20 border border-violet-400/40 text-violet-200">
          REFUNDED ₹{Number(refundedAmountINR).toFixed(2)}
        </span>
      )}
      {!Number(refundedAmountINR) && refundStatus && (
        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-500/20 border border-amber-400/40 text-amber-200">
          REFUND: {refundStatus}
        </span>
      )}
      {disputeStatus && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-rose-600/30 border border-rose-400/50 text-rose-200">
          <ShieldAlert className="w-2.5 h-2.5" />
          <span>{disputeStatus}</span>
        </span>
      )}
    </div>
  );
}

export default function AdminOrdersPage() {
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Refund modal state
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [isRefunding, setIsRefunding] = useState(false);
  const [refundModalError, setRefundModalError] = useState("");

  const fetchSeqRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchOrders = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await adminApi.getOrders({
        page,
        limit: 25,
        status: statusFilter,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
      });
      if (seq !== fetchSeqRef.current) return;
      if (res?.success) {
        setOrders(Array.isArray(res.orders) ? res.orders : []);
        if (res.pagination) setPagination(res.pagination);
        if (res.stats) setStats(res.stats);
      } else {
        setFeedback({ type: "error", text: res?.message || "Failed to load payment orders." });
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setFeedback({ type: "error", text: err?.message || "Network error loading orders." });
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [page, statusFilter, debouncedSearch, fromDate, toDate]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const openRefundModal = (order) => {
    setRefundTarget(order);
    setRefundAmount(String(order.refundableRemainingINR ?? order.amount ?? ""));
    setRefundReason("Duplicate / Failed service delivery refund");
    setRefundModalError("");
  };

  const handleSubmitRefund = async (e) => {
    e.preventDefault();
    if (!refundTarget || isRefunding) return;

    const amt = Number(refundAmount);
    const maxRem = Number(refundTarget.refundableRemainingINR ?? 0);
    if (!Number.isFinite(amt) || amt <= 0 || amt > maxRem + 0.001) {
      setRefundModalError(`Enter a valid refund amount between ₹1 and ₹${maxRem.toFixed(2)}.`);
      return;
    }

    setIsRefunding(true);
    setRefundModalError("");
    try {
      const res = await adminApi.refundOrder(refundTarget.orderId, {
        amount: amt,
        reason: refundReason.trim() || "Admin initiated refund",
      });
      if (res?.success) {
        setFeedback({
          type: "success",
          text: res.message || `Refund of ₹${amt.toFixed(2)} processed.`,
        });
        setRefundTarget(null);
        await fetchOrders();
      } else {
        setRefundModalError(res?.message || "Failed to initiate refund.");
      }
    } catch (err) {
      setRefundModalError(err?.message || "Network error initiating refund.");
    } finally {
      setIsRefunding(false);
    }
  };

  const handleExportGstCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      const res = await adminApi.downloadCsvExport(
        "gst-orders",
        {
          status: statusFilter === "all" ? "all" : statusFilter === "paid" ? "paid" : "all",
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
        },
        "rosesparke-gst-orders.csv"
      );
      setFeedback({
        type: res?.success ? "success" : "error",
        text: res?.success ? `Downloaded ${res.filename}` : res?.message || "Export failed.",
      });
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#03060c] text-white p-4 sm:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/admin/dashboard"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                <CreditCard className="w-6 h-6 text-cyan-400" />
                <span>Payment Orders &amp; Cashfree Refunds</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                Inspect paid, pending, failed, expired, refunded &amp; disputed PG orders and trigger refunds.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportGstCsv}
              disabled={exportingCsv}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingCsv ? "Exporting..." : "Export GST Orders CSV"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                fetchOrders();
              }}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={`p-3.5 rounded-2xl border text-xs sm:text-sm flex items-center justify-between gap-3 ${
              feedback.type === "error"
                ? "bg-rose-950/70 border-rose-500/40 text-rose-200"
                : "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === "error" ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-white/70 hover:text-white cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* KPI Pills */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#070e17] border border-white/10">
              <span className="text-[10px] font-mono uppercase text-gray-400 block">Paid Gross</span>
              <span className="text-lg font-black font-mono text-emerald-400">
                ₹{Number(stats.totalPaidGrossINR || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#070e17] border border-white/10">
              <span className="text-[10px] font-mono uppercase text-gray-400 block">Total Refunded</span>
              <span className="text-lg font-black font-mono text-violet-300">
                ₹{Number(stats.totalRefundedINR || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#070e17] border border-white/10">
              <span className="text-[10px] font-mono uppercase text-gray-400 block">Pending</span>
              <span className="text-lg font-black font-mono text-amber-300">{stats.pendingCount}</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#070e17] border border-white/10">
              <span className="text-[10px] font-mono uppercase text-gray-400 block">Expired (&gt;30m)</span>
              <span className="text-lg font-black font-mono text-slate-300">{stats.expiredCount}</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#070e17] border border-white/10">
              <span className="text-[10px] font-mono uppercase text-gray-400 block">Failed</span>
              <span className="text-lg font-black font-mono text-rose-400">{stats.failedCount}</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#070e17] border border-rose-500/30">
              <span className="text-[10px] font-mono uppercase text-rose-300 block">Disputed</span>
              <span className="text-lg font-black font-mono text-rose-300">{stats.disputedCount}</span>
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="p-4 rounded-2xl bg-[#070e17] border border-[#1b2636] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search Order ID, Cashfree Payment ID, User Code, Nickname..."
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-[#040911] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap text-xs">
              <label className="flex items-center gap-1.5 text-gray-400">
                <span>From:</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#040911] border border-white/10 text-white font-mono [color-scheme:dark]"
                />
              </label>
              <label className="flex items-center gap-1.5 text-gray-400">
                <span>To:</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#040911] border border-white/10 text-white font-mono [color-scheme:dark]"
                />
              </label>
              {(fromDate || toDate || searchInput) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate("");
                    setToDate("");
                    setSearchInput("");
                    setDebouncedSearch("");
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-cyan-300 font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setStatusFilter(tab.key);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer border ${
                  statusFilter === tab.key
                    ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                    : "bg-[#040911] border-white/10 text-gray-400 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Orders Table */}
        <div className="rounded-3xl bg-[#070e17] border border-[#1b2636] overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[820px]">
              <thead className="bg-[#040911] border-b border-white/10 text-[11px] font-mono text-gray-400 uppercase">
                <tr>
                  <th className="py-3.5 px-4">Order &amp; Gateway Ref</th>
                  <th className="py-3.5 px-4">Customer</th>
                  <th className="py-3.5 px-4">Pack / Coins</th>
                  <th className="py-3.5 px-4">Gross / Fee / Net</th>
                  <th className="py-3.5 px-4">Created / Paid (IST)</th>
                  <th className="py-3.5 px-4 text-right">Status</th>
                  <th className="py-3.5 px-4 text-right">Refund Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {loading && orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-gray-400">
                      Loading payment orders...
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-gray-500">
                      No payment orders match your current filters.
                    </td>
                  </tr>
                ) : (
                  orders.map((order) => {
                    const canRefund =
                      order.status === "paid" && Number(order.refundableRemainingINR || 0) > 0;
                    return (
                      <tr key={order.orderId || order.id} className="hover:bg-white/[0.02]">
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-white font-bold">{order.orderId}</div>
                          {order.paymentId && (
                            <div className="text-[10px] text-cyan-400">CF: {order.paymentId}</div>
                          )}
                          {order.errorReason && (
                            <div className="text-[10px] text-rose-300 truncate max-w-[220px]">
                              {order.errorReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white">{order.userNickname}</div>
                          <div className="text-[10px] font-mono text-teal-400">
                            {order.userCode || order.userId}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-gray-200 font-semibold">
                            {order.packageLabel || "Coin Pack"}
                          </div>
                          <div className="text-[11px] font-mono text-amber-300">
                            🪙 {Number(order.coins || 0).toLocaleString()} coins
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          <div className="text-white font-bold">
                            ₹{Number(order.amount || 0).toFixed(2)}
                          </div>
                          <div className="text-[10px] text-gray-400">
                            Fee: ₹{Number(order.gatewayFeeINR || 0).toFixed(2)} • Net: ₹
                            {Number(order.netAmountINR || 0).toFixed(2)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-gray-300">
                          <div>{formatDateTime(order.createdAt)}</div>
                          {order.paidAt && (
                            <div className="text-[10px] text-emerald-400">
                              Paid: {formatDateTime(order.paidAt)}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <OrderStatusBadge
                            status={order.status}
                            isExpired={order.isExpired}
                            refundStatus={order.refundStatus}
                            refundedAmountINR={order.refundedAmountINR}
                            disputeStatus={order.disputeStatus}
                          />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {canRefund ? (
                            <button
                              type="button"
                              onClick={() => openRefundModal(order)}
                              className="px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/40 text-violet-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Refund</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-gray-500 font-mono">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="p-4 border-t border-white/10 flex items-center justify-between text-xs font-mono text-gray-400">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total.toLocaleString()} orders)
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

      {/* Refund Modal */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (!isRefunding && e.target === e.currentTarget) setRefundTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="refund-order-title"
            className="max-w-md w-full rounded-3xl bg-[#0a0f1d] border border-violet-500/40 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="refund-order-title" className="text-base font-black text-white">
                Initiate Cashfree PG Refund
              </h3>
              <button
                type="button"
                disabled={isRefunding}
                onClick={() => setRefundTarget(null)}
                className="text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-1 font-mono">
              <div className="flex justify-between">
                <span className="text-gray-400">Order ID:</span>
                <span className="text-white font-bold">{refundTarget.orderId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Customer:</span>
                <span className="text-teal-300">
                  {refundTarget.userNickname} ({refundTarget.userCode || "N/A"})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Refundable Remaining:</span>
                <span className="text-emerald-400 font-bold">
                  ₹{Number(refundTarget.refundableRemainingINR || 0).toFixed(2)}
                </span>
              </div>
            </div>

            {refundModalError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">
                {refundModalError}
              </div>
            )}

            <form onSubmit={handleSubmitRefund} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Refund Amount (INR) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max={Number(refundTarget.refundableRemainingINR || 0)}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#040911] border border-white/15 focus:border-violet-400 text-sm text-white font-mono outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Refund Reason / Note *
                </label>
                <input
                  type="text"
                  required
                  maxLength={250}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#040911] border border-white/15 focus:border-violet-400 text-xs text-white outline-none"
                />
              </div>

              <p className="text-[11px] text-amber-200/80 leading-relaxed">
                Unspent paid coins from this order will be clawed back atomically from the user&apos;s wallet, and any already-spent portion will be logged as unrecovered refund variance in PlatformLedger.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isRefunding}
                  onClick={() => setRefundTarget(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRefunding}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {isRefunding ? "Refunding..." : "Confirm Refund"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
