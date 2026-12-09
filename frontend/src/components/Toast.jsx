import React, { useEffect, useRef } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Phone,
  Sparkles,
  X,
} from "lucide-react";
import { GoldCoin } from "./CoinIcon";

export default function Toast({ toast, onClose }) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!toast) return undefined;

    const timer = setTimeout(() => {
      onCloseRef.current?.();
    }, 3500);

    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  const isError = toast.type === "error";
  const isWarning = toast.type === "warning";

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

      case "error":
        return <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />;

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

  return (
    <div className="fixed top-5 inset-x-0 z-[100000001] flex justify-center px-4 pointer-events-none">
      <div
        role={isError || isWarning ? "alert" : "status"}
        aria-live={isError || isWarning ? "assertive" : "polite"}
        className={`pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#161628]/95 backdrop-blur-2xl border ${
          isError
            ? "border-rose-500/60 shadow-2xl shadow-rose-950/60"
            : isWarning
            ? "border-amber-500/50 shadow-2xl shadow-amber-950/50"
            : "border-white/15 shadow-2xl shadow-purple-950/50"
        } text-white max-w-sm`}
      >
        {renderIcon()}

        <span
          className={`text-xs sm:text-sm font-medium ${
            isError ? "text-rose-200" : isWarning ? "text-amber-200" : "text-gray-200"
          }`}
        >
          {toast.message}
        </span>

        <button
          type="button"
          onClick={() => onCloseRef.current?.()}
          aria-label="Close notification"
          className="ml-1 p-0.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
