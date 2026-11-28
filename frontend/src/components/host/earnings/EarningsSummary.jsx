
/**
 * RoseSparke Earnings Summary Component
 *
 * Displays wallet balance, today's earnings,
 * lifetime earnings, and payout action.
 */

import React from "react";
import { Wallet, ArrowUpRight } from "lucide-react";
import { triggerHaptic } from "../../../utils/haptics";

const formatCurrency = (value) => {
  const normalized =
    typeof value === "string" ? value.replace(/,/g, "").trim() : value;
  const amount = Number(normalized);

  if (!Number.isFinite(amount) || amount < 0) {
    return "0.00";
  }

  return amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

export function EarningsSummary({
  walletBalance = 0,
  formattedTodayEarnings = "0.00",
  lifetimeEarnings = 0,
  onOpenWithdrawModal,
}) {
  const balance = Number(walletBalance);
  const safeBalance =
    Number.isFinite(balance) && balance >= 0 ? balance : 0;

  const todayEarnings = formatCurrency(formattedTodayEarnings);
  const totalEarnings = formatCurrency(lifetimeEarnings);

  const handleWithdraw = () => {
    if (typeof onOpenWithdrawModal !== "function") {
      return;
    }

    triggerHaptic(15);
    onOpenWithdrawModal();
  };

  return (
    <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-[#120a28] via-[#0b0818] to-[#04040a] border border-fuchsia-500/40 shadow-2xl space-y-4">
      {/* Wallet Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-fuchsia-300 text-xs font-bold uppercase tracking-wider">
          <Wallet
            className="w-4 h-4 text-fuchsia-400"
            aria-hidden="true"
          />
          <span>Host Earnings Wallet</span>
        </div>
      </div>

      {/* Available Balance */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="text-gray-400 text-xs font-medium block">
            Available for Withdrawal
          </span>

          <div className="text-3xl sm:text-4xl font-black text-white tracking-tight">
            ₹{formatCurrency(safeBalance)}
          </div>

          <span className="text-xs text-fuchsia-300 font-medium">
            Direct INR Payout Balance • Withdraw Anytime
          </span>
        </div>

        {typeof onOpenWithdrawModal === "function" && (
          <button
            type="button"
            onClick={handleWithdraw}
            className="py-2.5 px-6 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold text-xs shadow-lg shadow-orange-950/60 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shrink-0"
            aria-label="Request payout"
          >
            <span>Request Payout</span>
            <ArrowUpRight
              className="w-4 h-4"
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {/* Earnings Breakdown */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-xs">
        <div className="p-2.5 rounded-xl bg-white/5 space-y-0.5">
          <span className="text-gray-400 text-[11px] block">
            Today's Earnings
          </span>

          <span className="text-emerald-400 font-black text-base font-mono block">
            ₹{todayEarnings}
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-white/5 space-y-0.5">
          <span className="text-gray-400 text-[11px] block">
            Lifetime Revenue
          </span>

          <span className="text-amber-400 font-black text-base font-mono block">
            ₹{totalEarnings}
          </span>
        </div>
      </div>
    </div>
  );
}

export default EarningsSummary;
