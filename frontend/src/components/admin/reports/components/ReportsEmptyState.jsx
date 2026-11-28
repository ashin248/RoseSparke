import React from "react";
import { ShieldAlert } from "lucide-react";

export default function ReportsEmptyState() {
  return (
    <div className="p-12 rounded-3xl bg-[#0b0b1a]/60 border border-white/10 text-center space-y-3">
      <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-gray-500">
        <ShieldAlert className="w-7 h-7" />
      </div>
      <h3 className="text-base font-bold text-white">No Incident Reports Found</h3>
      <p className="text-xs text-gray-400 max-w-sm mx-auto">
        No abuse reports match your current filter criteria. Clean safety ledger!
      </p>
    </div>
  );
}
