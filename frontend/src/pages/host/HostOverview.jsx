/**
 * RoseSparke Host Overview View
 * Embedded financial overview inside HostDashboard displaying metric cards,
 * quick wallet actions, destination bank/UPI details, and recent call history.
 */

import React from "react";
import { Link } from "react-router-dom";
import { Phone, ArrowRight, Clock, Building2, User, ShieldAlert, Settings } from "lucide-react";
import HostStats from "../../components/host/dashboard/HostStats";
import HostQuickActions from "../../components/host/dashboard/HostQuickActions";
import CallLedger from "../../components/host/earnings/CallLedger";

export function HostOverview({
  formattedTodayEarnings = "0.00",
  lifetimeEarnings = 0,
  todayTalktimeMinutes = 0,
  todayCallsCount = 0,
  activeHost,
  activePayoutRequest,
  payoutHistory = [],
  payoutMinAmount = 300,
  onOpenWithdrawModal,
  onOpenEditPayoutModal,
  onOpenChangePinModal,
  callLedger = [],
  ledgerFilter = "all",
  setLedgerFilter,
  searchCaller = "",
  setSearchCaller,
  onSwitchSection,
}) {
  return (
    <div className="w-full space-y-3.5">
      {/* Title Row */}
      <div className="flex items-center justify-between pt-1">
        <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
          Financial Overview
        </h1>
        {onSwitchSection && (
          <button
            type="button"
            onClick={() => onSwitchSection("calls")}
            className="py-1.5 px-3.5 rounded-full bg-[#34115b] hover:bg-[#46177b] border border-purple-500/40 text-purple-200 font-bold text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5 text-purple-300" />
            <span>Calls</span>
            <ArrowRight className="w-3.5 h-3.5 text-purple-300" />
          </button>
        )}
      </div>

      {/* 2x2 Metric Cards */}
      <HostStats
        formattedTodayEarnings={formattedTodayEarnings}
        lifetimeEarnings={lifetimeEarnings}
        todayTalktimeMinutes={todayTalktimeMinutes}
        todayCallsCount={todayCallsCount}
      />

      {/* Available Balance & Quick Actions */}
      <HostQuickActions
        activeHost={activeHost}
        activePayoutRequest={activePayoutRequest}
        payoutHistory={payoutHistory}
        payoutMinAmount={payoutMinAmount}
        onOpenWithdrawModal={onOpenWithdrawModal}
        onOpenEditPayoutModal={onOpenEditPayoutModal}
        onOpenChangePinModal={onOpenChangePinModal}
      />

      {/* Quick Navigation Links to Dedicated Pages */}
      <div className="grid grid-cols-5 gap-1.5">
        {[
          { to: "/host/history", label: "History", icon: Clock, color: "text-purple-400" },
          { to: "/host/payouts", label: "Payouts", icon: Building2, color: "text-orange-400" },
          { to: "/host/profile", label: "Profile", icon: User, color: "text-fuchsia-400" },
          { to: "/host/safety", label: "Safety", icon: ShieldAlert, color: "text-rose-400" },
          { to: "/host/settings", label: "Settings", icon: Settings, color: "text-cyan-400" },
        ].map((item) => {
          const NavIcon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-white/10 bg-[#0b0d1f] py-2 px-1 text-[10px] font-bold text-gray-300 transition-all hover:border-purple-500/40 hover:text-white active:scale-95"
            >
              <NavIcon className={`h-3.5 w-3.5 ${item.color}`} />
              <span className="truncate max-w-full">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Call History Section */}
      <CallLedger
        callLedger={callLedger}
        ledgerFilter={ledgerFilter}
        setLedgerFilter={setLedgerFilter}
        searchCaller={searchCaller}
        setSearchCaller={setSearchCaller}
      />
    </div>
  );
}

export default HostOverview;
