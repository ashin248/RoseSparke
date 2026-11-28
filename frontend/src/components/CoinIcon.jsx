
import React, { useId } from "react";

export function GoldCoin({ className = "w-6 h-6", glow = true }) {
  const id = useId().replace(/:/g, "");
  const rim = `${id}-coin-rim`;
  const body = `${id}-coin-body`;
  const inner = `${id}-inner-glow`;
  const shine = `${id}-star-shine`;

  return (
    <div
      className={`relative inline-flex items-center justify-center ${
        glow ? "drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]" : ""
      }`}
    >
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
      >
        <defs>
          <linearGradient id={rim} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="40%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>

          <radialGradient id={body} cx="40%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="30%" stopColor="#FBBF24" />
            <stop offset="75%" stopColor="#D97706" />
            <stop offset="100%" stopColor="#92400E" />
          </radialGradient>

          <linearGradient id={inner} x1="20%" y1="20%" x2="80%" y2="80%">
            <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#B45309" stopOpacity="0.2" />
          </linearGradient>

          <linearGradient id={shine} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#FEF08A" />
          </linearGradient>
        </defs>

        <circle cx="50" cy="50" r="48" fill={`url(#${rim})`} />
        <circle cx="50" cy="50" r="42" fill={`url(#${body})`} />

        <circle
          cx="50"
          cy="50"
          r="40"
          stroke={`url(#${inner})`}
          strokeWidth="2.5"
        />

        <circle
          cx="50"
          cy="50"
          r="32"
          stroke="#92400E"
          strokeWidth="1.5"
          strokeDasharray="3 3"
          opacity="0.6"
        />

        <path
          d="M50 26 L54 44 L72 48 L54 52 L50 70 L46 52 L28 48 L46 44 Z"
          fill={`url(#${shine})`}
          filter="drop-shadow(0 1px 2px rgba(180,83,9,0.7))"
        />

        <ellipse
          cx="42"
          cy="28"
          rx="14"
          ry="7"
          fill="white"
          opacity="0.35"
          transform="rotate(-25 42 28)"
        />
      </svg>
    </div>
  );
}

const CHEST_PALETTES = {
  value: {
    wood: ["#B45309", "#78350F"],
    gold: ["#FDE68A", "#D97706"],
  },
  advantage: {
    wood: ["#92400E", "#451A03"],
    gold: ["#FBBF24", "#B45309"],
  },
  epic: {
    wood: ["#A16207", "#582404"],
    gold: ["#FEF08A", "#B45309"],
  },
  legend: {
    wood: ["#9333EA", "#3B0764"],
    gold: ["#FDE68A", "#B45309"],
  },
  kings_bounty: {
    wood: ["#A855F7", "#3B0764"],
    gold: ["#FFFBEB", "#92400E"],
  },
};

function Coin({ size = "w-8 h-8", glow = false }) {
  return <GoldCoin className={size} glow={glow} />;
}

function Chest({ variant }) {
  const id = useId().replace(/:/g, "");
  const palette = CHEST_PALETTES[variant] || CHEST_PALETTES.value;
  const wood = `${id}-wood`;
  const gold = `${id}-gold`;

  return (
    <svg viewBox="0 0 100 95" fill="none" className="w-full h-full">
      <defs>
        <linearGradient id={wood} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.wood[0]} />
          <stop offset="100%" stopColor={palette.wood[1]} />
        </linearGradient>

        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.gold[0]} />
          <stop offset="100%" stopColor={palette.gold[1]} />
        </linearGradient>
      </defs>

      {variant === "kings_bounty" && (
        <ellipse cx="50" cy="84" rx="42" ry="9" fill="#000" opacity="0.5" />
      )}

      <rect
        x="14"
        y="36"
        width="72"
        height="38"
        rx="6"
        fill={`url(#${wood})`}
        stroke={palette.gold[1]}
        strokeWidth="2"
      />

      <path
        d="M14 36 C14 14 86 14 86 36 Z"
        fill={`url(#${wood})`}
        stroke={palette.gold[1]}
        strokeWidth="2"
      />

      <rect x="14" y="33" width="72" height="5" fill={`url(#${gold})`} />
      <rect x="28" y="16" width="8" height="58" rx="2" fill={`url(#${gold})`} />
      <rect x="64" y="16" width="8" height="58" rx="2" fill={`url(#${gold})`} />

      <rect x="44" y="30" width="12" height="16" rx="3" fill={`url(#${gold})`} />
      <circle cx="50" cy="38" r="2" fill="#2E1065" />

      {variant === "kings_bounty" && (
        <g transform="translate(34, 10)">
          <rect x="2" y="16" width="28" height="4" rx="1.5" fill={`url(#${gold})`} />
          <path
            d="M2 16 L4 8 L10 13 L16 4 L22 13 L28 8 L30 16 Z"
            fill={`url(#${gold})`}
            stroke="#B45309"
            strokeWidth="0.8"
          />
          <circle cx="4" cy="8" r="1.8" fill="#F43F5E" />
          <circle cx="16" cy="4" r="2.2" fill="#38BDF8" />
          <circle cx="28" cy="8" r="1.8" fill="#F43F5E" />
        </g>
      )}
    </svg>
  );
}

function CoinStack({ count, size = "w-8 h-8" }) {
  return (
    <div className="flex flex-col items-center -space-y-4">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className={size}>
          <GoldCoin className="w-full h-full" glow={index === count - 1} />
        </div>
      ))}
    </div>
  );
}

export function PackageIllustration({
  type,
  className = "w-20 h-20",
}) {
  const singleIllustration = (
    <div className="relative w-full h-full">
      <div className="absolute left-1 bottom-1 w-11 h-11 -rotate-12">
        <Coin />
      </div>
      <div className="absolute right-1 bottom-1 w-11 h-11 rotate-12">
        <Coin />
      </div>
      <div className="absolute left-4 top-1 w-12 h-12 z-10">
        <Coin glow />
      </div>
    </div>
  );

  const stackIllustration = (
    <div className="flex items-end justify-center gap-1.5 pb-1 w-full h-full">
      <CoinStack count={3} />
      <CoinStack count={4} size="w-9 h-9" />
    </div>
  );

  const bagIllustration = (
    <div className="flex items-end justify-center -space-x-1 pb-1 w-full h-full">
      <CoinStack count={3} size="w-7 h-7" />
      <CoinStack count={4} size="w-9 h-9" />
      <CoinStack count={3} size="w-7 h-7" />
    </div>
  );

  const illustrations = {
    intro: singleIllustration,
    single: singleIllustration,
    starter: stackIllustration,
    stack: stackIllustration,
    standard: bagIllustration,
    bag: bagIllustration,
    value: <Chest variant="value" />,
    chest: <Chest variant="value" />,
    advantage: <Chest variant="advantage" />,
    epic: <Chest variant="epic" />,
    vault: <Chest variant="epic" />,
    legend: <Chest variant="legend" />,
    crown: <Chest variant="legend" />,
    kings_bounty: <Chest variant="kings_bounty" />,
    diamond: <Chest variant="kings_bounty" />,
  };

  return (
    <div className={`relative ${className} flex items-center justify-center`}>
      {["legend", "kings_bounty", "crown", "diamond"].includes(type) && (
        <div className="absolute inset-0 bg-purple-500/30 rounded-full blur-xl animate-pulse" />
      )}

      <div className="relative z-10 w-full h-full">
        {illustrations[type] || (
          <GoldCoin className="w-full h-full" />
        )}
      </div>
    </div>
  );
}
