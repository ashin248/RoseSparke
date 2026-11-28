import React from "react";
import { Search, List, Grid } from "lucide-react";
import { triggerHaptic } from "../../../../utils/haptics";

export default function ReportsSearch({
  searchTerm,
  setSearchTerm,
  viewMode,
  setViewMode,
}) {
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
      {/* Search Input */}
      <div className="relative flex-1">
        <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Search by User Nickname, ID, Phone, Host, or Violation..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#05050f] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-rose-400 transition-colors"
        />
        {searchTerm && (
          <button
            type="button"
            onClick={() => setSearchTerm("")}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white text-xs cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>

      {/* View Mode Switcher */}
      <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#05050f] border border-white/10 self-start md:self-auto shrink-0">
        <button
          type="button"
          onClick={() => {
            setViewMode("table");
            triggerHaptic(10);
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            viewMode === "table"
              ? "bg-rose-600 text-white shadow-md shadow-rose-950/40"
              : "text-gray-400 hover:text-white"
          }`}
        >
          <List className="w-3.5 h-3.5" />
          <span>Table</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setViewMode("cards");
            triggerHaptic(10);
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            viewMode === "cards"
              ? "bg-rose-600 text-white shadow-md shadow-rose-950/40"
              : "text-gray-400 hover:text-white"
          }`}
        >
          <Grid className="w-3.5 h-3.5" />
          <span>Cards</span>
        </button>
      </div>
    </div>
  );
}
