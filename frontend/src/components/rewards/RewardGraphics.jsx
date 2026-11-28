import React, { useId } from "react";

// 3D Royal Purple Gift Box with Stars and Golden Bow matching the reference image
export function PurpleGiftBox3D({ className = "w-16 h-16", glow = true }) {
  const id = useId().replace(/:/g, "");

  return (
    <div className={`relative inline-flex items-center justify-center ${glow ? "drop-shadow-[0_0_16px_rgba(168,85,247,0.7)]" : ""}`}>
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
      >
        <defs>
          <linearGradient id={`${id}-pgBoxFront`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8b5cf6" />
            <stop offset="50%" stopColor="#6d28d9" />
            <stop offset="100%" stopColor="#4c1d95" />
          </linearGradient>
          <linearGradient id={`${id}-pgBoxSide`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7c3aed" />
            <stop offset="100%" stopColor="#3b0764" />
          </linearGradient>
          <linearGradient id={`${id}-pgBoxTop`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#a78bfa" />
            <stop offset="100%" stopColor="#7c3aed" />
          </linearGradient>
          <linearGradient id={`${id}-pgGoldRibbon`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="40%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
          <linearGradient id={`${id}-pgGoldBow`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fffbeb" />
            <stop offset="30%" stopColor="#fde047" />
            <stop offset="70%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>

        {/* Ambient base shadow */}
        <ellipse cx="50" cy="88" rx="38" ry="8" fill="#000000" opacity="0.4" />

        {/* Box Base (Left Face) */}
        <polygon points="14,40 50,52 50,86 14,72" fill={`url(#${id}-pgBoxSide)`} />
        {/* Star decorations on side */}
        <path d="M26 50 L27.5 53 L31 53.5 L28.5 56 L29 59.5 L26 58 L23 59.5 L23.5 56 L21 53.5 L24.5 53 Z" fill="#a78bfa" opacity="0.3" />
        <path d="M38 64 L39 66 L41 66.5 L39.5 68 L40 70 L38 69 L36 70 L36.5 68 L35 66.5 L37 66 Z" fill="#a78bfa" opacity="0.3" />

        {/* Box Base (Right Face) */}
        <polygon points="50,52 86,40 86,72 50,86" fill={`url(#${id}-pgBoxFront)`} />
        {/* Star decorations on front */}
        <path d="M68 52 L69.5 55 L73 55.5 L70.5 58 L71 61.5 L68 60 L65 61.5 L65.5 58 L63 55.5 L66.5 55 Z" fill="#c4b5fd" opacity="0.4" />
        <path d="M58 66 L59 68 L61 68.5 L59.5 70 L60 72 L58 71 L56 72 L56.5 70 L55 68.5 L57 68 Z" fill="#c4b5fd" opacity="0.4" />

        {/* Gold Ribbon on Left Face */}
        <polygon points="29,45 35,47 35,80.5 29,78" fill={`url(#${id}-pgGoldRibbon)`} />

        {/* Gold Ribbon on Right Face */}
        <polygon points="65,47 71,45 71,78 65,80.5" fill={`url(#${id}-pgGoldRibbon)`} />

        {/* Box Lid (Top Face) */}
        <polygon points="50,22 88,34 50,48 12,34" fill={`url(#${id}-pgBoxTop)`} />

        {/* Gold Ribbon Cross on Lid */}
        <polygon points="50,22 56,24 38,44 32,41" fill={`url(#${id}-pgGoldRibbon)`} />
        <polygon points="68,28 74,30 26,44 20,41" fill={`url(#${id}-pgGoldRibbon)`} opacity="0.85" />

        {/* Lid Rim / Overhang */}
        <polygon points="12,34 50,48 50,52 12,38" fill="#4c1d95" opacity="0.8" />
        <polygon points="50,48 88,34 88,38 50,52" fill="#5b21b6" opacity="0.8" />

        {/* Plump Golden Bow Loops on Top */}
        <path
          d="M50 26 C40 10 20 12 26 24 C30 28 42 27 50 26 Z"
          fill={`url(#${id}-pgGoldBow)`}
          filter="drop-shadow(0 2px 4px rgba(180,83,9,0.5))"
        />
        <ellipse cx="32" cy="20" rx="4" ry="3" fill="#92400e" transform="rotate(-15 32 20)" />

        <path
          d="M50 26 C60 10 80 12 74 24 C70 28 58 27 50 26 Z"
          fill={`url(#${id}-pgGoldBow)`}
          filter="drop-shadow(0 2px 4px rgba(180,83,9,0.5))"
        />
        <ellipse cx="68" cy="20" rx="4" ry="3" fill="#92400e" transform="rotate(15 68 20)" />

        {/* Center Bow Knot */}
        <ellipse cx="50" cy="26" rx="6" ry="5" fill="#fde047" stroke="#b45309" strokeWidth="1" />
        <circle cx="49" cy="24.5" r="2" fill="#ffffff" opacity="0.6" />

        {/* Ribbon Hanging Tails */}
        <path d="M48 28 Q42 38 36 44 L40 46 Q46 38 50 30 Z" fill={`url(#${id}-pgGoldRibbon)`} />
        <path d="M52 28 Q58 38 64 44 L60 46 Q54 38 50 30 Z" fill={`url(#${id}-pgGoldRibbon)`} />

        {/* Shiny Sparkles */}
        <path d="M14 20 L16 16 L20 18 L16 20 L14 24 L12 20 L8 18 L12 16 Z" fill="#fef08a" />
        <path d="M84 18 L85 15 L88 16 L85 18 L86 21 L83 18 L80 17 L83 15 Z" fill="#fef08a" />
        <circle cx="22" cy="76" r="1.5" fill="#fef08a" />
        <circle cx="82" cy="62" r="1.5" fill="#fef08a" />
      </svg>
    </div>
  );
}

// 3D Stack of Gold Coins
export function GoldCoinsPile3D({ className = "w-12 h-12" }) {
  const id = useId().replace(/:/g, "");
  const coinGradId = `${id}-coinGrad`;

  return (
    <div className={`relative inline-flex items-center justify-center drop-shadow-[0_0_12px_rgba(251,191,36,0.5)]`}>
      <svg viewBox="0 0 100 90" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <defs>
          <linearGradient id={coinGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="40%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>

        {/* Bottom Left Coin */}
        <ellipse cx="36" cy="68" rx="20" ry="11" fill="#78350f" />
        <ellipse cx="36" cy="64" rx="20" ry="11" fill={`url(#${coinGradId})`} stroke="#fde047" strokeWidth="1.5" />
        <ellipse cx="36" cy="64" rx="14" ry="7.5" fill="none" stroke="#b45309" strokeWidth="1" strokeDasharray="3 2" />

        {/* Bottom Right Coin */}
        <ellipse cx="64" cy="64" rx="20" ry="11" fill="#78350f" />
        <ellipse cx="64" cy="60" rx="20" ry="11" fill={`url(#${coinGradId})`} stroke="#fde047" strokeWidth="1.5" />
        <ellipse cx="64" cy="60" rx="14" ry="7.5" fill="none" stroke="#b45309" strokeWidth="1" strokeDasharray="3 2" />

        {/* Top Front Coin (Tilted) */}
        <g transform="translate(14, 18)">
          <ellipse cx="34" cy="28" rx="22" ry="14" fill="#78350f" />
          <ellipse cx="34" cy="24" rx="22" ry="14" fill={`url(#${coinGradId})`} stroke="#fef08a" strokeWidth="2" />
          <ellipse cx="34" cy="24" rx="16" ry="10" fill="none" stroke="#b45309" strokeWidth="1.2" />
          <path d="M34 16 L36 22 L42 24 L36 26 L34 32 L32 26 L26 24 L32 22 Z" fill="#ffffff" filter="drop-shadow(0 1px 2px rgba(180,83,9,0.8))" />
        </g>
      </svg>
    </div>
  );
}

// 3D "Better Luck Next Time" Icon (Four-leaf Clover / Lucky Star)
export function BetterLuckIcon({ className = "w-10 h-10" }) {
  const id = useId().replace(/:/g, "");
  const blGradId = `${id}-blGrad`;

  return (
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_0_10px_rgba(56,189,248,0.5)]">
      <svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
        <defs>
          <linearGradient id={blGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="50%" stopColor="#818cf8" />
            <stop offset="100%" stopColor="#c084fc" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="38" fill={`url(#${blGradId})`} opacity="0.15" />
        <circle cx="50" cy="50" r="30" stroke={`url(#${blGradId})`} strokeWidth="3" fill="#13092b" />
        {/* Star */}
        <path d="M50 26 L54 42 L70 46 L54 50 L50 66 L46 50 L30 46 L46 42 Z" fill={`url(#${blGradId})`} filter="drop-shadow(0 0 4px #38bdf8)" />
        <circle cx="26" cy="26" r="2" fill="#38bdf8" />
        <circle cx="74" cy="26" r="2" fill="#38bdf8" />
        <circle cx="50" cy="76" r="2.5" fill="#c084fc" />
      </svg>
    </div>
  );
}

// Finger Tap Gesture Icon with Touch Radiance
export function FingerTapIcon({ className = "w-7 h-7 text-[#3b1264]" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <line x1="12" y1="2" x2="12" y2="4" strokeWidth="2.5" />
      <line x1="6.5" y1="4.5" x2="8" y2="6" strokeWidth="2.5" />
      <line x1="17.5" y1="4.5" x2="16" y2="6" strokeWidth="2.5" />
      
      <path d="M12 5V14" />
      <path d="M12 14c-1.5 0-3 .5-3 2v2c0 2 1.5 4 4 4h2c2.5 0 4-2 4-4v-5c0-1-.8-1.8-1.8-1.8-.8 0-1.5.5-1.7 1.2" />
      <path d="M12 9c0-1.2-.8-2-2-2s-2 .8-2 2v3" />
      <path d="M9 12V9" />
    </svg>
  );
}
