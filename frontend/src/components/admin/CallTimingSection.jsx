import React, { useState } from "react";
import {
  Clock,
  IndianRupee,
  ChevronDown,
  ChevronUp,
  Phone,
  Video,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";

export default function CallTimingSection() {
  const { callTimingTable, hourlyRevenueSplitTable } = useRoseSparkeStore();
  const [activeTab, setActiveTab] = useState("callTime");
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <div className="rounded-3xl bg-[#0b0c16] border border-white/10 shadow-xl overflow-hidden text-white transition-all duration-300">
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="w-full text-left px-4 py-3.5 flex items-center justify-between cursor-pointer bg-gradient-to-r from-purple-950/40 via-indigo-950/40 to-pink-950/40 hover:bg-white/[0.04] transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300">
            <Clock className="w-4 h-4" />
          </div>

          <div>
            <h3 className="text-sm font-black tracking-tight text-white">
              Call Timing & Pricing Rates
            </h3>
            <p className="text-[10px] text-zinc-400">
              Call pricing and revenue distribution
            </p>
          </div>
        </div>

        <span
          aria-hidden="true"
          className="w-7 h-7 rounded-full bg-white/5 flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
        >
          {isExpanded ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </span>
      </button>

      {isExpanded && (
        <div className="p-3.5 space-y-3.5">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-black/50 border border-white/10 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab("callTime")}
              className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "callTime"
                  ? "bg-gradient-to-r from-pink-600 to-purple-600 text-white shadow-md shadow-pink-900/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Recharge Packs & Call Duration</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("revenueSplit")}
              className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "revenueSplit"
                  ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-900/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5 shrink-0" />
              <span>Revenue Split</span>
            </button>
          </div>

          {activeTab === "callTime" && (
            <div className="space-y-2.5">
              {Array.isArray(callTimingTable) && callTimingTable.length > 0 ? (
                <div className="overflow-x-auto rounded-2xl border border-white/10 bg-black/30">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/10 bg-white/[0.04] text-[11px] font-black text-zinc-300">
                        <th className="py-2.5 px-3">Recharge Price</th>
                        <th className="py-2.5 px-2.5">Coins</th>
                        <th className="py-2.5 px-2.5 text-pink-300">
                          <span className="flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            Audio Duration
                          </span>
                        </th>
                        <th className="py-2.5 px-3 text-cyan-300">
                          <span className="flex items-center gap-1">
                            <Video className="w-3 h-3" />
                            Video Duration
                          </span>
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-white/5 text-[11px]">
                      {callTimingTable.map((row, index) => (
                        <tr
                          key={row.price}
                          className={`transition-colors hover:bg-white/[0.03] ${
                            index % 2 === 0
                              ? "bg-transparent"
                              : "bg-white/[0.01]"
                          }`}
                        >
                          <td className="py-2 px-3 font-extrabold text-white">
                            {row.price}
                          </td>
                          <td className="py-2 px-2.5 text-amber-300 font-mono font-semibold">
                            {row.coins}
                          </td>
                          <td className="py-2 px-2.5 text-pink-200">
                            {row.audio}
                          </td>
                          <td className="py-2 px-3 text-cyan-200">
                            {row.video}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/10 bg-black/30 py-6 text-center text-xs text-zinc-400">
                  Pricing table is currently unavailable.
                </div>
              )}
            </div>
          )}

          {activeTab === "revenueSplit" && (
            <div className="space-y-2.5">
              {Array.isArray(hourlyRevenueSplitTable) && hourlyRevenueSplitTable.length > 0 ? (
                <div className="overflow-x-auto rounded-2xl border border-white/10 bg-black/30">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/10 bg-white/[0.04] text-[11px] font-black text-zinc-300">
                        <th className="py-2.5 px-3">
                          Beneficiary / Distribution
                        </th>
                        <th className="py-2.5 px-3 text-right text-pink-300">
                          Audio (₹/hr)
                        </th>
                        <th className="py-2.5 px-3 text-right text-cyan-300">
                          Video (₹/hr)
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-white/5 text-[11px]">
                      {hourlyRevenueSplitTable.map((row) => (
                        <tr
                          key={row.beneficiary}
                          className={`transition-colors ${
                            row.isTotal
                              ? "bg-emerald-500/15 font-black text-emerald-300 border-t-2 border-emerald-500/40"
                              : "hover:bg-white/[0.03]"
                          }`}
                        >
                          <td className="py-2.5 px-3 font-medium text-white">
                            {row.beneficiary}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-pink-200">
                            {row.audioAmount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-cyan-200">
                            {row.videoAmount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/10 bg-black/30 py-6 text-center text-xs text-zinc-400">
                  Revenue split breakdown is currently unavailable.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
