import React from "react";
import { ShieldAlert } from "lucide-react";

export default function ReportsEmptyState({
  isLoading = false,
  hasActiveFilters = false,
  onClearFilters = null,
}) {
  if (isLoading) {
    return (
      <div className="p-12 rounded-3xl bg-[#0b0b1a]/60 border border-white/10 text-center space-y-3">
        <div className="w-8 h-8 mx-auto border-2 border-rose-500/30 border-t-rose-400 rounded-full animate-spin" />
        <p className="text-xs font-semibold text-gray-300">
          Loading moderation reports...
        </p>
      </div>
    );
  }

  return (
    <div className="p-12 rounded-3xl bg-[#0b0b1a]/60 border border-white/10 text-center space-y-3">
      <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-gray-500">
        <ShieldAlert className="w-7 h-7" />
      </div>
      <h3 className="text-base font-bold text-white">No Incident Reports Found</h3>
      <p className="text-xs text-gray-400 max-w-sm mx-auto">
        {hasActiveFilters
          ? "No abuse reports matched your current search or filter criteria."
          : "No abuse reports have been filed yet."}
      </p>
      {hasActiveFilters && typeof onClearFilters === "function" && (
        <button
          type="button"
          onClick={onClearFilters}
          className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-rose-300 text-xs font-bold cursor-pointer"
        >
          Clear Filters
        </button>
      )}
    </div>
  );
}
