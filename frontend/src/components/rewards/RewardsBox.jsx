import React from "react";
import { ChevronRight } from "lucide-react";

export default function RewardsBox({
  unscratchedCount = 0,
  onClick,
}) {
  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick?.();
        }
      }}
      className="relative p-3.5 sm:p-4 rounded-2xl bg-[#0b0c13] border border-white/[0.08] hover:border-purple-500/35 shadow-xl shadow-black/80 transition-all duration-200 cursor-pointer select-none active:scale-[0.99] text-left flex items-center justify-between gap-3.5 overflow-hidden group"
    >
      {/* Subtle Purple Ambient Lighting in background */}
      <div className="absolute top-0 left-0 w-24 h-24 bg-purple-600/10 rounded-full blur-2xl pointer-events-none" />

      {/* Left: Glowing 3D Purple Gift Box */}
      <div className="relative shrink-0 flex items-center justify-center">
        <div className="relative w-12 h-12 flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
          <svg
            width="42"
            height="42"
            viewBox="0 0 48 48"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="drop-shadow-[0_0_12px_rgba(168,85,247,0.85)] filter"
          >
            {/* Bow on Top */}
            <path
              d="M20.5 13.5C18.5 9 14 9 13 11.5C12 14 15 16 20.5 16.5"
              stroke="#d8b4fe"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M27.5 13.5C29.5 9 34 9 35 11.5C36 14 33 16 27.5 16.5"
              stroke="#d8b4fe"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="24" cy="15" r="2.5" fill="#f3e8ff" />

            {/* Top Face */}
            <polygon points="24,17 38,23 24,29 10,23" fill="#9333ea" />
            {/* Top Ribbons */}
            <polygon points="24,17 26.5,18 12.5,24 10,23" fill="#c084fc" opacity="0.9" />
            <polygon points="38,23 35.5,24 21.5,18 24,17" fill="#c084fc" opacity="0.9" />

            {/* Left Face */}
            <polygon points="10,23 24,29 24,43 10,37" fill="#6b21a8" />
            {/* Left Ribbon */}
            <polygon points="16,25.5 18,26.3 18,40.3 16,39.5" fill="#c084fc" />

            {/* Right Face */}
            <polygon points="24,29 38,23 38,37 24,43" fill="#7c3aed" />
            {/* Right Ribbon */}
            <polygon points="30,26.5 32,25.7 32,39.7 30,40.5" fill="#c084fc" />

            {/* Edge Highlights */}
            <polyline
              points="10,23 24,29 38,23"
              stroke="#e9d5ff"
              strokeWidth="1.2"
              fill="none"
              opacity="0.75"
            />
            <line
              x1="24"
              y1="29"
              x2="24"
              y2="43"
              stroke="#e9d5ff"
              strokeWidth="1.2"
              opacity="0.5"
            />
          </svg>
        </div>

        {/* Red notification indicator mark if new scratch cards exist */}
        {unscratchedCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-rose-500 border-2 border-[#0b0c13]" />
          </span>
        )}
      </div>

      {/* Middle: Title & Subtitle */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="text-lg sm:text-[19px] font-bold text-white tracking-tight leading-tight">
            Rewards &amp; Scratch Cards
          </h3>
          {unscratchedCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-extrabold animate-pulse">
              {unscratchedCount}
            </span>
          )}
        </div>
        <p className="text-xs sm:text-sm text-zinc-400 font-normal mt-0.5">
          {unscratchedCount > 0
            ? `${unscratchedCount} ${unscratchedCount === 1 ? "card" : "cards"} ready to scratch`
            : "Tap to open your reward cards"}
        </p>
      </div>

      {/* Right: Purple Chevron Arrow */}
      <div className="shrink-0 flex items-center justify-center pl-1">
        <ChevronRight className="w-5 h-5 text-[#a855f7] group-hover:translate-x-0.5 transition-transform" />
      </div>
    </div>
  );
}
