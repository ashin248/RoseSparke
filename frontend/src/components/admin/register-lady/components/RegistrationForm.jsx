import React from "react";
import { Link } from "react-router-dom";
import { Languages, Check, RefreshCw, User, AlertCircle } from "lucide-react";
import HostDetailsForm from "./HostDetailsForm";
import HostBankDetails from "./HostBankDetails";
import HostCredentialsForm from "./HostCredentialsForm";
import { LANGUAGES_LIST } from "../utils/hostFormatters";

export default function RegistrationForm({
  name,
  setName,
  age,
  setAge,
  phone,
  setPhone,
  serviceType,
  setServiceType,
  selectedLanguages,
  onToggleLanguage,
  gpayNumber,
  setGpayNumber,
  bankAccountName,
  setBankAccountName,
  bankAccount,
  setBankAccount,
  ifsc,
  setIfsc,
  pin,
  setPin,
  showPin,
  setShowPin,
  hostImage,
  isUploadingPhoto,
  onPhotoUpload,
  onResetPhoto,
  manualError,
  isManualSubmitting,
  onGenerateRandomPin,
  onSubmit,
}) {
  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {manualError && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-300 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{manualError}</span>
        </div>
      )}

      {/* 1. PROVIDER PROFILE DETAILS */}
      <HostDetailsForm
        name={name}
        setName={setName}
        age={age}
        setAge={setAge}
        phone={phone}
        setPhone={setPhone}
        serviceType={serviceType}
        setServiceType={setServiceType}
        hostImage={hostImage}
        isUploadingPhoto={isUploadingPhoto}
        onPhotoUpload={onPhotoUpload}
        onResetPhoto={onResetPhoto}
      />

      {/* 2. SPOKEN LANGUAGES */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs sm:text-sm font-bold text-[#00f2fe] uppercase tracking-wider flex items-center gap-2">
            <Languages className="w-4 h-4 text-[#00f2fe]" />
            <span>
              2. SPOKEN LANGUAGES <span className="text-red-500">*</span>
            </span>
          </h3>
          <span className="text-xs text-gray-400 font-medium">
            {selectedLanguages.length} Selected
          </span>
        </div>

        <p className="text-xs text-gray-400">
          Select all languages this creator is comfortable taking calls in.
        </p>

        <div className="flex flex-wrap gap-2 pt-1">
          {LANGUAGES_LIST.map((lang) => {
            const isSelected = selectedLanguages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                onClick={() => onToggleLanguage(lang)}
                className={`py-2 px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? "bg-gradient-to-r from-[#1d68ff] via-[#2563eb] to-[#7c3aed] text-white shadow-md shadow-blue-900/30"
                    : "bg-[#0e0e1c] border border-[#23233b] text-gray-300 hover:text-white hover:border-gray-500"
                }`}
              >
                <span>{lang}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. EARNINGS PAYOUT ACCOUNTS */}
      <HostBankDetails
        gpayNumber={gpayNumber}
        setGpayNumber={setGpayNumber}
        bankAccountName={bankAccountName}
        setBankAccountName={setBankAccountName}
        bankAccount={bankAccount}
        setBankAccount={setBankAccount}
        ifsc={ifsc}
        setIfsc={setIfsc}
      />

      {/* 4. CREATOR WORKSTATION PIN & PASSWORD */}
      <HostCredentialsForm
        pin={pin}
        setPin={setPin}
        showPin={showPin}
        setShowPin={setShowPin}
        onGenerateRandomPin={onGenerateRandomPin}
      />

      {/* BOTTOM ACTION BUTTONS */}
      <div className="pt-4 flex items-center justify-between gap-3">
        <Link
          to="/admin/dashboard"
          className="px-8 py-3.5 rounded-xl bg-[#0e0e1c] border border-[#23233b] text-white hover:bg-white/10 text-sm font-bold transition-all text-center"
        >
          Cancel
        </Link>

        <button
          type="submit"
          disabled={isManualSubmitting || isUploadingPhoto}
          className="flex-1 py-3.5 px-6 rounded-xl bg-gradient-to-r from-[#1d68ff] via-[#3b82f6] to-[#ec4899] hover:opacity-95 text-white font-bold text-sm shadow-[0_4px_25px_rgba(29,104,255,0.4)] flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
        >
          {isManualSubmitting ? (
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-white" />
              <span>Registering &amp; Activating...</span>
            </div>
          ) : (
            <>
              <User className="w-4 h-4" />
              <span>Register &amp; Activate Host</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
