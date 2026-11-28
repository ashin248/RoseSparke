
import React, { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Shield,
  ShieldAlert,
  UserPlus,
  Users,
  UserSquare2,
  Lock,
  ExternalLink,
  ArrowRight,
  LogOut,
  DollarSign,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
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

  useEffect(() => {
    if (isAuthenticated && typeof syncAdminData === "function") {
      syncAdminData();
    }
  }, [isAuthenticated, syncAdminData]);

  const safeHosts = Array.isArray(hosts) ? hosts : EMPTY_ARRAY;
  const safeClients = Array.isArray(clients) ? clients : EMPTY_ARRAY;
  const safeReports = Array.isArray(reportedUsers)
    ? reportedUsers
    : EMPTY_ARRAY;

  const liveHostsCount = safeHosts.filter((host) => host?.isApproved !== false).length;
  const totalClientsCount = safeClients.length;

  const pendingReportsCount = safeReports.filter(
    (report) => report?.status === "pending"
  ).length;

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

  if (!isAuthenticated) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#070712] text-white flex flex-col justify-center items-center px-4 relative overflow-hidden font-sans">
        <div className="fixed top-[-10%] left-[-10%] w-[400px] h-[400px] rounded-full bg-cyan-600/10 blur-[100px] pointer-events-none" />
        <div className="fixed bottom-[-10%] right-[-10%] w-[400px] h-[400px] rounded-full bg-pink-600/10 blur-[120px] pointer-events-none" />

        <div className="w-full max-w-md p-8 rounded-3xl bg-[#0F0F22]/90 backdrop-blur-2xl border border-white/10 shadow-[0_15px_50px_rgba(0,0,0,0.7)] text-center relative z-10 animate-in fade-in zoom-in-95 duration-300">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 shadow-lg shadow-rose-500/20">
            <Lock className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-black text-white tracking-tight">
            Admin Authorization Required
          </h2>

          <p className="text-xs sm:text-sm text-gray-400 mt-2 leading-relaxed">
            Please log in with your administrative credentials to access the
            RoseSparke management command center.
          </p>

          <div className="mt-6 space-y-3">
            <Link
              to="/admin/login"
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-pink-950/40 active:scale-[0.98]"
            >
              <Shield className="w-4 h-4" />
              <span>Go to Admin Login</span>
            </Link>

            <Link
              to="/"
              className="block w-full py-3 px-4 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white font-semibold text-xs transition-all"
            >
              ← Back to User App
            </Link>
          </div>
        </div>
      </div>
    );
  }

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

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/admin/reports"
              className={
                pendingReportsCount > 0
                  ? "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-bold text-rose-300 animate-pulse transition-all"
                  : "hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white transition-all"
              }
              title="Inspect pending abuse reports"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              <span>
                {pendingReportsCount > 0
                  ? `${pendingReportsCount} Red Alerts`
                  : "Moderation"}
              </span>
            </Link>

            <Link
              to="/admin/income"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 hover:from-emerald-500/30 hover:to-cyan-500/30 border border-emerald-400/40 text-xs text-emerald-300 font-bold transition-all"
              title="Open Income and Financial Command"
            >
              <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
              <span>Income & Splits</span>
            </Link>

            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 hover:text-white transition-all"
            >
              <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
              <span>User App</span>
            </Link>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono font-bold">admin</span>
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
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 sm:gap-5">
          <AdminActionCard
            to="/admin/register-lady"
            onClick={handleCardClick}
            icon={UserPlus}
            badge="Add Provider"
            title="Register Service Lady"
            description="Onboard and instantly activate female service provider profiles."
            actionLabel="Open Registration"
            theme={CARD_THEMES.cyan}
          />

          <AdminActionCard
            to="/admin/ladies-list"
            onClick={handleCardClick}
            icon={Users}
            badge={`${liveHostsCount} Active Hosts`}
            title="Full Service Ladies List"
            description="Browse directory, manage online status, and inspect host earnings."
            actionLabel="Manage Ladies"
            theme={CARD_THEMES.purple}
          />

          <AdminActionCard
            to="/admin/clients-list"
            onClick={handleCardClick}
            icon={UserSquare2}
            badge={`${totalClientsCount} Callers & Users`}
            title="Full Client List"
            description="Manage caller accounts, adjust coin balances, and review call history."
            actionLabel="View All Clients"
            theme={CARD_THEMES.teal}
          />

          <AdminActionCard
            to="/admin/income"
            onClick={handleCardClick}
            icon={DollarSign}
            badge="4-Way Live Ticker"
            title="Income & Financial Command"
            description="Revenue command: Admin, Host, Reward Fund, and Cashfree PG splits."
            actionLabel="Open Income Console"
            theme={CARD_THEMES.emerald}
          />

          <AdminActionCard
            to="/admin/reports"
            onClick={handleCardClick}
            icon={ShieldAlert}
            badge={
              pendingReportsCount > 0
                ? `🚨 ${pendingReportsCount} Red Alerts`
                : "Safety & Trust"
            }
            title="Abuse Reports & Moderation"
            description="Review incident reports, moderation actions, and account restrictions."
            actionLabel="Open Moderation Feed"
            theme={CARD_THEMES.rose}
          />
        </div>
      </main>

      {/* Footer */}
      <footer className="p-4 sm:p-6 border-t border-white/10 text-center text-xs text-gray-500">
        RoseSparke Administrative Command Center • Complete Platform Management System
      </footer>
    </div>
  );
}
