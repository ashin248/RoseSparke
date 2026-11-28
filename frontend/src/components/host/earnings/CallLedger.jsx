
/**
 * RoseSparke Call Ledger Component
 *
 * Features:
 * - Call history
 * - All, Video, Audio filters
 * - Caller search
 * - Caller metadata and duration
 * - Earnings and call status
 */

import React from "react";
import { PhoneCall, Video, Search } from "lucide-react";

import { triggerHaptic } from "../../../utils/haptics";
import { DEFAULT_APP_AVATAR } from "../../../utils/imageUpload";

const FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
];

const STATUS_CONFIG = {
  blocked: {
    label: "Blocked",
    className:
      "bg-rose-500/20 border-rose-500/40 text-rose-300",
  },
  reported: {
    label: "Reported",
    className:
      "bg-rose-500/20 border-rose-500/40 text-rose-300",
  },
  missed: {
    label: "Missed",
    className:
      "bg-amber-500/20 border-amber-500/40 text-amber-300",
  },
  declined: {
    label: "Declined",
    className:
      "bg-zinc-800 border-zinc-700 text-zinc-400",
  },
};

function formatEarnings(value) {
  const amount = Number(value);

  return Number.isFinite(amount) && amount >= 0
    ? amount.toFixed(2)
    : "0.00";
}

function getCallType(type) {
  const normalizedType = String(type || "").toLowerCase();

  return normalizedType === "video" ? "video" : "audio";
}

function CallStatus({ status }) {
  const config = STATUS_CONFIG[String(status || "").toLowerCase()];

  if (!config) {
    return null;
  }

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold ${config.className}`}
    >
      {config.label}
    </span>
  );
}

export function CallLedger({
  callLedger = [],
  ledgerFilter = "all",
  setLedgerFilter,
  searchCaller = "",
  setSearchCaller,
}) {
  const calls = Array.isArray(callLedger) ? callLedger : [];

  const normalizedFilter = ["all", "video", "audio"].includes(
    ledgerFilter
  )
    ? ledgerFilter
    : "all";

  const normalizedSearch = String(searchCaller || "")
    .trim()
    .toLowerCase();

  const filteredCalls = calls.filter((call) => {
    if (!call || typeof call !== "object") {
      return false;
    }

    const callType = getCallType(call.type);
    const callerName = String(call.callerName || "").toLowerCase();

    const matchesFilter =
      normalizedFilter === "all" ||
      callType === normalizedFilter;

    const matchesSearch =
      !normalizedSearch || callerName.includes(normalizedSearch);

    return matchesFilter && matchesSearch;
  });

  const handleFilterChange = (filter) => {
    if (typeof setLedgerFilter !== "function") {
      return;
    }

    triggerHaptic(10);
    setLedgerFilter(filter);
  };

  const handleSearchChange = (event) => {
    setSearchCaller?.(event.target.value);
  };

  return (
    <div className="space-y-3 pt-1">
      {/* Title and Filter Pills */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-black text-white tracking-tight">
          Call History
        </h2>

        <div
          className="flex items-center gap-1 p-1 rounded-full bg-[#121124] border border-white/10 text-xs"
          role="group"
          aria-label="Filter call history"
        >
          {FILTER_OPTIONS.map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => handleFilterChange(pill.id)}
              aria-pressed={normalizedFilter === pill.id}
              disabled={typeof setLedgerFilter !== "function"}
              className={`px-3 py-1 rounded-full font-bold text-xs transition-all ${
                normalizedFilter === pill.id
                  ? "bg-[#7c1cf5] text-white shadow-md shadow-purple-950/50"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Search Bar */}
      {typeof setSearchCaller === "function" && (
        <div className="relative">
          <Search
            className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />

          <input
            type="text"
            placeholder="Search by caller name..."
            value={searchCaller}
            onChange={handleSearchChange}
            aria-label="Search calls by caller name"
            className="w-full bg-[#0c0d1c] border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500/50"
          />
        </div>
      )}

      {/* Call History List */}
      <div className="space-y-2">
        {filteredCalls.length === 0 ? (
          <div className="py-8 text-center border border-dashed border-white/10 rounded-2xl text-gray-400 text-xs">
            {calls.length === 0
              ? "No calls recorded yet."
              : "No matching calls found."}
          </div>
        ) : (
          filteredCalls.map((call) => {
            const callType = getCallType(call.type);
            const callerName = call.callerName || "Unknown Caller";
            const callStatus = String(call.status || "").toLowerCase();
            const statusConfig = STATUS_CONFIG[callStatus];

            return (
              <div
                key={call.id}
                className="p-3 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center justify-between gap-3 shadow-md hover:border-purple-500/30 transition-all"
              >
                {/* Caller Information */}
                <div className="flex items-center gap-3 min-w-0">
                  {call.callerAvatar ? (
                    <img
                      src={call.callerAvatar}
                      alt={`${callerName}'s avatar`}
                      loading="lazy"
                      className="w-11 h-11 rounded-full object-cover ring-1 ring-white/15 shrink-0"
                      onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = DEFAULT_APP_AVATAR;
                      }}
                    />
                  ) : (
                    <div
                      className="w-11 h-11 rounded-full bg-purple-950/80 border border-purple-500/30 ring-1 ring-white/15 shrink-0 flex items-center justify-center text-purple-300 font-bold text-sm"
                      aria-hidden="true"
                    >
                      {String(callerName).charAt(0).toUpperCase() || "U"}
                    </div>
                  )}

                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-white truncate">
                      {callerName}
                    </h4>

                    <div className="flex items-center gap-1.5 text-xs text-gray-400 mt-0.5 truncate">
                      {callType === "video" ? (
                        <span className="inline-flex items-center gap-1 text-fuchsia-400 font-semibold">
                          <Video
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          <span>Video</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-cyan-400 font-semibold">
                          <PhoneCall
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          <span>Audio</span>
                        </span>
                      )}

                      <span className="text-white/30">•</span>

                      <span className="text-gray-300 font-mono text-xs">
                        {call.duration || "--:--"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Earnings and Status */}
                <div className="text-right shrink-0">
                  {statusConfig ? (
                    <CallStatus status={callStatus} />
                  ) : (
                    <div className="space-y-0.5">
                      <span className="text-emerald-400 font-black text-sm font-mono block">
                        +₹{formatEarnings(call.earnings)}
                      </span>

                      <span className="text-[10px] text-gray-500 font-mono block">
                        {call.time || ""}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export default CallLedger;
