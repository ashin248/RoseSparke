import React from "react";
import { CreditCard } from "lucide-react";

export default function HostBankDetails({
  gpayNumber,
  setGpayNumber,
  bankAccountName = "",
  setBankAccountName,
  bankAccount,
  setBankAccount,
  ifsc,
  setIfsc,
}) {
  return (
    <div className="space-y-3 pt-2">
      <h3 className="text-xs sm:text-sm font-bold text-[#00f2fe] uppercase tracking-wider flex items-center gap-2">
        <CreditCard className="w-4 h-4 text-[#00f2fe]" />
        <span>3. EARNINGS PAYOUT ACCOUNTS (UPI / BANK)</span>
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            GPay / UPI ID
          </label>
          <input
            type="text"
            placeholder="e.g., name@okaxis"
            value={gpayNumber}
            onChange={(e) => setGpayNumber(e.target.value)}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00f2fe]/60 font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            Account Holder Legal Name (As on Bank Passbook)
          </label>
          <input
            type="text"
            maxLength={120}
            placeholder="Legal full name for Cashfree Payouts"
            value={bankAccountName}
            onChange={(e) => setBankAccountName?.(e.target.value)}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00f2fe]/60"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            Bank Account No.
          </label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Enter 9-18 digit account number"
            value={bankAccount}
            onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, "").slice(0, 18))}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00f2fe]/60 font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            Bank IFSC Code
          </label>
          <input
            type="text"
            maxLength={11}
            placeholder="e.g., SBIN0001234"
            value={ifsc}
            onChange={(e) => setIfsc(e.target.value.toUpperCase())}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00f2fe]/60 font-mono uppercase"
          />
        </div>
      </div>
    </div>
  );
}
