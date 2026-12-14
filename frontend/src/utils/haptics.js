// Safe feature-detected Haptic feedback utility for mobile interactions
import { isHapticsEnabled } from "./userPreferences";

export function triggerHaptic(pattern = 10) {
  try {
    if (!isHapticsEnabled()) return;
    if (
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      "vibrate" in navigator &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Graceful fallback for non-vibrating devices/browsers
  }
}
