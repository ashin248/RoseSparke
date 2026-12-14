
import React from "react";
import { Phone, Video } from "lucide-react";
import { PackageIllustration } from "./CoinIcon";
import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function CoinPackCard({ pack, onBuy }) {
  const { callPricing } = useRoseSparkeStore();
  if (!pack) return null;

  const coinsCount = Number(pack.coins) || 0;
  const priceValue = Number(pack.price ?? pack.priceINR) || 0;
  const formattedCoins = coinsCount.toLocaleString("en-IN");
  const formattedPrice = priceValue.toLocaleString("en-IN");

  const rawBadge = typeof pack.badge === "string" ? pack.badge.trim() : "";
  const hasExplicitPopular =
    pack.isPopular !== undefined ||
    pack.popular !== undefined ||
    pack.highlight !== undefined ||
    Boolean(rawBadge);
  const isPopularPack = hasExplicitPopular
    ? Boolean(pack.isPopular || pack.popular || pack.highlight || rawBadge)
    : priceValue === 99;
  // Avoid duplicating long duration strings (already shown in the Audio/Video bar below)
  // inside the compact highlight pill on narrow 2-column mobile cards.
  const isLongDurationBadge =
    rawBadge.length > 14 || /\b(audio|video)\b/i.test(rawBadge);
  const popularLabel =
    rawBadge && !isLongDurationBadge ? rawBadge : "Popular";
  const packTitle = String(pack.name || pack.label || "").trim();
  const isDuplicateTitle =
    isPopularPack &&
    packTitle.toLowerCase() === popularLabel.toLowerCase();
  const isHighTier = coinsCount >= 500 || Number(pack.id) >= 5;
  const isMaxPack = Boolean(pack.isMax || pack.isBestValue) || priceValue >= 1999;

  const handleBuyClick = (event) => {
    event?.stopPropagation();

    triggerHaptic(10);
    onBuy?.(pack);
  };

  const cardStyle = isPopularPack
    ? "border border-amber-500/85 shadow-[0_0_16px_rgba(245,158,11,0.25)] ring-1 ring-amber-400/40"
    : isMaxPack
      ? "border border-pink-500/75 shadow-[0_0_16px_rgba(236,72,153,0.22)] ring-1 ring-pink-500/30"
      : "border border-white/[0.08] hover:border-white/20 shadow-md shadow-black/60";

  const audioRate = Number(callPricing?.audioCoinsPerMinute) || 0;
  const videoRate = Number(callPricing?.videoCoinsPerMinute) || 0;

  const formatShortMinutes = (coins, rate) => {
    if (rate <= 0) return "...";
    const mins = coins / rate;
    if (mins >= 10 || Number.isInteger(mins)) return `${Math.floor(mins)}m`;
    return `${mins.toFixed(1)}m`;
  };

  const audioDuration =
    pack.audioTimeShort ?? formatShortMinutes(coinsCount, audioRate);

  const videoDuration =
    pack.videoTimeShort ?? formatShortMinutes(coinsCount, videoRate);

  return (
    <div
      onClick={handleBuyClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleBuyClick(e);
        }
      }}
      className={`relative rounded-[22px] p-3.5 bg-[#0d0f18] transition-all duration-300 flex flex-col justify-between cursor-pointer active:scale-98 select-none overflow-hidden ${cardStyle}`}
    >
      <div className="flex items-center justify-between gap-1.5 min-h-[60px]">
        <div
          className={`flex flex-col justify-center min-w-0 ${
            isHighTier ? "order-1 text-left" : "order-2 text-right"
          }`}
        >
          <span className="text-xl sm:text-2xl font-black text-white tracking-tight leading-none truncate">
            {formattedCoins}
          </span>

          <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mt-0.5">
            Coins
          </span>
        </div>

        <div
          className={`shrink-0 flex items-center justify-center ${
            isHighTier ? "order-2" : "order-1"
          }`}
        >
          <PackageIllustration
            type={pack.iconType}
            className="w-13 h-13"
          />
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-1.5 min-h-[20px] min-w-0">
        {!isDuplicateTitle && (
          <p className="text-xs sm:text-[13px] font-semibold text-zinc-300 truncate min-w-0">
            {packTitle}
          </p>
        )}

        {isPopularPack && (
          <span
            title={rawBadge || popularLabel}
            className="inline-flex items-center shrink-0 max-w-full truncate px-2 py-0.5 rounded-full bg-[#f59e0b] text-black font-black text-[9px] uppercase tracking-wider shadow-sm"
          >
            ★ {popularLabel}
          </span>
        )}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5 py-1 px-1.5 rounded-xl bg-white/[0.04] border border-white/[0.06] text-[10px]">
        <div
          className="flex items-center gap-1 text-pink-300 min-w-0"
          title={pack.audioTime ? `Audio call: ${pack.audioTime}` : `Audio call: ${audioDuration}`}
        >
          <Phone className="w-2.5 h-2.5 shrink-0 text-pink-400" />

          <span className="font-bold truncate">
            {audioDuration}
          </span>
        </div>

        <div
          className="flex items-center gap-1 text-cyan-300 min-w-0"
          title={pack.videoTime ? `Video call: ${pack.videoTime}` : `Video call: ${videoDuration}`}
        >
          <Video className="w-2.5 h-2.5 shrink-0 text-cyan-400" />

          <span className="font-bold truncate">
            {videoDuration}
          </span>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
        <span className="text-base sm:text-lg font-black text-white tracking-tight">
          ₹{formattedPrice}
        </span>

        <button
          type="button"
          onClick={handleBuyClick}
          className="px-3.5 py-1 rounded-full text-xs font-extrabold text-white bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 active:scale-95 shadow-md shadow-pink-900/30 transition-all cursor-pointer"
        >
          BUY
        </button>
      </div>
    </div>
  );
}
