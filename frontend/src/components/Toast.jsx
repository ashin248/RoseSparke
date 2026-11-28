
import React, { useEffect } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Phone,
  Sparkles,
  X,
} from "lucide-react";
import { GoldCoin } from "./CoinIcon";

export default function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return;

    const timer = setTimeout(() => {
      onClose?.();
    }, 3500);

    return () => clearTimeout(timer);
  }, [toast, onClose]);

  if (!toast) return null;

  const renderIcon = () => {
    switch (toast.type) {
      case "coins":
        return <GoldCoin className="w-5 h-5 shrink-0" />;

      case "call":
        return (
          <Phone className="w-4 h-4 text-emerald-400 shrink-0 fill-current" />
        );

      case "success":
        return (
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        );

      case "warning":
        return (
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        );

      default:
        return (
          <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
        );
    }
  };

  const isWarning = toast.type === "warning";

  return (
    <div className="fixed top-5 inset-x-0 z-50 flex justify-center px-4 pointer-events-none animate-in fade-in slide-in-from-top-4 duration-300">
      <div
        role="status"
        aria-live={isWarning ? "assertive" : "polite"}
        className={`pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#161628]/95 backdrop-blur-2xl border ${
          isWarning
            ? "border-amber-500/50 shadow-2xl shadow-amber-950/50"
            : "border-white/15 shadow-2xl shadow-purple-950/50"
        } text-white max-w-sm`}
      >
        {renderIcon()}

        <span
          className={`text-xs sm:text-sm font-medium ${
            isWarning ? "text-amber-200" : "text-gray-200"
          }`}
        >
          {toast.message}
        </span>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close notification"
          className="ml-1 p-0.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
