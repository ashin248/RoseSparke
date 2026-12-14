import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Radio,
  Gift,
  Phone,
  Video,
  PhoneOff,
  RefreshCw,
  Download,
  Search,
  AlertTriangle,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import adminApi from "../../services/adminApi";
import { triggerHaptic } from "../../utils/haptics";

const formatClock = (seconds) => {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
};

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
  });
};

export default function AdminLiveCallsPage() {
  const [activeTab, setActiveTab] = useState("live_calls"); // 'live_calls' | 'scratch_cards'
  const [autoPoll, setAutoPoll] = useState(true);

  // Live calls state
  const [activeCalls, setActiveCalls] = useState([]);
  const [ringingCalls, setRingingCalls] = useState([]);
  const [loadingCalls, setLoadingCalls] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [disconnectTarget, setDisconnectTarget] = useState(null);
  const [disconnectReason, setDisconnectReason] = useState("Policy safety violation — emergency disconnect");
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  // Scratch Cards audit state
  const [rewards, setRewards] = useState([]);
  const [rewardStats, setRewardStats] = useState(null);
  const [rewardStatus, setRewardStatus] = useState("all");
  const [rewardSearchInput, setRewardSearchInput] = useState("");
  const [debouncedRewardSearch, setDebouncedRewardSearch] = useState("");
  const [rewardPage, setRewardPage] = useState(1);
  const [rewardPagination, setRewardPagination] = useState({
    page: 1,
    totalPages: 1,
    total: 0,
    hasMore: false,
  });
  const [loadingRewards, setLoadingRewards] = useState(false);

  // Shared feedback & CSV export state
  const [feedback, setFeedback] = useState(null);
  const [exportingCsvSlug, setExportingCsvSlug] = useState("");

  const rewardSeqRef = useRef(0);

  const fetchLiveCalls = useCallback(async () => {
    setLoadingCalls(true);
    try {
      const res = await adminApi.getLiveCalls();
      if (res?.success) {
        setActiveCalls(Array.isArray(res.activeCalls) ? res.activeCalls : []);
        setRingingCalls(Array.isArray(res.ringingCalls) ? res.ringingCalls : []);
        setLastSyncedAt(res.timestamp || new Date().toISOString());
      }
    } catch {
      // Non-fatal during background poll
    } finally {
      setLoadingCalls(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveCalls();
  }, [fetchLiveCalls]);

  useEffect(() => {
    if (!autoPoll || activeTab !== "live_calls") return undefined;
    const id = setInterval(() => {
      if (document.hidden) return;
      fetchLiveCalls();
    }, 5000);
    return () => clearInterval(id);
  }, [autoPoll, activeTab, fetchLiveCalls]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedRewardSearch(rewardSearchInput.trim());
      setRewardPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [rewardSearchInput]);

  const fetchRewards = useCallback(async () => {
    const seq = ++rewardSeqRef.current;
    setLoadingRewards(true);
    try {
      const res = await adminApi.getRewards({
        page: rewardPage,
        limit: 25,
        status: rewardStatus,
        ...(debouncedRewardSearch ? { search: debouncedRewardSearch } : {}),
      });
      if (seq !== rewardSeqRef.current) return;
      if (res?.success) {
        setRewards(Array.isArray(res.rewards) ? res.rewards : []);
        if (res.stats) setRewardStats(res.stats);
        if (res.pagination) setRewardPagination(res.pagination);
      }
    } catch (err) {
      if (seq !== rewardSeqRef.current) return;
      setFeedback({ type: "error", text: err?.message || "Failed to load scratch cards audit." });
    } finally {
      if (seq === rewardSeqRef.current) setLoadingRewards(false);
    }
  }, [rewardPage, rewardStatus, debouncedRewardSearch]);

  useEffect(() => {
    if (activeTab === "scratch_cards") {
      fetchRewards();
    }
  }, [activeTab, fetchRewards]);

  const handleConfirmDisconnect = async (e) => {
    e.preventDefault();
    if (!disconnectTarget || isDisconnecting) return;
    setIsDisconnecting(true);
    try {
      const res = await adminApi.disconnectLiveCall(
        disconnectTarget.callId,
        disconnectReason.trim() || "Emergency disconnect by Administrator"
      );
      if (res?.success) {
        triggerHaptic(15);
        setFeedback({
          type: "success",
          text: res.message || `Call ${disconnectTarget.callId} forcefully disconnected.`,
        });
        setDisconnectTarget(null);
        await fetchLiveCalls();
      } else {
        setFeedback({
          type: "error",
          text: res?.message || "Failed to disconnect call.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err?.message || "Network error disconnecting call.",
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleExportCsv = async (slug, filename) => {
    if (exportingCsvSlug) return;
    setExportingCsvSlug(slug);
    try {
      const res = await adminApi.downloadCsvExport(slug, {}, filename);
      setFeedback({
        type: res?.success ? "success" : "error",
        text: res?.success ? `Exported ${res.filename || filename}` : res?.message || "Export failed.",
      });
    } finally {
      setExportingCsvSlug("");
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#05060f] text-white p-4 sm:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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
                <Radio className="w-6 h-6 text-amber-400" />
                <span>Live Calls Monitor, Scratch Cards &amp; Compliance Exports</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                Real-time call telemetry with emergency disconnect, Scratch Card reward audit &amp; GST/TDS/Payout CSV exports.
              </p>
            </div>
          </div>

          {/* Compliance CSV Exports Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(exportingCsvSlug)}
              onClick={() => handleExportCsv("payouts", "rosesparke-payouts.csv")}
              className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingCsvSlug === "payouts" ? "Exporting..." : "Host Payouts CSV"}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exportingCsvSlug)}
              onClick={() => handleExportCsv("gst-orders", "rosesparke-gst-orders.csv")}
              className="px-3 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingCsvSlug === "gst-orders" ? "Exporting..." : "GST Orders CSV"}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exportingCsvSlug)}
              onClick={() => handleExportCsv("tds-report", "rosesparke-tds-report.csv")}
              className="px-3 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingCsvSlug === "tds-report" ? "Exporting..." : "TDS Report CSV"}</span>
            </button>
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

        {/* Section Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 p-1 rounded-2xl bg-[#0b0d1c] border border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab("live_calls")}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-all ${
                activeTab === "live_calls"
                  ? "bg-amber-500 text-slate-950 shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Live Calls Monitor ({activeCalls.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("scratch_cards")}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-all ${
                activeTab === "scratch_cards"
                  ? "bg-purple-600 text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              <span>Scratch Cards Audit</span>
            </button>
          </div>

          {activeTab === "live_calls" && (
            <div className="flex items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPoll}
                  onChange={(e) => setAutoPoll(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Auto-refresh (5s)</span>
              </label>
              <button
                type="button"
                onClick={fetchLiveCalls}
                disabled={loadingCalls}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${loadingCalls ? "animate-spin" : ""}`} />
                <span>Sync Now</span>
              </button>
            </div>
          )}
        </div>

        {/* TAB 1: LIVE CALLS MONITOR */}
        {activeTab === "live_calls" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-[#0c1226] border border-cyan-500/30">
                <span className="text-[10px] font-mono uppercase text-cyan-300 block">
                  Active Calls In-Progress
                </span>
                <span className="text-2xl font-black font-mono text-white mt-1 block">
                  {activeCalls.length}
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-[#181209] border border-amber-500/30">
                <span className="text-[10px] font-mono uppercase text-amber-300 block">
                  Ringing / Connecting
                </span>
                <span className="text-2xl font-black font-mono text-amber-300 mt-1 block">
                  {ringingCalls.length}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1 p-4 rounded-2xl bg-[#0a0c1a] border border-white/10">
                <span className="text-[10px] font-mono uppercase text-gray-400 block">
                  Last Snapshot (IST)
                </span>
                <span className="text-xs font-mono font-bold text-emerald-300 mt-2 block">
                  {lastSyncedAt ? formatIst(lastSyncedAt) : "Syncing..."}
                </span>
              </div>
            </div>

            {activeCalls.length === 0 && ringingCalls.length === 0 ? (
              <div className="p-12 text-center rounded-3xl bg-[#0a0c1a] border border-white/10 space-y-2">
                <Radio className="w-10 h-10 mx-auto text-gray-600" />
                <div className="text-base font-bold text-white">No Active Calls Right Now</div>
                <p className="text-xs text-gray-400">
                  Live audio and video sessions appear here in real time with per-second billing telemetry and emergency disconnect controls.
                </p>
              </div>
            ) : (
              <div className="rounded-3xl bg-[#0a0c1a] border border-white/10 overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse min-w-[780px]">
                    <thead className="bg-[#05060f] border-b border-white/10 text-[11px] font-mono text-gray-400 uppercase">
                      <tr>
                        <th className="py-3.5 px-4">Call ID &amp; State</th>
                        <th className="py-3.5 px-4">Caller → Host</th>
                        <th className="py-3.5 px-4">Type &amp; Duration</th>
                        <th className="py-3.5 px-4">Coins / Net INR</th>
                        <th className="py-3.5 px-4">Host / Admin Split</th>
                        <th className="py-3.5 px-4 text-right">Emergency Control</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {[...activeCalls, ...ringingCalls].map((call) => (
                        <tr key={call.callId} className="hover:bg-white/[0.02]">
                          <td className="py-3.5 px-4 font-mono">
                            <div className="text-white font-bold truncate max-w-[200px]">
                              {call.callId}
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${
                                call.status === "in-progress"
                                  ? "bg-emerald-500/20 border-emerald-500/35 text-emerald-300"
                                  : "bg-amber-500/20 border-amber-500/35 text-amber-300"
                              }`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                              {call.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="text-white font-bold">
                              {call.callerName} → <span className="text-pink-300">{call.hostName}</span>
                            </div>
                            <div className="text-[10px] text-gray-500 font-mono">
                              Caller: {call.callerId}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono">
                            <div className="flex items-center gap-1.5 text-gray-200 capitalize">
                              {call.callType === "video" ? (
                                <Video className="w-3.5 h-3.5 text-pink-400" />
                              ) : (
                                <Phone className="w-3.5 h-3.5 text-cyan-400" />
                              )}
                              <span>{call.callType}</span>
                            </div>
                            <div className="text-cyan-300 font-bold mt-0.5">
                              {formatClock(call.elapsedSeconds)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono">
                            <div className="text-amber-300 font-bold">
                              🪙 {Number(call.coinsDeducted || 0).toLocaleString()} coins
                            </div>
                            <div className="text-[10px] text-gray-400">
                              Net ₹{Number(call.netSpentINR || 0).toFixed(2)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono">
                            <div className="text-pink-300">
                              Host: ₹{Number(call.hostEarningsRupees || 0).toFixed(2)}
                            </div>
                            <div className="text-emerald-300 text-[11px]">
                              Admin: ₹{Number(call.adminCommissionRupees || 0).toFixed(2)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setDisconnectTarget(call);
                                setDisconnectReason("Policy safety violation — emergency disconnect");
                              }}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black inline-flex items-center gap-1.5 shadow-md shadow-rose-950/50 cursor-pointer"
                            >
                              <PhoneOff className="w-3.5 h-3.5" />
                              <span>Disconnect</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SCRATCH CARDS AUDIT */}
        {activeTab === "scratch_cards" && (
          <div className="space-y-4">
            {rewardStats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-[#140e24] border border-purple-500/30">
                  <span className="text-[10px] font-mono uppercase text-purple-300 block">
                    Reward Fund Available
                  </span>
                  <span className="text-xl font-black font-mono text-amber-300 mt-1 block">
                    ₹{Number(rewardStats.rewardFundAvailableINR || 0).toFixed(2)}
                  </span>
                  <span className="text-[10px] text-gray-400 font-mono">
                    Allocated ₹{Number(rewardStats.rewardFundAllocatedINR || 0).toFixed(2)}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-[#0a0c1a] border border-white/10">
                  <span className="text-[10px] font-mono uppercase text-gray-400 block">
                    Cards Issued
                  </span>
                  <span className="text-xl font-black font-mono text-white mt-1 block">
                    {rewardStats.totalCards.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-emerald-400 font-mono">
                    {rewardStats.scratchedCards} scratched • {rewardStats.unscratchedCards} pending
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-[#0a0c1a] border border-white/10">
                  <span className="text-[10px] font-mono uppercase text-gray-400 block">
                    Total Reward Coins
                  </span>
                  <span className="text-xl font-black font-mono text-amber-300 mt-1 block">
                    🪙 {Number(rewardStats.totalCoinsIssued || 0).toLocaleString()}
                  </span>
                  <span className="text-[10px] text-gray-400 font-mono">
                    {Number(rewardStats.totalCoinsScratched || 0).toLocaleString()} claimed
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-[#0a0c1a] border border-white/10">
                  <span className="text-[10px] font-mono uppercase text-gray-400 block">
                    Total INR Value Issued
                  </span>
                  <span className="text-xl font-black font-mono text-emerald-400 mt-1 block">
                    ₹{Number(rewardStats.totalInrIssued || 0).toFixed(2)}
                  </span>
                  <span className="text-[10px] text-gray-400 font-mono">
                    Pool Claimed: ₹{Number(rewardStats.rewardFundClaimedINR || 0).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            {/* Search & Status Filter */}
            <div className="p-4 rounded-2xl bg-[#0a0c1a] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={rewardSearchInput}
                  onChange={(e) => setRewardSearchInput(e.target.value)}
                  placeholder="Search user nickname, code, host name, or Call ID..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#05060f] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="flex items-center gap-2">
                {[
                  { key: "all", label: "All Cards" },
                  { key: "scratched", label: "Scratched" },
                  { key: "unscratched", label: "Unscratched" },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setRewardStatus(opt.key);
                      setRewardPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      rewardStatus === opt.key
                        ? "bg-purple-500/25 border-purple-400/50 text-purple-200"
                        : "bg-[#05060f] border-white/10 text-gray-400 hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Rewards Table */}
            <div className="rounded-3xl bg-[#0a0c1a] border border-white/10 overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[740px]">
                  <thead className="bg-[#05060f] border-b border-white/10 text-[11px] font-mono text-gray-400 uppercase">
                    <tr>
                      <th className="py-3.5 px-4">User</th>
                      <th className="py-3.5 px-4">Source Call &amp; Host</th>
                      <th className="py-3.5 px-4">Coins Won</th>
                      <th className="py-3.5 px-4">Backed INR</th>
                      <th className="py-3.5 px-4">Issued (IST)</th>
                      <th className="py-3.5 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {loadingRewards && rewards.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-gray-400">
                          Loading scratch cards...
                        </td>
                      </tr>
                    ) : rewards.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-gray-500">
                          No scratch card rewards found.
                        </td>
                      </tr>
                    ) : (
                      rewards.map((rw) => (
                        <tr key={rw.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4">
                            <div className="font-bold text-white">{rw.userNickname}</div>
                            <div className="text-[10px] font-mono text-teal-400">
                              {rw.userCode || rw.userId}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-gray-200 font-semibold">{rw.hostName || "Host"}</div>
                            <div className="text-[10px] font-mono text-gray-500 truncate max-w-[200px]">
                              {rw.callId || "—"}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-amber-300">
                            🪙 {Number(rw.coinsWon || 0).toLocaleString()}
                          </td>
                          <td className="py-3 px-4 font-mono text-emerald-300">
                            ₹{Number(rw.inrValue || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 font-mono text-gray-300 text-[11px]">
                            <div>{formatIst(rw.createdAt)}</div>
                            {rw.scratchedAt && (
                              <div className="text-[10px] text-purple-300">
                                Scratched: {formatIst(rw.scratchedAt)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                                rw.isScratched
                                  ? "bg-emerald-500/20 border-emerald-500/35 text-emerald-300"
                                  : "bg-amber-500/20 border-amber-500/35 text-amber-200"
                              }`}
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              {rw.isScratched ? "SCRATCHED" : "UNSCRATCHED"}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {rewardPagination.totalPages > 1 && (
                <div className="p-4 border-t border-white/10 flex items-center justify-between text-xs font-mono text-gray-400">
                  <span>
                    Page {rewardPagination.page} of {rewardPagination.totalPages} ({rewardPagination.total} cards)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={rewardPage <= 1 || loadingRewards}
                      onClick={() => setRewardPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={!rewardPagination.hasMore || loadingRewards}
                      onClick={() => setRewardPage((p) => p + 1)}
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
        )}
      </div>

      {/* Emergency Disconnect Modal */}
      {disconnectTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (!isDisconnecting && e.target === e.currentTarget) setDisconnectTarget(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="disconnect-call-title"
            className="max-w-md w-full rounded-3xl bg-[#0c0c1e] border border-rose-500/45 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2.5 text-rose-300">
              <PhoneOff className="w-5 h-5 text-rose-400 shrink-0" />
              <h3 id="disconnect-call-title" className="text-base font-black text-white">
                Emergency Disconnect Live Call
              </h3>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Immediately terminate call{" "}
              <span className="font-mono text-white font-bold">{disconnectTarget.callId}</span> between{" "}
              <span className="font-bold text-white">{disconnectTarget.callerName}</span> and{" "}
              <span className="font-bold text-pink-300">{disconnectTarget.hostName}</span>? Billing will be settled cleanly for elapsed seconds and the host lock will be released.
            </p>

            <form onSubmit={handleConfirmDisconnect} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Disconnect Reason (Logged in AuditLog) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={disconnectReason}
                  onChange={(e) => setDisconnectReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050510] border border-white/15 focus:border-rose-400 text-xs text-white outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isDisconnecting}
                  onClick={() => setDisconnectTarget(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDisconnecting}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {isDisconnecting ? "Disconnecting..." : "Force Disconnect Now"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
