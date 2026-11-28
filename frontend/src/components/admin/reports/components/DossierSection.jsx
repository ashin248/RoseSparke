import React from "react";

export default function DossierSection({ title, children, badge }) {
  return (
    <div className="p-4 rounded-2xl bg-[#070716] border border-white/10 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider font-mono">
          {title}
        </span>
        {badge && (
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40">
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
