
import React, { useEffect, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Shield,
  ShieldAlert,
  UserPlus,
  Users,
  UserSquare2,
  ExternalLink,
  ArrowRight,
  LogOut,
  DollarSign,
  CreditCard,
  Scale,
  Settings,
  ScrollText,
  Radio,
  Wallet,
  RefreshCw,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import adminApi from "../../services/adminApi";
import { triggerHaptic } from "../../utils/haptics";
import { playAdminStepSound } from "../../utils/adminAuth";

const EMPTY_ARRAY = [];

function AdminActionCard({
  to,
  onClick,
  icon: Icon,
  badge,
  title,
  description,
  actionLabel,
  theme,
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={`group relative p-5 sm:p-6 rounded-3xl bg-gradient-to-br ${theme.background} backdrop-blur-2xl border ${theme.border} ${theme.hoverBorder} shadow-[0_10px_35px_rgba(0,0,0,0.12)] ${theme.hoverShadow} transition-all duration-300 flex flex-col justify-between overflow-hidden active:scale-[0.98]`}
    >
      <div
        className={`absolute top-0 right-0 w-32 h-32 ${theme.glow} rounded-full blur-2xl group-hover:scale-125 transition-transform pointer-events-none`}
      />

      <div>
        <div className="flex items-center justify-between gap-2 mb-4">
          <div
            className={`w-12 h-12 rounded-2xl ${theme.iconBackground} border ${theme.iconBorder} flex items-center justify-center shadow-lg ${theme.iconShadow} group-hover:scale-110 transition-transform`}
          >
            <Icon className={`w-6 h-6 ${theme.iconColor}`} />
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full ${theme.badgeBackground} border ${theme.badgeBorder} text-[10px] font-bold ${theme.badgeColor} tracking-wide font-mono uppercase`}
          >
            {badge}
          </span>
        </div>

        <h3
          className={`text-lg sm:text-xl font-black text-white ${theme.titleHover} transition-colors`}
        >
          {title}
        </h3>

        <p className="text-xs text-gray-300 mt-2 leading-relaxed">
          {description}
        </p>
      </div>

      <div
        className={`mt-6 pt-4 border-t ${theme.divider} flex items-center justify-between text-xs font-bold ${theme.actionColor} group-hover:text-white`}
      >
        <span>{actionLabel}</span>

        <div
          className={`w-7 h-7 rounded-full ${theme.arrowBackground} ${theme.arrowHover} flex items-center justify-center transition-all group-hover:translate-x-1`}
        >
          <ArrowRight className="w-4 h-4" />
        </div>
      </div>
    </Link>
  );
}

const CARD_THEMES = {
  cyan: {
    background: "from-[#0E1528]/95 via-[#111A34]/90 to-[#18112C]/90",
    border: "border-cyan-500/30",
    hoverBorder: "hover:border-cyan-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(0,194,255,0.25)]",
    glow: "bg-cyan-500/15",
    iconBackground: "bg-gradient-to-tr from-cyan-500/20 to-blue-600/30",
    iconBorder: "border-cyan-400/40",
    iconShadow: "shadow-cyan-950/60",
    iconColor: "text-cyan-400",
    badgeBackground: "bg-cyan-500/15",
    badgeBorder: "border-cyan-400/30",
    badgeColor: "text-cyan-300",
    titleHover: "group-hover:text-cyan-300",
    divider: "border-cyan-500/20",
    actionColor: "text-cyan-400",
    arrowBackground: "bg-cyan-500/20",
    arrowHover: "group-hover:bg-cyan-500 group-hover:text-black",
  },
  purple: {
    background: "from-[#1B0F2A]/95 via-[#1F1235]/90 to-[#14122C]/90",
    border: "border-purple-500/30",
    hoverBorder: "hover:border-pink-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(236,72,153,0.25)]",
    glow: "bg-pink-500/15",
    iconBackground: "bg-gradient-to-tr from-purple-500/20 to-pink-600/30",
    iconBorder: "border-purple-400/40",
    iconShadow: "shadow-pink-950/60",
    iconColor: "text-pink-400",
    badgeBackground: "bg-purple-500/15",
    badgeBorder: "border-purple-400/30",
    badgeColor: "text-pink-300",
    titleHover: "group-hover:text-pink-300",
    divider: "border-purple-500/20",
    actionColor: "text-pink-400",
    arrowBackground: "bg-pink-500/20",
    arrowHover: "group-hover:bg-pink-500 group-hover:text-black",
  },
  teal: {
    background: "from-[#0D1D20]/95 via-[#112426]/90 to-[#121B2A]/90",
    border: "border-teal-500/30",
    hoverBorder: "hover:border-teal-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(20,184,166,0.25)]",
    glow: "bg-teal-500/15",
    iconBackground: "bg-gradient-to-tr from-emerald-500/20 to-teal-600/30",
    iconBorder: "border-emerald-400/40",
    iconShadow: "shadow-emerald-950/60",
    iconColor: "text-emerald-400",
    badgeBackground: "bg-emerald-500/15",
    badgeBorder: "border-emerald-400/30",
    badgeColor: "text-emerald-300",
    titleHover: "group-hover:text-emerald-300",
    divider: "border-teal-500/20",
    actionColor: "text-teal-400",
    arrowBackground: "bg-teal-500/20",
    arrowHover: "group-hover:bg-teal-500 group-hover:text-black",
  },
  emerald: {
    background: "from-[#0B1E19]/95 via-[#0D261F]/90 to-[#0A1A28]/90",
    border: "border-emerald-500/30",
    hoverBorder: "hover:border-emerald-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(16,185,129,0.25)]",
    glow: "bg-emerald-500/15",
    iconBackground: "bg-gradient-to-tr from-emerald-500/20 to-teal-600/30",
    iconBorder: "border-emerald-400/40",
    iconShadow: "shadow-emerald-950/60",
    iconColor: "text-emerald-400",
    badgeBackground: "bg-emerald-500/15",
    badgeBorder: "border-emerald-400/30",
    badgeColor: "text-emerald-300",
    titleHover: "group-hover:text-emerald-300",
    divider: "border-emerald-500/20",
    actionColor: "text-emerald-400",
    arrowBackground: "bg-emerald-500/20",
    arrowHover: "group-hover:bg-emerald-500 group-hover:text-black",
  },
  rose: {
    background: "from-[#220B1B]/95 via-[#290E20]/90 to-[#1A0B2C]/90",
    border: "border-rose-500/40",
    hoverBorder: "hover:border-rose-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(244,63,94,0.3)]",
    glow: "bg-rose-500/20",
    iconBackground: "bg-gradient-to-tr from-rose-500/25 to-pink-600/30",
    iconBorder: "border-rose-400/40",
    iconShadow: "shadow-rose-950/60",
    iconColor: "text-rose-400",
    badgeBackground: "bg-rose-500/20",
    badgeBorder: "border-rose-400/40",
    badgeColor: "text-rose-300",
    titleHover: "group-hover:text-rose-300",
    divider: "border-rose-500/20",
    actionColor: "text-rose-400",
    arrowBackground: "bg-rose-500/20",
    arrowHover: "group-hover:bg-rose-500 group-hover:text-white",
  },
  violet: {
    background: "from-[#150E2D]/95 via-[#1C123B]/90 to-[#0E122B]/90",
    border: "border-violet-500/35",
    hoverBorder: "hover:border-violet-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(139,92,246,0.28)]",
    glow: "bg-violet-500/18",
    iconBackground: "bg-gradient-to-tr from-violet-500/25 to-indigo-600/30",
    iconBorder: "border-violet-400/40",
    iconShadow: "shadow-violet-950/60",
    iconColor: "text-violet-300",
    badgeBackground: "bg-violet-500/20",
    badgeBorder: "border-violet-400/35",
    badgeColor: "text-violet-200",
    titleHover: "group-hover:text-violet-300",
    divider: "border-violet-500/20",
    actionColor: "text-violet-300",
    arrowBackground: "bg-violet-500/20",
    arrowHover: "group-hover:bg-violet-500 group-hover:text-white",
  },
  amber: {
    background: "from-[#20160B]/95 via-[#281B0E]/90 to-[#141122]/90",
    border: "border-amber-500/35",
    hoverBorder: "hover:border-amber-400",
    hoverShadow: "hover:shadow-[0_15px_45px_rgba(245,158,11,0.25)]",
    glow: "bg-amber-500/18",
    iconBackground: "bg-gradient-to-tr from-amber-500/25 to-orange-600/30",
    iconBorder: "border-amber-400/40",
    iconShadow: "shadow-amber-950/60",
    iconColor: "text-amber-300",
    badgeBackground: "bg-amber-500/20",
    badgeBorder: "border-amber-400/35",
    badgeColor: "text-amber-200",
    titleHover: "group-hover:text-amber-300",
    divider: "border-amber-500/20",
    actionColor: "text-amber-300",
    arrowBackground: "bg-amber-500/20",
    arrowHover: "group-hover:bg-amber-500 group-hover:text-black",
  },
};

export default function AdminDashboard() {
  const navigate = useNavigate();

  const {
    adminSession,
    logoutAdmin,
    hosts,
    clients,
    reportedUsers,
    syncAdminData,
  } = useRoseSparkeStore();

  const isAuthenticated = adminSession?.isAuthenticated === true;
  const [metrics, setMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  const loadMetrics = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingMetrics(true);
    try {
      const res = await adminApi.getMetrics();
      if (res?.success && res.metrics) {
        setMetrics(res.metrics);
      }
    } catch {
      // Non-fatal; fallback to store counts
    } finally {
      setLoadingMetrics(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      if (typeof syncAdminData === "function") {
        syncAdminData();
      }
      loadMetrics();
    }
  }, [isAuthenticated, syncAdminData, loadMetrics]);

  const safeHosts = Array.isArray(hosts) ? hosts : EMPTY_ARRAY;
  const safeClients = Array.isArray(clients) ? clients : EMPTY_ARRAY;
  const safeReports = Array.isArray(reportedUsers)
    ? reportedUsers
    : EMPTY_ARRAY;

  const approvedHosts = safeHosts.filter((host) => host?.isApproved !== false);
  const liveHostsCount = metrics?.totalHosts ?? approvedHosts.length;
  const onlineHostsCount =
    metrics?.onlineHosts ??
    approvedHosts.filter((host) => Boolean(host?.isOnline ?? host?.online)).length;
  const totalClientsCount = metrics?.totalClients ?? safeClients.length;
  const totalRevenue = Number(metrics?.totalRevenue ?? 0);
  const activeCallsCount = Number(metrics?.activeCalls ?? 0);
  const ringingCallsCount = Number(metrics?.ringingCalls ?? 0);
  const pendingPayoutsCount = Number(metrics?.pendingPayouts ?? 0);
  const pendingReviewPayoutsCount = Number(metrics?.pendingReviewPayouts ?? 0);
  const pendingGrievancesCount =
    metrics?.pendingGrievances ??
    safeReports.filter(
      (report) =>
        report?.status === "pending" &&
        (report?.source === "grievance" || report?.isGrievance)
    ).length;
  const pendingAbuseCount =
    metrics?.pendingReports ??
    safeReports.filter(
      (report) =>
        report?.status === "pending" &&
        report?.source !== "grievance" &&
        !report?.isGrievance
    ).length;
  const totalPendingAlerts = pendingAbuseCount + pendingGrievancesCount;

  const adminLabel = adminSession?.adminName || adminSession?.adminId || "Admin";

  const handleSignOut = async () => {
    triggerHaptic(10);

    try {
      await logoutAdmin?.();
    } finally {
      navigate("/admin/login", { replace: true });
    }
  };

  const handleCardClick = () => {
    triggerHaptic(15);
    playAdminStepSound();
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#070712] text-white flex flex-col justify-between selection:bg-cyan-500 selection:text-white relative overflow-x-hidden font-sans">
      {/* Background Ambient Glows */}
      <div className="fixed top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-cyan-600/10 blur-[130px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-pink-600/10 blur-[140px] pointer-events-none" />
      <div className="fixed top-[30%] right-[20%] w-[350px] h-[350px] rounded-full bg-purple-600/10 blur-[120px] pointer-events-none" />

      {/* Header */}
      <header className="sticky top-0 z-40 bg-[#0d0d1a]/85 backdrop-blur-xl border-b border-white/10 px-4 sm:px-8 py-3.5 transition-all">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="flex items-center gap-2 group"
              title="RoseSparke"
            >
              <img
                src="/rosesparke.logoMain.png"
                alt="RoseSparke"
                className="h-8 sm:h-9 w-auto object-contain drop-shadow-[0_2px_12px_rgba(244,63,94,0.4)] group-hover:scale-105 transition-transform"
              />

              <span className="text-base sm:text-lg font-bold tracking-tight text-white hidden xs:inline">
                Rose<span className="text-rose-400">Sparke</span>
              </span>
            </Link>

            <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-xs font-mono text-cyan-300">
              <Shield className="w-3.5 h-3.5 text-cyan-400" />
              <span>Admin Command Center</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
            <Link
              to="/admin/reports"
              className={
                totalPendingAlerts > 0
                  ? "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-bold text-rose-300 animate-pulse transition-all"
                  : "hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white transition-all"
              }
              title="Inspect pending abuse reports"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              <span>
                {totalPendingAlerts > 0
                  ? `${totalPendingAlerts} Pending`
                  : "Moderation"}
              </span>
            </Link>

            <Link
              to="/admin/income"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 hover:from-emerald-500/30 hover:to-cyan-500/30 border border-emerald-400/40 text-xs text-emerald-300 font-bold transition-all"
              title="Open Income and Financial Command"
            >
              <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
              <span>Income &amp; Splits</span>
            </Link>

            <Link
              to="/admin/settings"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white transition-all"
              title="Platform Settings & Admin Password"
            >
              <Settings className="w-3.5 h-3.5 text-amber-400" />
              <span>Settings</span>
            </Link>

            <Link
              to="/"
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white transition-all"
            >
              <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
              <span>User App</span>
            </Link>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono font-bold truncate max-w-[120px]">
                {adminLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 hover:text-white text-xs font-semibold transition-all cursor-pointer active:scale-95"
              aria-label="Sign out from admin dashboard"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 relative z-10 space-y-6">
        {/* LIVE KPI SUMMARY ROW */}
        <section aria-label="Platform KPI Summary" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-gray-400">
              Live Platform Telemetry
            </h2>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                loadMetrics();
              }}
              disabled={loadingMetrics}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-gray-300 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-cyan-400 ${loadingMetrics ? "animate-spin" : ""}`}
              />
              <span>{loadingMetrics ? "Syncing..." : "Refresh KPIs"}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            <Link
              to="/admin/income"
              onClick={handleCardClick}
              className="p-4 sm:p-5 rounded-2xl bg-[#091815] border border-emerald-500/30 hover:border-emerald-400 transition-all flex items-center justify-between gap-3"
            >
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300/80 block">
                  Total Revenue (Net)
                </span>
                <span className="text-xl sm:text-2xl font-black text-white font-mono mt-1 block">
                  ₹{totalRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-gray-400 mt-0.5 block">
                  {totalClientsCount.toLocaleString()} users • {onlineHostsCount}/{liveHostsCount} hosts online
                </span>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
                <DollarSign className="w-5 h-5" />
              </div>
            </Link>

            <Link
              to="/admin/live-calls"
              onClick={handleCardClick}
              className="p-4 sm:p-5 rounded-2xl bg-[#0c1226] border border-cyan-500/30 hover:border-cyan-400 transition-all flex items-center justify-between gap-3"
            >
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300/80 block">
                  Active Calls Live
                </span>
                <span className="text-xl sm:text-2xl font-black text-white font-mono mt-1 block">
                  {activeCallsCount}
                </span>
                <span className="text-[11px] text-gray-400 mt-0.5 block">
                  {ringingCallsCount} ringing • {(metrics?.totalCalls ?? 0).toLocaleString()} total calls
                </span>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-400 shrink-0">
                <Radio className={`w-5 h-5 ${activeCallsCount > 0 ? "animate-pulse" : ""}`} />
              </div>
            </Link>

            <Link
              to="/admin/income"
              onClick={handleCardClick}
              className="p-4 sm:p-5 rounded-2xl bg-[#1a1308] border border-amber-500/30 hover:border-amber-400 transition-all flex items-center justify-between gap-3"
            >
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300/80 block">
                  Pending Payouts
                </span>
                <span className="text-xl sm:text-2xl font-black text-white font-mono mt-1 block">
                  {pendingPayoutsCount}
                </span>
                <span className="text-[11px] text-gray-400 mt-0.5 block">
                  {pendingReviewPayoutsCount > 0
                    ? `${pendingReviewPayoutsCount} awaiting Admin approval`
                    : "All instant transfers synced"}
                </span>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
            </Link>

            <Link
              to="/admin/grievances"
              onClick={handleCardClick}
              className="p-4 sm:p-5 rounded-2xl bg-[#180d24] border border-violet-500/35 hover:border-violet-400 transition-all flex items-center justify-between gap-3"
            >
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-violet-300/80 block">
                  Pending Grievances
                </span>
                <span className="text-xl sm:text-2xl font-black text-white font-mono mt-1 block">
                  {pendingGrievancesCount}
                </span>
                <span className="text-[11px] text-gray-400 mt-0.5 block">
                  IT Rules 2021 SLA • {pendingAbuseCount} abuse report(s)
                </span>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300 shrink-0">
                <Scale className="w-5 h-5" />
              </div>
            </Link>
          </div>
        </section>

        {/* ADMIN COMMAND MODULES */}
        <section aria-label="Admin Modules" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 sm:gap-5">
          <AdminActionCard
            to="/admin/register-lady"
            onClick={handleCardClick}
            icon={UserPlus}
            badge="Add Host"
            title="Register Host"
            description="Onboard and activate host profiles directly or via invite links."
            actionLabel="Open Registration"
            theme={CARD_THEMES.cyan}
          />

          <AdminActionCard
            to="/admin/ladies-list"
            onClick={handleCardClick}
            icon={Users}
            badge={`${onlineHostsCount} Online • ${liveHostsCount} Hosts`}
            title="Hosts Directory"
            description="Manage hosts, suspend/unsuspend, edit bank/UPI/bio/rates, and view shifts."
            actionLabel="Manage Hosts"
            theme={CARD_THEMES.purple}
          />

          <AdminActionCard
            to="/admin/clients-list"
            onClick={handleCardClick}
            icon={UserSquare2}
            badge={`${totalClientsCount} Users`}
            title="Users Directory"
            description="Paginated users registry: coins, freeze wallet, ban, delete, and ID lookup."
            actionLabel="View All Users"
            theme={CARD_THEMES.teal}
          />

          <AdminActionCard
            to="/admin/income"
            onClick={handleCardClick}
            icon={DollarSign}
            badge="Financial Ledger"
            title="Income & Payouts"
            description="4-way splits, Cashfree Payouts V2 retry/UTR/reversal, and CSV exports."
            actionLabel="Open Income Console"
            theme={CARD_THEMES.emerald}
          />

          <AdminActionCard
            to="/admin/orders"
            onClick={handleCardClick}
            icon={CreditCard}
            badge="Orders & Refunds"
            title="Payment Orders"
            description="Inspect paid, pending, failed, expired & disputed orders and issue Cashfree refunds."
            actionLabel="Manage Orders"
            theme={CARD_THEMES.cyan}
          />

          <AdminActionCard
            to="/admin/reports"
            onClick={handleCardClick}
            icon={ShieldAlert}
            badge={
              pendingAbuseCount > 0
                ? `${pendingAbuseCount} Pending`
                : "Safety & Trust"
            }
            title="Abuse Reports"
            description="Review in-call abuse reports, issue strikes/warnings, dismiss false reports, or ban."
            actionLabel="Open Moderation Feed"
            theme={CARD_THEMES.rose}
          />

          <AdminActionCard
            to="/admin/grievances"
            onClick={handleCardClick}
            icon={Scale}
            badge={
              pendingGrievancesCount > 0
                ? `${pendingGrievancesCount} Open SLA`
                : "IT Rules 2021"
            }
            title="Grievance Queue"
            description="Dedicated public grievance desk with 24h/15d SLA timers and email ticket replies."
            actionLabel="Open Grievance Desk"
            theme={CARD_THEMES.violet}
          />

          <AdminActionCard
            to="/admin/live-calls"
            onClick={handleCardClick}
            icon={Radio}
            badge={activeCallsCount > 0 ? `${activeCallsCount} Live Now` : "Live Ops"}
            title="Live Calls & Rewards"
            description="Monitor active calls with emergency disconnect, audit Scratch Cards & export CSVs."
            actionLabel="Open Live Monitor"
            theme={CARD_THEMES.amber}
          />

          <AdminActionCard
            to="/admin/audit-logs"
            onClick={handleCardClick}
            icon={ScrollText}
            badge="Forensic Trail"
            title="Global Audit Logs"
            description="Paginated immutable audit trail across Admin, Host, Client, and financial events."
            actionLabel="Inspect Audit Logs"
            theme={CARD_THEMES.teal}
          />

          <AdminActionCard
            to="/admin/settings"
            onClick={handleCardClick}
            icon={Settings}
            badge="Live Config"
            title="Admin Settings"
            description="Change Admin password (12+ chars), coin packs, call rates, mobile guard & payout caps."
            actionLabel="Configure Platform"
            theme={CARD_THEMES.purple}
          />
        </section>
      </main>

      {/* Footer */}
      <footer className="p-4 sm:p-6 border-t border-white/10 text-center text-xs text-gray-500">
        RoseSparke Administrative Command Center • Complete Platform Management System
      </footer>
    </div>
  );
}
