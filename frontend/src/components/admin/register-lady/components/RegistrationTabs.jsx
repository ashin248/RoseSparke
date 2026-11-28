import React from "react";
import { User, Link2 } from "lucide-react";

export default function RegistrationTabs({ activeTab, onSwitchTab }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
      {/* Tab 1: Manual Registration by Admin */}
      <button
        type="button"
        onClick={() => onSwitchTab("manual")}
        className={`py-3.5 px-5 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
          activeTab === "manual"
            ? "bg-gradient-to-r from-[#1d68ff] via-[#2563eb] to-[#7c3aed] text-white shadow-[0_2px_18px_rgba(29,104,255,0.4)]"
            : "bg-[#0b0b17] border border-[#23233b] text-gray-400 hover:text-white"
        }`}
      >
        <User className="w-4 h-4 shrink-0" />
        <span>Manual Registration by Admin</span>
      </button>

      {/* Tab 2: Register Lady Self (Invite Link) */}
      <button
        type="button"
        onClick={() => onSwitchTab("invite")}
        className={`py-3.5 px-5 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
          activeTab === "invite"
            ? "bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] text-white shadow-[0_2px_18px_rgba(255,42,133,0.4)]"
            : "bg-[#0b0b17] border border-[#23233b] text-gray-400 hover:text-white"
        }`}
      >
        <Link2 className="w-4 h-4 shrink-0" />
        <span>Register Lady Self (Invite Link)</span>
      </button>
    </div>
  );
}
