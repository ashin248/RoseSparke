import React from "react";
import { triggerHaptic } from "../../../../utils/haptics";

export default function ReportsFilters({
  totalCount,
  pendingCount,
  bannedCount,
  frozenCount,
  resolvedCount,
  dismissedCount = 0,
  grievanceCount = 0,
  statusFilter,
  setStatusFilter,
  reasonFilter,
  setReasonFilter,
}) {
  const statusTabs = [
    { key: "all", label: `All Reports (${totalCount})` },
    {
      key: "pending",
      label: `🚨 Pending (${pendingCount})`,
      alert: pendingCount > 0,
    },
    { key: "grievance", label: `⚖️ Grievances (${grievanceCount})` },
    { key: "banned", label: `🚫 Banned (${bannedCount})` },
    { key: "frozen", label: `🧊 Frozen (${frozenCount})` },
    { key: "resolved", label: `✓ Resolved (${resolvedCount})` },
    { key: "dismissed", label: `✕ Dismissed (${dismissedCount})` },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/5">
      {/* Status Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {statusTabs.map((tab) => {
          const isActive = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key);
                triggerHaptic(10);
              }}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                isActive
                  ? "bg-white/15 text-white border border-white/25 shadow-sm"
                  : tab.alert
                  ? "bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25"
                  : "bg-transparent text-gray-400 hover:text-white border border-transparent hover:border-white/10"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Reason Tag Dropdown / Selector */}
      <div className="flex items-center gap-2 text-xs">
        <span className="text-gray-400 text-[11px] uppercase tracking-wider font-semibold">
          Category:
        </span>
        <select
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-xl bg-[#05050f] border border-white/10 text-xs text-white focus:outline-none focus:border-rose-400 cursor-pointer"
        >
          <option value="all">All Violations</option>
          <option value="Nudity">Nudity / Indecency</option>
          <option value="Sexual">Sexual / Explicit Conduct</option>
          <option value="Abusive">Verbal Abuse / Harassment</option>
          <option value="Underage">Underage Caller</option>
          <option value="Fraud">Fraud / Violation</option>
          <option value="Other">Other</option>
        </select>
      </div>
    </div>
  );
}
