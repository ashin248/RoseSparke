import React, { useState } from "react";
import { ArrowLeft, Check, Sparkles } from "lucide-react";
import ScratchCardModal from "./ScratchCardModal";
import { triggerHaptic } from "../../utils/haptics";
import { PurpleGiftBox3D, GoldCoinsPile3D, BetterLuckIcon, FingerTapIcon } from "./RewardGraphics";
import { GoldCoin } from "../CoinIcon";

export default function RewardsModal({
  isOpen,
  onClose,
  rewards = [],
  onRewardClaimed,
  coinBalance = 0,
}) {
  const [activeScratchReward, setActiveScratchReward] = useState(null);

  if (!isOpen) return null;

  const unscratchedList = rewards.filter((r) => !r.isScratched);
  const scratchedList = rewards.filter((r) => r.isScratched);

  const handleOpenScratch = (reward) => {
    triggerHaptic(10);
    setActiveScratchReward(reward);
  };

  const handleRewardClaimedInternal = async (rewardId, coins, isBetterLuck) => {
    if (onRewardClaimed) {
      return await onRewardClaimed(rewardId, coins, isBetterLuck);
    }
    return null;
  };

  const formattedBalance = (coinBalance || 0).toLocaleString();

  return (
    <>
      {/* 
        Container rendered strictly inside the mobile screen frame:
        Uses `absolute inset-0 z-50` so it lives 100% within the mobile mockup (max-w-[430px])!
      */}
      <div className="absolute inset-0 z-50 bg-[#0c0522] flex flex-col overflow-hidden text-white animate-in slide-in-from-right duration-250 select-none">
        
        {/* Top Header Bar inside mobile screen */}
        <div className="px-4 py-3 pt-safe flex items-center justify-between z-20 shrink-0 bg-[#0c0522]/95 backdrop-blur-md border-b border-white/[0.06]">
          {/* Back button returns to Coin Store */}
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer"
            aria-label="Back to Coin Store"
          >
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>

          {/* Right: Balance Pill */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#181412] border border-amber-500/40 shadow-sm">
            <GoldCoin className="w-4 h-4" />
            <span className="text-white font-extrabold text-xs sm:text-sm tracking-wide">
              {formattedBalance}
            </span>
          </div>
        </div>

        {/* Scrollable Mobile Content */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pb-8 overscroll-y-contain scroll-smooth">
          
          {/* ==================================================== */}
          {/* 1. HERO BANNER: Rewards Header with 3D Purple Gift  */}
          {/* ==================================================== */}
          <div className="relative px-4 pt-2 pb-2 flex items-center gap-3.5 overflow-hidden">
            {/* Ambient Background Light & Floating Coins */}
            <div className="absolute -top-10 -left-10 w-40 h-40 bg-purple-600/35 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute top-1 right-8 w-8 h-8 transform rotate-12 drop-shadow-[0_0_10px_rgba(245,158,11,0.6)] pointer-events-none">
              <GoldCoin className="w-full h-full" />
            </div>
            <div className="absolute bottom-2 right-2 w-6 h-6 transform -rotate-12 drop-shadow-[0_0_8px_rgba(245,158,11,0.5)] pointer-events-none opacity-80">
              <GoldCoin className="w-full h-full" />
            </div>

            {/* Glowing 3D Royal Purple Gift Box */}
            <div className="relative shrink-0">
              <PurpleGiftBox3D className="w-18 h-18 sm:w-20 sm:h-20" />
            </div>

            {/* Title & Description */}
            <div className="relative z-10">
              <h1 className="text-3xl sm:text-[32px] font-extrabold text-white tracking-tight leading-none drop-shadow-md">
                Rewards
              </h1>
              <p className="text-xs text-purple-200/90 font-medium mt-1 leading-snug">
                Scratch and win amazing rewards!
              </p>
            </div>
          </div>

          {/* ==================================================== */}
          {/* 2. TOP SECTION: READY-TO-SCRATCH CARDS ("Scratch Me") */}
          {/* ==================================================== */}
          <div className="px-3.5 sm:px-4">
            {unscratchedList.length > 0 ? (
              <div className="grid grid-cols-3 gap-2.5">
                {unscratchedList.map((card, idx) => (
                  <div
                    key={card.id || card._id}
                    onClick={() => handleOpenScratch(card)}
                    role="button"
                    tabIndex={0}
                    className="relative rounded-2xl p-2 aspect-[3/4] bg-gradient-to-b from-[#240e4e] via-[#1a093b] to-[#12052b] border-2 border-amber-400/90 shadow-[0_0_14px_rgba(245,158,11,0.32)] flex flex-col items-center justify-between overflow-hidden cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 select-none group"
                  >
                    {/* Top "✦ New" badge on first card */}
                    {idx === 0 && (
                      <div className="absolute top-1.5 left-1.5 z-20">
                        <span className="px-1.5 py-0.5 rounded-full bg-[#f59e0b] text-black font-black text-[8px] uppercase tracking-wider shadow-sm flex items-center gap-0.5">
                          <span>✦</span>
                          <span>New</span>
                        </span>
                      </div>
                    )}

                    {/* Inside Gift Box Graphic */}
                    <div className="relative z-10 w-full flex items-center justify-center pt-2">
                      <PurpleGiftBox3D className="w-13 h-13 sm:w-15 sm:h-15" glow={false} />
                    </div>

                    {/* Silver Scratch Foil with "Scratch Me" */}
                    <div className="relative z-20 w-full py-1.5 px-1 rounded-xl bg-gradient-to-b from-[#b8bdcf] via-[#9ea3b6] to-[#868ca2] border border-white/40 shadow-inner flex flex-col items-center justify-center group-hover:brightness-105 transition-all">
                      <FingerTapIcon className="w-5 h-5 text-[#3b1264]" />
                      <span className="text-[10px] font-black text-[#3b1264] mt-0.5 tracking-tight">
                        Scratch Me
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 px-4 rounded-2xl bg-white/[0.03] border border-white/5 text-center space-y-1.5">
                <p className="text-xs font-bold text-gray-300">No Scratch Cards Available</p>
                <p className="text-[11px] text-gray-400">Complete a call to earn real-time scratch card rewards!</p>
              </div>
            )}
          </div>

          {/* ==================================================== */}
          {/* 3. BOTTOM SECTION: "Your Rewards" (Full History)    */}
          {/* ==================================================== */}
          <div className="px-3.5 sm:px-4 pt-1">
            {/* Section Header */}
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center gap-2">
                <PurpleGiftBox3D className="w-5 h-5" glow={false} />
                <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                  Your Rewards
                </h2>
              </div>

              <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-[11px] font-semibold text-purple-200">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>{scratchedList.length} Claimed</span>
              </div>
            </div>

            {/* Full History Grid of Claimed Rewards */}
            {scratchedList.length > 0 ? (
              <div className="grid grid-cols-3 gap-2.5">
                {scratchedList.map((card) => {
                  const isBetterLuck = card.isBetterLuck || card.coinsWon === 0;
                  const isCoins = !isBetterLuck && (card.coinsWon > 0 || card.type === "coins");

                  return (
                    <div
                      key={card.id || card._id}
                      className="relative rounded-2xl bg-[#120a28]/95 border border-purple-500/25 p-2.5 flex flex-col items-center justify-between text-center shadow-lg shadow-black/70 min-h-[142px]"
                    >
                      {/* Green Checkmark Badge */}
                      <div className="absolute top-1.5 right-1.5 w-4.5 h-4.5 rounded-full bg-emerald-500 flex items-center justify-center shadow-sm z-10">
                        <Check className="w-3 h-3 text-black stroke-[3.5]" />
                      </div>

                      {/* Center Graphic */}
                      <div className="my-auto pt-1 flex items-center justify-center">
                        {isCoins ? (
                          <GoldCoinsPile3D className="w-10 h-10 sm:w-11 sm:h-11" />
                        ) : isBetterLuck ? (
                          <BetterLuckIcon className="w-9 h-9 sm:w-10 sm:h-10" />
                        ) : (
                          <PurpleGiftBox3D className="w-9 h-9 sm:w-10 sm:h-10" glow={false} />
                        )}
                      </div>

                      {/* Reward Info */}
                      <div className="w-full mt-1">
                        <span className="text-[9px] text-zinc-400 font-medium block">
                          {isBetterLuck ? "Try Again" : "You won"}
                        </span>

                        {isCoins ? (
                          <span className="text-xs sm:text-sm font-black text-amber-300 block leading-tight">
                            +{card.coinsWon} Coins
                          </span>
                        ) : isBetterLuck ? (
                          <span className="text-[11px] font-extrabold text-cyan-300 block leading-tight">
                            Better Luck
                          </span>
                        ) : (
                          <span className="text-xs font-black text-amber-300 block leading-tight">
                            {card.title || "Special Gift"}
                          </span>
                        )}

                        <span className="text-[8px] text-zinc-500 block mt-0.5 truncate">
                          {card.displayTime || "Recently"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/5 text-center text-xs text-zinc-400">
                Scratch cards above to build your rewards history!
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Scratch Dialog (also strictly within mobile screen) */}
      <ScratchCardModal
        isOpen={Boolean(activeScratchReward)}
        reward={activeScratchReward}
        onClose={() => setActiveScratchReward(null)}
        onRewardClaimed={handleRewardClaimedInternal}
      />
    </>
  );
}
