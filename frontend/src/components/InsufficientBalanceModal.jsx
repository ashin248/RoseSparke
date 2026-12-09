import React from "react";
import { AlertCircle, Coins, X } from "lucide-react";
import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function InsufficientBalanceModal({
  minRequired,
  currentBalance = 0,
  onClose,
  onBuyCoins,
}) {
  const { callPricing } = useRoseSparkeStore();
  const effectiveMinRequired =
    Number(minRequired) > 0
      ? Math.ceil(Number(minRequired))
      : Number(callPricing?.audioMinStartCoins) || 1;
  const safeBalance = Math.max(0, Math.floor(Number(currentBalance) || 0));

  const handleBuy = () => {
    triggerHaptic(10);
    onClose?.();
    onBuyCoins?.();
  };

  const handleCancel = () => {
    triggerHaptic(10);
    onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-xl select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Insufficient Coins"
        className="relative w-full max-w-sm rounded-3xl bg-[#0F0F22] border border-rose-500/30 shadow-2xl shadow-rose-950/40 p-6 text-center"
      >
        <button
          type="button"
          onClick={handleCancel}
          aria-label="Close modal"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="w-16 h-16 mx-auto rounded-full bg-rose-500/20 border-2 border-rose-400 flex items-center justify-center text-rose-400 mb-4 shadow-lg shadow-rose-500/20">
          <AlertCircle className="w-8 h-8" />
        </div>

        <h3 className="text-xl font-bold text-white tracking-wide">
          Insufficient Coins
        </h3>

        <p className="text-sm text-gray-300 mt-2 leading-relaxed">
          You need at least{" "}
          <span className="font-bold text-amber-400">
            {effectiveMinRequired.toLocaleString()}{" "}
            {effectiveMinRequired === 1 ? "coin" : "coins"}
          </span>{" "}
          to connect this call.
        </p>

        <div className="mt-4 p-3 rounded-2xl bg-black/40 border border-white/5 flex items-center justify-between text-xs">
          <span className="text-gray-400">Your current balance:</span>

          <div className="flex items-center gap-1.5 font-bold text-rose-300">
            <Coins className="w-4 h-4 text-amber-400" />
            <span>
              {safeBalance.toLocaleString()} {safeBalance === 1 ? "coin" : "coins"}
            </span>
          </div>
        </div>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={handleBuy}
            className="w-full py-3 rounded-2xl font-bold text-sm text-white bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 active:scale-98 shadow-lg shadow-pink-900/40 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <Coins className="w-4 h-4 fill-current text-amber-300" />
            <span>Top Up in Coin Store</span>
          </button>

          <button
            type="button"
            onClick={handleCancel}
            className="w-full py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
