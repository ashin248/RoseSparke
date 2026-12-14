import React from "react";
import { User } from "lucide-react";
import HostImageUpload from "./HostImageUpload";

export default function HostDetailsForm({
  name,
  setName,
  age,
  setAge,
  phone,
  setPhone,
  serviceType = "both",
  setServiceType,
  hostImage,
  isUploadingPhoto,
  onPhotoUpload,
  onResetPhoto,
}) {
  return (
    <div className="space-y-4">
      <h3 className="text-xs sm:text-sm font-bold text-[#00f2fe] uppercase tracking-wider flex items-center gap-2">
        <User className="w-4 h-4 text-[#00f2fe]" />
        <span>1. PROVIDER PROFILE DETAILS</span>
      </h3>

      {/* Profile Photo Upload */}
      <HostImageUpload
        hostImage={hostImage}
        isUploadingPhoto={isUploadingPhoto}
        onPhotoUpload={onPhotoUpload}
        onResetPhoto={onResetPhoto}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            Nickname <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            placeholder="Enter nickname"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00f2fe]/60 transition-colors"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            Age (Min 18) <span className="text-red-500">*</span>
          </label>
          <input
            type="number"
            required
            min={18}
            max={99}
            placeholder="Enter age"
            value={age}
            onChange={(e) => setAge(e.target.value)}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00f2fe]/60 transition-colors font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-gray-300 mb-1.5">
            Mobile Number (India Only) <span className="text-red-500">*</span>
          </label>
          <div className="flex items-center bg-[#0b0b17] border border-[#23233b] focus-within:border-[#00f2fe]/60 rounded-xl px-4 py-3 gap-2.5 transition-colors">
            <div className="flex items-center gap-1.5 text-xs font-bold text-gray-200 font-mono shrink-0 pr-2.5 border-r border-white/10 select-none">
              <span>🇮🇳</span>
              <span>+91</span>
            </div>
            <input
              type="tel"
              inputMode="numeric"
              pattern="[0-9]{10}"
              required
              maxLength={10}
              placeholder="Enter 10-digit mobile number"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              className="w-full bg-transparent text-sm text-white placeholder-gray-500 focus:outline-none font-mono"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="register-host-service-type"
            className="block text-xs font-semibold text-gray-300 mb-1.5"
          >
            Service Type <span className="text-red-500">*</span>
          </label>
          <select
            id="register-host-service-type"
            value={serviceType}
            onChange={(e) => setServiceType?.(e.target.value)}
            className="w-full px-4 py-3 rounded-xl bg-[#0b0b17] border border-[#23233b] text-sm text-white focus:outline-none focus:border-[#00f2fe]/60 transition-colors cursor-pointer"
          >
            <option value="both">Both (Audio &amp; Video Calls)</option>
            <option value="audio">Audio Call Only</option>
            <option value="video">Video Call Only</option>
          </select>
        </div>
      </div>
    </div>
  );
}
