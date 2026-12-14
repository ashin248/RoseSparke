import React from "react";
import HistoryCard from "./HistoryCard";
import { sortHistoryItems } from "../config/packages";

/**
 * History Section:
 * Strictly sorted by:
 * 1. Available / Connected calls at the top
 * 2. Line Busy below that
 * 3. Offline people at the bottom
 *
 * For previously called people with clear options to call again (Audio + Video).
 */
export default function HistorySection({
  items = [],
  onVoiceCall,
  onVideoCall,
  onSelectItem,
  showToast,
}) {
  const sortedItems = sortHistoryItems(items);

  // Deduplicate hosts by hostId so repeated call records to the same host are counted once
  const uniqueHostMap = new Map();
  sortedItems.forEach((item, idx) => {
    const hostKey = String(item?.hostId || item?.id || item?._id || `row_${idx}`);
    if (!uniqueHostMap.has(hostKey)) {
      uniqueHostMap.set(hostKey, item);
    }
  });
  const uniqueHosts = Array.from(uniqueHostMap.values());

  const availableCount = uniqueHosts.filter(
    (i) => Boolean(i.isOnline ?? i.online) && !i.isBusy
  ).length;
  const busyCount = uniqueHosts.filter(
    (i) => Boolean(i.isOnline ?? i.online) && Boolean(i.isBusy)
  ).length;
  const offlineCount = uniqueHosts.filter((i) => !(i.isOnline ?? i.online)).length;

  return (
    <div className="w-full space-y-3">
      {/* Quick Status Summary Pill Bar */}
      <div className="flex items-center justify-between px-1 text-xs text-gray-400">
        <span>Recent Calls ({sortedItems.length})</span>
        {sortedItems.length > 0 && (
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-emerald-400">{availableCount} Available</span>
            <span>·</span>
            <span className="text-amber-400">{busyCount} Busy</span>
            <span>·</span>
            <span className="text-gray-400">{offlineCount} Offline</span>
          </div>
        )}
      </div>

      {/* Sorted List */}
      <div className="space-y-2.5">
        {sortedItems.length === 0 ? (
          <div className="py-16 text-center text-gray-400 text-xs px-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2">
            <p className="font-semibold text-gray-300 text-sm">No recent calls yet</p>
            <p className="text-gray-500 text-[11px]">When you connect with hosts from Discover, your call history will appear here.</p>
          </div>
        ) : (
          sortedItems.map((item, idx) => (
            <HistoryCard
              key={item.callId || item._id || `${item.id}_${idx}`}
              item={item}
              onVoiceCall={onVoiceCall}
              onVideoCall={onVideoCall}
              onSelectItem={onSelectItem}
              showToast={showToast}
            />
          ))
        )}
      </div>
    </div>
  );
}
