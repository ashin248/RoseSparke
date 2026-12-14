import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Scale,
  Search,
  RefreshCw,
  Mail,
  Phone,
  Clock,
  Send,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  X,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
} from "lucide-react";
import adminApi from "../../services/adminApi";
import { triggerHaptic } from "../../utils/haptics";

const ACK_SLA_MS = 24 * 60 * 60 * 1000;
const RES_SLA_MS = 15 * 24 * 60 * 60 * 1000;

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

function computeSlaMeta(ticket) {
  const createdMs = new Date(ticket.createdAt || ticket.timestamp || Date.now()).getTime();
  const nowMs = Date.now();
  const isClosed = ticket.status === "resolved" || ticket.status === "dismissed";
  const isAcked = Boolean(
    ticket.acknowledgedAt || (Array.isArray(ticket.adminReplies) && ticket.adminReplies.length > 0)
  );

  const ackRemainingMs = createdMs + ACK_SLA_MS - nowMs;
  const resRemainingMs = createdMs + RES_SLA_MS - nowMs;

  const ackOverdue = !isAcked && !isClosed && ackRemainingMs < 0;
  const resOverdue = !isClosed && resRemainingMs < 0;

  const ackHoursLeft = Math.max(0, Math.ceil(ackRemainingMs / (60 * 60 * 1000)));
  const resDaysLeft = Math.max(0, Math.ceil(resRemainingMs / (24 * 60 * 60 * 1000)));

  return {
    isClosed,
    isAcked,
    ackOverdue,
    resOverdue,
    ackHoursLeft,
    resDaysLeft,
  };
}

export default function AdminGrievancesPage() {
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [tickets, setTickets] = useState([]);
  const [counts, setCounts] = useState({ grievances: 0, pendingGrievances: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    totalPages: 1,
    total: 0,
    hasMore: false,
  });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  // Reply composer modal state
  const [replyTicket, setReplyTicket] = useState(null);
  const [replyMessage, setReplyMessage] = useState("");
  const [markResolvedOnReply, setMarkResolvedOnReply] = useState(true);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [replyError, setReplyError] = useState("");
  const [busyTicketId, setBusyTicketId] = useState(null);

  const fetchSeqRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchTickets = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await adminApi.getReports({
        source: "grievance",
        page,
        limit: 25,
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
      });
      if (seq !== fetchSeqRef.current) return;
      if (res?.success) {
        setTickets(Array.isArray(res.reports) ? res.reports : []);
        if (res.counts) setCounts(res.counts);
        setPagination({
          page: Number(res.page) || page,
          totalPages: Math.max(1, Number(res.totalPages) || 1),
          total: Number(res.total) || 0,
          hasMore: Boolean(res.hasMore),
        });
      } else {
        setFeedback({ type: "error", text: res?.message || "Failed to load grievances." });
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setFeedback({ type: "error", text: err?.message || "Network error loading grievances." });
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [page, statusFilter, debouncedSearch]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  const handleStatusUpdate = async (ticket, nextStatus) => {
    if (busyTicketId) return;
    setBusyTicketId(ticket.id);
    setFeedback(null);
    try {
      const res = await adminApi.resolveReport(
        ticket.id,
        nextStatus === "dismissed"
          ? "Dismissed from Grievance Redressal Desk"
          : "Resolved by Grievance Officer",
        nextStatus
      );
      if (res?.success) {
        setFeedback({
          type: "success",
          text: `Ticket ${ticket.ticketNumber || ticket.id} marked as ${nextStatus}.`,
        });
        await fetchTickets();
      } else {
        setFeedback({ type: "error", text: res?.message || "Failed to update ticket status." });
      }
    } catch (err) {
      setFeedback({ type: "error", text: err?.message || "Network error updating ticket." });
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!replyTicket || isSendingReply) return;
    const clean = replyMessage.trim();
    if (clean.length < 3) {
      setReplyError("Please write a reply of at least 3 characters.");
      return;
    }

    setIsSendingReply(true);
    setReplyError("");
    try {
      const res = await adminApi.replyToGrievance(replyTicket.id, {
        message: clean,
        markResolved: markResolvedOnReply,
      });
      if (res?.success) {
        setFeedback({
          type: "success",
          text: res.message || "Official reply sent to complainant.",
        });
        setReplyTicket(null);
        setReplyMessage("");
        await fetchTickets();
      } else {
        setReplyError(res?.message || "Failed to send reply email.");
      }
    } catch (err) {
      setReplyError(err?.message || "Network error sending reply.");
    } finally {
      setIsSendingReply(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#070712] text-white p-4 sm:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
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
                <Scale className="w-6 h-6 text-violet-400" />
                <span>Grievance &amp; Support SLA Queue</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                IT Rules 2021 Rule 3(2) Statutory Queue • 24h Acknowledgment &amp; 15-Day Resolution SLA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              to="/admin/reports"
              className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-bold"
            >
              In-Call Abuse Reports →
            </Link>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                fetchTickets();
              }}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-violet-400 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-[#110c21] border border-violet-500/30">
            <span className="text-[10px] font-mono uppercase text-violet-300 block">
              Total Public Grievances
            </span>
            <span className="text-2xl font-black font-mono text-white mt-1 block">
              {counts.grievances ?? pagination.total}
            </span>
          </div>
          <div className="p-4 rounded-2xl bg-[#1c0e18] border border-rose-500/35">
            <span className="text-[10px] font-mono uppercase text-rose-300 block">
              Open / Pending SLA
            </span>
            <span className="text-2xl font-black font-mono text-rose-300 mt-1 block">
              {counts.pendingGrievances ?? 0}
            </span>
          </div>
          <div className="col-span-2 sm:col-span-1 p-4 rounded-2xl bg-[#0a1617] border border-emerald-500/30">
            <span className="text-[10px] font-mono uppercase text-emerald-300 block">
              Statutory SLA Targets
            </span>
            <span className="text-sm font-bold text-emerald-200 mt-1.5 block">
              Ack ≤ 24 Hours • Redressal ≤ 15 Days
            </span>
          </div>
        </div>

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
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="p-4 rounded-2xl bg-[#0d0d1d] border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search ticket #GRV-..., complainant name, email, phone..."
              className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-[#070712] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-violet-500"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {[
              { key: "all", label: "All Tickets" },
              { key: "pending", label: "Open / Pending" },
              { key: "resolved", label: "Resolved" },
              { key: "dismissed", label: "Dismissed" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.key);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                  statusFilter === tab.key
                    ? "bg-violet-500/25 border-violet-400/50 text-violet-200"
                    : "bg-[#070712] border-white/10 text-gray-400 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tickets List */}
        {loading && tickets.length === 0 ? (
          <div className="p-12 text-center rounded-3xl bg-[#0d0d1d] border border-white/10 text-gray-400 text-sm">
            Loading grievance queue...
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-12 text-center rounded-3xl bg-[#0d0d1d] border border-white/10 space-y-2">
            <Scale className="w-10 h-10 mx-auto text-gray-600" />
            <div className="text-base font-bold text-white">No grievance tickets found</div>
            <p className="text-xs text-gray-400">
              Public grievances submitted via /grievance appear here with SLA timers.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {tickets.map((ticket) => {
              const sla = computeSlaMeta(ticket);
              const replies = Array.isArray(ticket.adminReplies) ? ticket.adminReplies : [];
              const hasEmail = Boolean(ticket.complainantEmail);

              return (
                <div
                  key={ticket.id}
                  className={`p-5 rounded-3xl bg-[#0c0c1b] border space-y-4 ${
                    sla.resOverdue || sla.ackOverdue
                      ? "border-rose-500/50 shadow-lg shadow-rose-950/30"
                      : ticket.status === "pending"
                      ? "border-violet-500/35"
                      : "border-white/10"
                  }`}
                >
                  {/* Ticket Header & SLA Badges */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-3 py-1 rounded-full bg-violet-500/20 border border-violet-400/40 text-violet-200 font-mono font-black text-xs">
                        {ticket.ticketNumber || `#${ticket.id.slice(-8)}`}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-bold text-gray-200">
                        {ticket.incidentType || ticket.reasonTag || "General Grievance"}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase border ${
                          ticket.status === "resolved"
                            ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                            : ticket.status === "dismissed"
                            ? "bg-slate-600/30 border-slate-400/40 text-slate-300"
                            : "bg-rose-500/20 border-rose-500/40 text-rose-300"
                        }`}
                      >
                        {ticket.status}
                      </span>
                    </div>

                    {/* IT Rules 2021 SLA Indicators */}
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono">
                      <span
                        className={`px-2.5 py-1 rounded-xl border inline-flex items-center gap-1 font-bold ${
                          sla.isAcked
                            ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                            : sla.ackOverdue
                            ? "bg-rose-500/20 border-rose-500/50 text-rose-200 animate-pulse"
                            : "bg-amber-500/15 border-amber-500/35 text-amber-200"
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {sla.isAcked
                          ? "24h Ack Met"
                          : sla.ackOverdue
                          ? "24h ACK OVERDUE"
                          : `Ack: ${sla.ackHoursLeft}h left`}
                      </span>

                      <span
                        className={`px-2.5 py-1 rounded-xl border inline-flex items-center gap-1 font-bold ${
                          sla.isClosed
                            ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                            : sla.resOverdue
                            ? "bg-rose-500/20 border-rose-500/50 text-rose-200 animate-pulse"
                            : sla.resDaysLeft <= 3
                            ? "bg-amber-500/15 border-amber-500/35 text-amber-200"
                            : "bg-cyan-500/15 border-cyan-500/35 text-cyan-200"
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {sla.isClosed
                          ? "15d SLA Closed"
                          : sla.resOverdue
                          ? "15d RESOLUTION OVERDUE"
                          : `Resolution: ${sla.resDaysLeft}d left`}
                      </span>
                    </div>
                  </div>

                  {/* Complainant & Details */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                    <div className="p-3.5 rounded-2xl bg-[#070712] border border-white/5 space-y-1.5">
                      <span className="text-[10px] font-mono uppercase text-gray-400 block">
                        Complainant Details
                      </span>
                      <div className="font-bold text-white text-sm">
                        {ticket.complainantName || "Not Provided"}
                      </div>
                      {ticket.complainantEmail && (
                        <div className="flex items-center gap-1.5 text-violet-300 font-mono break-all">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span>{ticket.complainantEmail}</span>
                        </div>
                      )}
                      {ticket.complainantPhone && (
                        <div className="flex items-center gap-1.5 text-gray-300 font-mono">
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>{ticket.complainantPhone}</span>
                        </div>
                      )}
                      <div className="text-[11px] text-gray-500 font-mono pt-1">
                        Filed: {formatDateTime(ticket.createdAt || ticket.timestamp)}
                      </div>
                    </div>

                    <div className="lg:col-span-2 p-3.5 rounded-2xl bg-[#070712] border border-white/5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase text-gray-400">
                        <span>Grievance Description</span>
                        {ticket.reportedUserId && ticket.reportedUserId !== "unspecified" && (
                          <span className="text-teal-300">
                            Ref: {ticket.userCode || ticket.reportedUserId}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-gray-200 leading-relaxed whitespace-pre-wrap">
                        {ticket.notes || ticket.reason}
                      </p>
                    </div>
                  </div>

                  {/* Admin Reply History */}
                  {replies.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-violet-950/20 border border-violet-500/25 space-y-2">
                      <div className="text-[11px] font-mono font-bold text-violet-300 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Official Ticket Replies ({replies.length})</span>
                      </div>
                      <div className="space-y-2">
                        {replies.map((rep, idx) => (
                          <div
                            key={`${ticket.id}-reply-${idx}`}
                            className="p-2.5 rounded-xl bg-black/35 border border-white/5 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between text-[10px] font-mono text-gray-400">
                              <span>
                                Sent by <strong className="text-violet-300">{rep.sentBy || "Admin"}</strong> →{" "}
                                {rep.recipientEmail}
                              </span>
                              <span>{formatDateTime(rep.sentAt)}</span>
                            </div>
                            <p className="text-gray-200 whitespace-pre-wrap">{rep.message}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-2 flex-wrap pt-1 border-t border-white/5">
                    {hasEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTicket(ticket);
                          setReplyMessage("");
                          setMarkResolvedOnReply(ticket.status === "pending");
                          setReplyError("");
                        }}
                        className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send Ticket Reply Email</span>
                      </button>
                    )}

                    {ticket.status !== "resolved" && (
                      <button
                        type="button"
                        disabled={busyTicketId === ticket.id}
                        onClick={() => handleStatusUpdate(ticket, "resolved")}
                        className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark Resolved</span>
                      </button>
                    )}

                    {ticket.status !== "dismissed" && ticket.status !== "resolved" && (
                      <button
                        type="button"
                        disabled={busyTicketId === ticket.id}
                        onClick={() => handleStatusUpdate(ticket, "dismissed")}
                        className="px-3.5 py-2 rounded-xl bg-slate-500/15 hover:bg-slate-500/25 border border-slate-400/35 text-slate-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Dismiss</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="p-4 rounded-2xl bg-[#0d0d1d] border border-white/10 flex items-center justify-between text-xs font-mono text-gray-300">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} tickets)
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

      {/* Reply Email Modal */}
      {replyTicket && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (!isSendingReply && e.target === e.currentTarget) setReplyTicket(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="grievance-reply-title"
            className="max-w-lg w-full rounded-3xl bg-[#0c0c1e] border border-violet-500/40 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 id="grievance-reply-title" className="text-base font-black text-white">
                  Reply to Grievance {replyTicket.ticketNumber || `#${replyTicket.id.slice(-6)}`}
                </h3>
                <p className="text-[11px] font-mono text-violet-300 mt-0.5">
                  To: {replyTicket.complainantEmail}
                </p>
              </div>
              <button
                type="button"
                disabled={isSendingReply}
                onClick={() => setReplyTicket(null)}
                className="text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {replyError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">
                {replyError}
              </div>
            )}

            <form onSubmit={handleSendReply} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Official Grievance Officer Response *
                </label>
                <textarea
                  rows={5}
                  required
                  minLength={3}
                  maxLength={4000}
                  value={replyMessage}
                  onChange={(e) => setReplyMessage(e.target.value)}
                  placeholder="Write your official investigation summary and resolution..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050510] border border-white/15 focus:border-violet-400 text-xs sm:text-sm text-white outline-none resize-y"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markResolvedOnReply}
                  onChange={(e) => setMarkResolvedOnReply(e.target.checked)}
                  className="rounded border-white/20 bg-black text-violet-500"
                />
                <span>Also mark this ticket as Resolved (closes 15-day SLA)</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSendingReply}
                  onClick={() => setReplyTicket(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSendingReply}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSendingReply ? "Sending Email..." : "Send Official Reply"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
