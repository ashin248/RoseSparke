/**
 * RoseSparke Admin Reports Formatting Utilities
 */

// Violation reason tag styling
export function getReasonTagBadgeClass(reasonTag) {
  switch (reasonTag) {
    case "Nudity":
      return "bg-rose-500/20 text-rose-300 border border-rose-500/40";
    case "Sexual Talking":
      return "bg-pink-500/20 text-pink-300 border border-pink-500/40";
    case "Abusive Language":
      return "bg-amber-500/20 text-amber-300 border border-amber-500/40";
    case "Underage Caller":
      return "bg-purple-500/20 text-purple-300 border border-purple-500/40";
    case "Fraud":
      return "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40";
    default:
      return "bg-blue-500/20 text-blue-300 border border-blue-500/40";
  }
}

// Format friendly date and time
export function formatReportDateTime(timestamp) {
  if (!timestamp) return { date: "—", time: "—" };
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) {
    return { date: String(timestamp), time: "" };
  }
  const dateStr = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const timeStr =
    d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }) + " IST";
  return { date: dateStr, time: timeStr };
}
