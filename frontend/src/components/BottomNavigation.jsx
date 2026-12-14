import React from "react";
import { Compass, Clock, Coins } from "lucide-react";
import { triggerHaptic } from "../utils/haptics";

const TABS = [
  { id: "discover", label: "Discover", icon: Compass },
  { id: "history", label: "History", icon: Clock },
  { id: "store", label: "Coin Store", icon: Coins },
];

export default function BottomNavigation({
  activeTab,
  setActiveTab,
  unscratchedRewardsCount = 0,
}) {
  const handleTabClick = (tabId) => {
    triggerHaptic(10);
    setActiveTab(tabId);
  };

  const badgeCount = Math.max(0, Math.floor(Number(unscratchedRewardsCount) || 0));

  return (
    <nav
      aria-label="Main navigation"
      className="shrink-0 z-30 w-full bg-[#080911]/98 backdrop-blur-2xl border-t border-white/10 shadow-[0_-8px_25px_rgba(0,0,0,0.85)] px-2 pt-1 pb-[max(0.6rem,env(safe-area-inset-bottom,0px))]"
    >
      <div className="w-full flex items-center justify-between gap-1 sm:gap-1.5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          const showStoreBadge = id === "store" && badgeCount > 0;

          return (
            <button
              key={id}
              type="button"
              onClick={() => handleTabClick(id)}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex flex-1 flex-col items-center justify-center px-1.5 py-1.5 transition-all duration-200 cursor-pointer select-none ${
                isActive
                  ? "rounded-2xl bg-gradient-to-r from-[#0d2a4a]/95 via-[#151c3d]/95 to-[#23153d]/95 border border-cyan-500/45 shadow-[0_0_16px_rgba(0,194,255,0.22)]"
                  : "rounded-xl text-zinc-400 hover:text-zinc-200 active:scale-95"
              }`}
            >
              <div className="relative inline-flex items-center justify-center">
                {isActive ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-cyan-400/90 bg-cyan-500/15 shadow-[0_0_8px_rgba(0,194,255,0.5)]">
                    <Icon
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-cyan-400"
                    />
                  </span>
                ) : (
                  <Icon
                    aria-hidden="true"
                    className="h-5 w-5 text-zinc-400"
                  />
                )}

                {showStoreBadge && (
                  <span
                    aria-label={`${badgeCount} unscratched rewards`}
                    className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full border border-[#080911] bg-gradient-to-r from-amber-400 to-rose-500 px-1 text-[9px] font-black leading-none text-black shadow-[0_0_10px_rgba(245,158,11,0.75)]"
                  >
                    {badgeCount > 9 ? "9+" : badgeCount}
                  </span>
                )}
              </div>

              <span
                className={`mt-0.5 max-w-full truncate text-[11px] tracking-tight ${
                  isActive
                    ? "font-bold text-white"
                    : "font-medium text-zinc-400"
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
