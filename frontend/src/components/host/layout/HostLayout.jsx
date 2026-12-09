
import React from "react";
import { ShieldCheck, UserX } from "lucide-react";

/**
 * RoseSparke Host Layout Component
 *
 * Main workstation frame containing:
 * - Ambient background effects
 * - Hidden remote audio receiver
 * - Feedback notifications
 * - Header and footer slots
 * - Scrollable workstation content
 */
export function HostLayout({
  children,
  header,
  footer,
  remoteAudioRef,
  reportSuccessToast,
  blockSuccessToast,
  availabilityFeedback,
  activeSection = "calls",
}) {
  const feedbackType = availabilityFeedback?.type;

  const feedbackStyles = {
    online:
      "bg-emerald-950/90 border-emerald-500/50 text-emerald-200",
    offline:
      "bg-zinc-900/95 border-zinc-700/60 text-zinc-300",
    missed:
      "bg-amber-950/95 border-amber-500/60 text-amber-200",
    declined:
      "bg-zinc-900/95 border-zinc-600/70 text-zinc-200",
    reported:
      "bg-rose-950/95 border-rose-500/70 text-rose-200",
  };

  const availabilityToastStyle =
    feedbackStyles[feedbackType] ||
    "bg-purple-950/90 border-purple-500/50 text-purple-200";

  const hasAnyToast = Boolean(
    reportSuccessToast || blockSuccessToast || availabilityFeedback?.message
  );

  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#070712] font-sans text-white selection:bg-pink-500 selection:text-white">
      {/* Hidden remote audio receiver */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        className="hidden"
        aria-hidden="true"
      />

      {/* Background ambient glows */}
      <div className="pointer-events-none absolute left-[-10%] top-[-10%] h-[240px] w-[240px] rounded-full bg-violet-600/10 blur-[90px]" />

      <div className="pointer-events-none absolute bottom-[-10%] right-[-10%] h-[240px] w-[240px] rounded-full bg-pink-600/12 blur-[90px]" />

      {/* Header slot */}
      {header}

      {/* Stacked Notifications Container (prevents overlapping banners) */}
      {hasAnyToast && (
        <div className="pointer-events-none fixed inset-x-4 top-14 z-50 mx-auto flex max-w-sm flex-col items-center gap-2">
          {reportSuccessToast && (
            <div
              role="status"
              className="flex w-full items-center gap-2 rounded-2xl border border-emerald-500/50 bg-emerald-950/95 p-2.5 text-xs text-emerald-200 shadow-2xl"
            >
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <span>User reported to Admin for safety review.</span>
            </div>
          )}

          {blockSuccessToast && (
            <div
              role="status"
              className="flex w-full items-center gap-2.5 rounded-2xl border border-rose-500/70 bg-rose-950/95 p-3 text-xs text-rose-200 shadow-[0_12px_35px_rgba(244,63,94,0.5)]"
            >
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-rose-500/50 bg-rose-500/20 text-rose-400">
                <UserX
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                />
              </div>
              <div className="flex-1 font-bold">
                Caller has been blocked and reported.
              </div>
            </div>
          )}

          {availabilityFeedback?.message && (
            <div
              role="status"
              className={`flex w-full items-center gap-2 rounded-2xl border p-2.5 text-xs shadow-xl ${availabilityToastStyle}`}
            >
              <span>{availabilityFeedback.message}</span>
            </div>
          )}
        </div>
      )}

      {/* Scrollable workstation content */}
      <main
        className={`relative z-10 flex min-h-0 w-full flex-1 flex-col ${
          activeSection === "about"
            ? "overflow-y-auto px-3.5 py-2.5 pb-4"
            : "overflow-hidden p-1.5 sm:p-2"
        }`}
      >
        {children}
      </main>

      {/* Footer slot */}
      {footer}
    </div>
  );
}

export default HostLayout;
