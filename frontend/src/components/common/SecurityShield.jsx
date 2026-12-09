
import React from "react";
import { ShieldAlert, Lock, EyeOff } from "lucide-react";
import { useScreenProtection } from "../../hooks/useScreenProtection";

/**
 * RoseSparke Global Security & Privacy Shield
 *
 * Displays a privacy overlay whenever the screen protection
 * hook detects a protected state.
 *
 * Note: Browser-based protection cannot guarantee prevention
 * of screenshots or external screen recording.
 */

export default function SecurityShield({ children }) {
  const { isProtected, protectionReason } = useScreenProtection();

  return (
    <>
      {/* Protected application content */}
      <div
        className={`w-full h-full transition-all duration-200 ${
          isProtected
            ? "blur-3xl opacity-0 pointer-events-none select-none"
            : ""
        }`}
        aria-hidden={isProtected}
      >
        {children}
      </div>

      {/* Privacy protection overlay (renders above active call portals) */}
      {isProtected && (
        <div
          className="fixed inset-0 z-[2147483647] bg-[#030308]/98 backdrop-blur-3xl flex flex-col items-center justify-center p-6 text-center select-none"
          style={{
            WebkitUserSelect: "none",
            userSelect: "none",
          }}
          role="alert"
          aria-live="assertive"
        >
          {/* Security Icon */}
          <div className="relative mb-6">
            <div className="w-24 h-24 rounded-full bg-violet-600/20 border border-violet-500/40 flex items-center justify-center animate-pulse">
              <ShieldAlert className="w-12 h-12 text-violet-400" />
            </div>

            <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-red-500/20 border border-red-500/50 flex items-center justify-center">
              <Lock className="w-4 h-4 text-red-400" />
            </div>
          </div>

          {/* Heading */}
          <h2 className="text-xl sm:text-2xl font-bold text-white mb-2 tracking-wide font-sans flex items-center gap-2">
            <EyeOff className="w-5 h-5 text-violet-400" />
            Privacy Protection Active
          </h2>

          {/* Explanation */}
          <p className="text-sm text-white/70 max-w-sm mb-4 leading-relaxed font-sans">
            RoseSparke privacy protection is active. Application
            content is temporarily hidden to help protect user
            and host privacy.
          </p>

          {/* Protection Reason */}
          {protectionReason && (
            <div className="px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs text-violet-300 font-mono">
              {protectionReason}
            </div>
          )}

          <p className="text-[11px] text-white/40 mt-6 font-mono">
            Return focus to the window to resume securely.
          </p>
        </div>
      )}
    </>
  );
}
