import React from "react";
import { Shield, Ban, Coins } from "lucide-react";

export default function ReportsStats({
  totalCount,
  pendingCount,
  bannedCount,
  frozenCount,
  statusFilter,
  onSelectFilter,
}) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* Card 1: Total Reports */}
      <button
        type="button"
        onClick={() => onSelectFilter("all")}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
          statusFilter === "all"
            ? "bg-rose-950/40 border-rose-500/50 text-rose-300 shadow-sm"
            : "bg-[#0c0c1d]/90 border-white/10 text-gray-300 hover:border-white/20"
        }`}
      >
        <Shield className="w-3.5 h-3.5 text-rose-400 shrink-0" />
        <span className="text-gray-300 font-medium">All Reports:</span>
        <span className="font-mono font-bold text-white text-sm">{totalCount}</span>
      </button>

      {/* Card 2: Urgent Pending Review */}
      <button
        type="button"
        onClick={() => onSelectFilter("pending")}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
          statusFilter === "pending"
            ? "bg-rose-950/60 border-rose-500 text-rose-300 shadow-sm shadow-rose-950/50"
            : "bg-[#0c0c1d]/90 border-white/10 text-gray-300 hover:border-white/20"
        }`}
      >
        <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0 animate-ping" />
        <span className="text-rose-300 font-medium">Urgent Pending Review:</span>
        <span className="font-mono font-bold text-rose-400 text-sm">{pendingCount}</span>
      </button>

      {/* Card 3: Permanently Banned */}
      <button
        type="button"
        onClick={() => onSelectFilter("banned")}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
          statusFilter === "banned"
            ? "bg-rose-950/40 border-rose-500/50 text-rose-300 shadow-sm"
            : "bg-[#0c0c1d]/90 border-white/10 text-gray-300 hover:border-white/20"
        }`}
      >
        <Ban className="w-3.5 h-3.5 text-rose-400 shrink-0" />
        <span className="text-pink-300 font-medium">Permanently Banned:</span>
        <span className="font-mono font-bold text-rose-400 text-sm">{bannedCount}</span>
      </button>

      {/* Card 4: Frozen Wallets */}
      <button
        type="button"
        onClick={() => onSelectFilter("frozen")}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
          statusFilter === "frozen"
            ? "bg-cyan-950/40 border-cyan-500/50 text-cyan-300 shadow-sm"
            : "bg-[#0c0c1d]/90 border-white/10 text-gray-300 hover:border-white/20"
        }`}
      >
        <Coins className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span className="text-cyan-300 font-medium">Frozen Wallets:</span>
        <span className="font-mono font-bold text-cyan-300 text-sm">{frozenCount}</span>
      </button>
    </div>
  );
}
