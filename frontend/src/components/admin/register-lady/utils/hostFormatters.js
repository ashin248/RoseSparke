import { Clock, Calendar, ShieldCheck } from "lucide-react";

// Languages list aligned across all portals
export const LANGUAGES_LIST = [
  "Malayalam",
  "English",
  "Hindi",
  "Tamil",
  "Kannada",
  "Telugu",
  "Marathi",
  "Bengali",
  "Gujarati",
  "Punjabi",
  "Urdu",
];

// Validity options matching UI design
export const VALIDITY_OPTIONS = [
  {
    id: "24h",
    label: "Valid for 24 Hours",
    icon: Clock,
    subBadge: "RECOMMENDED",
    isRecommended: true,
  },
  {
    id: "48h",
    label: "Valid for 48 Hours",
    icon: Clock,
    subBadge: "EXTENDED",
  },
  {
    id: "7d",
    label: "Valid for 7 Days",
    icon: Calendar,
    subBadge: "EXTENDED",
  },
  {
    id: "onetime",
    label: "One-Time Use",
    icon: ShieldCheck,
    subBadge: "HIGH SECURITY",
  },
];

// Helper to format friendly date/time with IST
export function formatDateTime(timestamp) {
  if (!timestamp) return { date: "—", time: "—" };
  const numericTs = Number(timestamp);
  const d = Number.isFinite(numericTs) ? new Date(numericTs) : new Date(timestamp);
  if (Number.isNaN(d.getTime())) return { date: "—", time: "—" };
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

// Cryptographically secure unbiased 6-digit PIN generator using Web Crypto API
export function generateSecurePin() {
  if (typeof crypto === "undefined" || !crypto.getRandomValues) {
    throw new Error("Secure random number generator unavailable in this browser.");
  }
  const range = 900000;
  const maxUnbiased = Math.floor(0x100000000 / range) * range;
  const buffer = new Uint32Array(1);
  let value;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= maxUnbiased);
  return String(100000 + (value % range));
}

// Safe app origin resolver without hardcoded localhost in production
export function getSafeAppOrigin() {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "";
}

export function buildInviteUrl(token) {
  const encoded = encodeURIComponent(String(token || ""));
  const origin = getSafeAppOrigin();
  return origin
    ? `${origin}/host/join?invite=${encoded}`
    : `/host/join?invite=${encoded}`;
}

// Robust clipboard copy with fallback for webviews and non-HTTPS contexts
export async function copyToClipboardSafe(text) {
  if (!text) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Proceed to execCommand fallback
  }

  try {
    if (typeof document !== "undefined") {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.left = "-999999px";
      textarea.style.top = "-999999px";
      textarea.setAttribute("readonly", "");
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const successful = document.execCommand("copy");
      document.body.removeChild(textarea);
      return Boolean(successful);
    }
  } catch {
    return false;
  }
  return false;
}
