/**
 * RoseSparke Admin Reports Formatting Utilities
 */

// Violation reason tag styling
export function getReasonTagBadgeClass(reasonTag) {
  const normalized = String(reasonTag || "").toLowerCase();
  if (normalized.includes("nudity")) {
    return "bg-rose-500/20 text-rose-300 border border-rose-500/40";
  }
  if (normalized.includes("sexual")) {
    return "bg-pink-500/20 text-pink-300 border border-pink-500/40";
  }
  if (normalized.includes("abusive") || normalized.includes("harassment")) {
    return "bg-amber-500/20 text-amber-300 border border-amber-500/40";
  }
  if (normalized.includes("underage")) {
    return "bg-purple-500/20 text-purple-300 border border-purple-500/40";
  }
  if (normalized.includes("fraud") || normalized.includes("scam")) {
    return "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40";
  }
  return "bg-blue-500/20 text-blue-300 border border-blue-500/40";
}

// Identify public statutory grievances filed via /grievance
export function isPublicGrievance(report) {
  return Boolean(report?.isGrievance || report?.source === "grievance");
}

// Compute consistent effective moderation status across stats, filters, rows, cards, and modals
export function getEffectiveReportStatus(report, client = null) {
  const rawStatus = String(report?.status || "").toLowerCase();
  const isDismissed = rawStatus === "dismissed";
  const isBanned = !isDismissed && (rawStatus === "banned" || Boolean(client?.isBanned));
  const isFrozen = !isDismissed && (rawStatus === "frozen" || Boolean(client?.isWalletFrozen));
  const isWarned = rawStatus === "warned";
  const isResolved = rawStatus === "resolved";
  const isPending = rawStatus === "pending" && !isBanned && !isFrozen;

  return {
    rawStatus,
    isBanned,
    isFrozen,
    isWarned,
    isResolved,
    isDismissed,
    isPending,
  };
}

// Safely format call duration without producing "00:00 mins" or "undefined mins"
export function formatReportDuration(rawDuration) {
  if (rawDuration == null) return "—";
  const str = String(rawDuration).trim();
  if (!str) return "—";
  if (str.includes(":") || /min|sec|hr/i.test(str)) {
    return str;
  }
  const num = Number(str);
  if (Number.isFinite(num)) {
    return `${num} ${num === 1 ? "min" : "mins"}`;
  }
  return str;
}

// Guard timestamps against Invalid Date
export function formatSafeDateTime(value, fallback = "N/A") {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString();
}
