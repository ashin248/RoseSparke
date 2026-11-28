import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export default function RegistrationHeader() {
  return (
    <div className="flex items-center justify-between mb-6">
      <Link
        to="/admin/dashboard"
        className="flex items-center gap-2 text-sm font-semibold text-gray-300 hover:text-white transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 text-pink-400" />
        <span>Back to Dashboard</span>
      </Link>

      <div className="px-4 py-1.5 rounded-full border border-[#ff2a85]/50 bg-[#ff2a85]/10 text-[#ff2a85] text-xs font-bold tracking-wider uppercase">
        LADY ONBOARDING GATEWAY
      </div>
    </div>
  );
}
