
/**
 * RoseSparke Host Stats Component
 *
 * Displays:
 * - Today's Earnings
 * - Lifetime Earnings
 * - Today's Talk Time
 * - Today's Completed Calls
 */

import React from "react";

const formatCurrency = (value) => {
  const normalized =
    typeof value === "string" ? value.replace(/,/g, "").trim() : value;
  const amount = Number(normalized);

  return (Number.isFinite(amount) ? amount : 0).toLocaleString(
    "en-IN",
    {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }
  );
};

const formatCount = (value) => {
  const count = Number(value);

  return Number.isFinite(count)
    ? Math.max(0, Math.floor(count)).toLocaleString("en-IN")
    : "0";
};

export function HostStats({
  formattedTodayEarnings = "0.00",
  lifetimeEarnings = 0,
  todayTalktimeMinutes = 0,
  todayCallsCount = 0,
}) {
  const todayEarnings = formatCurrency(formattedTodayEarnings);
  const totalEarnings = formatCurrency(lifetimeEarnings);
  const talkTime = formatCount(todayTalktimeMinutes);
  const completedCalls = formatCount(todayCallsCount);

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">

      {/* Card 1: Today's Earnings */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-[#062117] border border-emerald-500/80 shadow-[0_4px_20px_rgba(16,185,129,0.15)] flex flex-col justify-between">
        <span className="text-emerald-400 font-bold text-xs">
          Today's Earnings
        </span>

        <div className="text-2xl sm:text-3xl font-black text-white tracking-tight my-1 truncate">
          ₹{todayEarnings}
        </div>

        <span className="text-gray-400 text-xs font-medium">
          Today's Net Share
        </span>
      </div>

      {/* Card 2: Lifetime Earnings */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-[#2b1b06] border border-amber-500/80 shadow-[0_4px_20px_rgba(245,158,11,0.15)] flex flex-col justify-between">
        <span className="text-amber-400 font-bold text-xs">
          Total Earnings
        </span>

        <div className="text-2xl sm:text-3xl font-black text-white tracking-tight my-1 truncate">
          ₹{totalEarnings}
        </div>

        <span className="text-amber-400 text-xs font-semibold">
          Lifetime
        </span>
      </div>

      {/* Card 3: Today's Talk Time */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-[#071f3b] border border-sky-500/80 shadow-[0_4px_20px_rgba(14,165,233,0.15)] flex flex-col justify-between">
        <span className="text-sky-400 font-bold text-xs">
          Today's Talk Time
        </span>

        <div className="text-2xl sm:text-3xl font-black text-white tracking-tight my-1 truncate">
          {talkTime} mins
        </div>

        <span className="text-gray-400 text-xs font-medium">
          Today's Duration
        </span>
      </div>

      {/* Card 4: Today's Completed Calls */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-[#2b0c30] border border-pink-500/80 shadow-[0_4px_20px_rgba(236,72,153,0.15)] flex flex-col justify-between">
        <span className="text-pink-400 font-bold text-xs">
          Today's Calls
        </span>

        <div className="text-2xl sm:text-3xl font-black text-white tracking-tight my-1 truncate">
          {completedCalls} Calls
        </div>

        <span className="text-pink-400 text-xs font-semibold">
          Completed
        </span>
      </div>

    </div>
  );
}

export default HostStats;
