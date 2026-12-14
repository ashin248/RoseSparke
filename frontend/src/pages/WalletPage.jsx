import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, User } from "lucide-react";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { GoldCoin } from "../components/CoinIcon";
import WalletHistorySection from "../components/WalletHistorySection";
import Toast from "../components/Toast";
import { triggerHaptic } from "../utils/haptics";

export default function WalletPage() {
  const navigate = useNavigate();
  const { userBalance, authUser } = useRoseSparkeStore();
  const [toast, setToast] = useState(null);

  const coinBalance = Number(userBalance ?? authUser?.coinBalance ?? 0);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070712] text-white">
      <header className="z-30 flex shrink-0 items-center justify-between border-b border-white/10 bg-[#070712]/98 px-3.5 py-2.5 pt-safe backdrop-blur-xl">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            navigate("/");
          }}
          aria-label="Back to App"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-200 hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2">
          <GoldCoin className="h-5 w-5" />
          <h1 className="text-base font-extrabold tracking-tight text-white">
            Wallet &amp; History
          </h1>
        </div>

        <Link
          to="/profile"
          title="My Profile & Settings"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20"
        >
          <User className="h-4 w-4" />
        </Link>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3.5 py-4 space-y-4">
        <div className="flex items-center justify-between rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-pink-500/10 to-purple-500/15 px-4 py-3">
          <div>
            <span className="text-[11px] font-semibold text-gray-300">Available Wallet Balance</span>
            <div className="mt-0.5 flex items-center gap-1.5">
              <GoldCoin className="h-5 w-5" />
              <span className="text-xl font-black text-white">
                {coinBalance.toLocaleString("en-IN")} Coins
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              navigate("/", { state: { openTab: "store" } });
            }}
            className="cursor-pointer rounded-xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] px-3.5 py-2 text-xs font-bold text-white shadow-md hover:opacity-95"
          >
            Buy Coins
          </button>
        </div>

        <WalletHistorySection
          showToast={(message, type = "info") => setToast({ message, type })}
        />
      </main>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
