import React from "react";
import { KeyRound, Lock, Eye, EyeOff } from "lucide-react";

export default function HostCredentialsForm({
  pin,
  setPin,
  showPin,
  setShowPin,
  onGenerateRandomPin,
}) {
  return (
    <div className="space-y-3 pt-2">
      <div className="flex items-center justify-between">
        <h3 className="text-xs sm:text-sm font-bold text-amber-400 uppercase tracking-wider flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-amber-400" />
          <span>
            4. CREATOR WORKSTATION PIN &amp; PASSWORD <span className="text-red-500">*</span>
          </span>
        </h3>
        <button
          type="button"
          onClick={onGenerateRandomPin}
          className="text-[11px] font-bold text-amber-300 hover:text-amber-200 bg-amber-500/15 border border-amber-500/30 px-3 py-1 rounded-lg transition-colors cursor-pointer"
        >
          Generate Random PIN
        </button>
      </div>

      <p className="text-xs text-gray-400">
        Set a 4 to 12 character/digit security PIN or password for this creator. The creator will need this PIN + Mobile number to log into their workstation (<span className="text-cyan-400 font-mono">/host/login</span>). You can WhatsApp or call them with this PIN.
      </p>

      <div className="max-w-md">
        <label className="block text-xs font-semibold text-gray-300 mb-1.5">
          Security PIN / Password <span className="text-red-500">*</span>
        </label>
        <div className="flex items-center bg-[#0b0b17] border border-[#23233b] focus-within:border-amber-400/70 rounded-xl px-4 py-3 gap-3 transition-colors">
          <Lock className="w-5 h-5 text-gray-400 shrink-0" />
          <input
            type={showPin ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={4}
            maxLength={12}
            placeholder="Enter 4–12 digit PIN or password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="w-full bg-transparent text-sm text-white placeholder-gray-500 focus:outline-none font-mono"
          />
          <button
            type="button"
            onClick={() => setShowPin(!showPin)}
            className="text-gray-400 hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Toggle PIN view"
          >
            {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
