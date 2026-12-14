/**
 * RoseSparke Host Profile Page
 * Dedicated page for viewing and editing host profile information
 * (name, age, bio, spoken languages, and private recovery email).
 */

import React, { useState, useEffect, useMemo } from "react";
import {
  User,
  ArrowLeft,
  Camera,
  Lock,
  Check,
  AlertCircle,
  Save,
  Languages,
  Mail,
  Sparkles,
} from "lucide-react";
import { useHostWorkspace } from "../../context/HostWorkspaceContext";
import HostProfileCard from "../../components/host/profile/HostProfileCard";
import { triggerHaptic } from "../../utils/haptics";

const LANGUAGES_LIST = [
  "Malayalam",
  "English",
  "Tamil",
  "Hindi",
  "Kannada",
  "Telugu",
  "Marathi",
  "Bengali",
  "Gujarati",
  "Punjabi",
  "Urdu",
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function HostProfile() {
  const d = useHostWorkspace();
  const activeHost = d.activeHost;
  const updateHostProfile = d.store?.updateHostProfile;

  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [bio, setBio] = useState("");
  const [email, setEmail] = useState("");
  const [selectedLanguages, setSelectedLanguages] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");

  // Sync form state whenever the loaded host record changes
  useEffect(() => {
    if (!activeHost?.id) return;
    setName(String(activeHost.name || ""));
    setAge(activeHost.age !== undefined && activeHost.age !== null ? String(activeHost.age) : "");
    setBio(String(activeHost.bio || ""));
    setEmail(String(activeHost.email || ""));
    setSelectedLanguages(
      Array.isArray(activeHost.languages)
        ? activeHost.languages.filter((l) => typeof l === "string" && l.trim())
        : []
    );
  }, [
    activeHost?.id,
    activeHost?.name,
    activeHost?.age,
    activeHost?.bio,
    activeHost?.email,
    activeHost?.languages,
  ]);

  const availableLanguages = useMemo(() => {
    const merged = [...LANGUAGES_LIST];
    for (const lang of selectedLanguages) {
      if (lang && !merged.includes(lang)) {
        merged.push(lang);
      }
    }
    return merged;
  }, [selectedLanguages]);

  if (!activeHost?.id) return null;

  const handleToggleLanguage = (language) => {
    triggerHaptic(10);
    setSaveError("");
    setSaveSuccess("");
    setSelectedLanguages((prev) =>
      prev.includes(language) ? prev.filter((item) => item !== language) : [...prev, language]
    );
  };

  const handleSubmitProfile = async (event) => {
    event.preventDefault();
    if (isSaving) return;

    setSaveError("");
    setSaveSuccess("");

    const cleanName = name.trim();
    const numericAge = Number(age);
    const cleanBio = bio.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || cleanName.length > 80) {
      setSaveError("Display name must be between 1 and 80 characters.");
      triggerHaptic(20);
      return;
    }

    if (!Number.isInteger(numericAge) || numericAge < 18 || numericAge > 99) {
      setSaveError("Age must be a whole number between 18 and 99.");
      triggerHaptic(20);
      return;
    }

    if (selectedLanguages.length === 0) {
      setSaveError("Please select at least one spoken language.");
      triggerHaptic(20);
      return;
    }

    if (cleanBio.length > 500) {
      setSaveError("Bio cannot exceed 500 characters.");
      triggerHaptic(20);
      return;
    }

    if (cleanEmail && (cleanEmail.length > 160 || !EMAIL_REGEX.test(cleanEmail))) {
      setSaveError("Please enter a valid recovery email address or leave it blank.");
      triggerHaptic(20);
      return;
    }

    if (typeof updateHostProfile !== "function") {
      setSaveError("Profile update service is unavailable right now.");
      return;
    }

    setIsSaving(true);
    triggerHaptic(15);

    try {
      const res = await updateHostProfile(activeHost.id, {
        name: cleanName,
        age: numericAge,
        bio: cleanBio,
        languages: selectedLanguages,
        email: cleanEmail,
      });

      if (res?.success === false) {
        setSaveError(res.message || "Failed to update profile. Please try again.");
        triggerHaptic(20);
        return;
      }

      setSaveSuccess("Profile details saved and updated across RoseSparke!");
      triggerHaptic([15, 30]);
    } catch (err) {
      setSaveError(err?.message || "Failed to update profile. Please try again.");
      triggerHaptic(20);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="w-full space-y-4 p-2 sm:p-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              d.navigate("/host/dashboard");
            }}
            aria-label="Back to Dashboard"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-fuchsia-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Host Profile</h1>
          </div>
        </div>
      </div>

      {/* Live Profile Card Preview */}
      <HostProfileCard
        activeHost={activeHost}
        activeHostAvatar={d.activeHostAvatar}
        onOpenPhotoModal={d.openPhotoModal}
      />

      {/* Quick Settings Actions */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            d.openPhotoModal();
          }}
          className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 hover:border-fuchsia-500/40 text-left transition-all cursor-pointer flex items-center gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-fuchsia-500/15 text-fuchsia-400 flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <span className="text-xs font-bold text-white block">Profile Photo</span>
            <span className="text-[10px] text-gray-400 block">Change avatar image</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            d.openChangePinModal();
          }}
          className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 hover:border-cyan-500/40 text-left transition-all cursor-pointer flex items-center gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <span className="text-xs font-bold text-white block">Security PIN</span>
            <span className="text-[10px] text-gray-400 block">Update security PIN</span>
          </div>
        </button>
      </div>

      {/* Edit Profile Form */}
      <form
        onSubmit={handleSubmitProfile}
        className="rounded-3xl border border-white/10 bg-[#090b1c] p-4 sm:p-5 space-y-4 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-fuchsia-400" />
            <h2 className="text-sm font-black text-white tracking-tight">
              Edit Public Profile Details
            </h2>
          </div>
          <span className="text-[10px] text-gray-400">Visible in Discover</span>
        </div>

        {saveError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        {saveSuccess && (
          <div
            role="status"
            className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300 flex items-start gap-2"
          >
            <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{saveSuccess}</span>
          </div>
        )}

        {/* Display Name & Age */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="host-profile-name"
              className="block text-[11px] font-bold text-gray-300 mb-1.5"
            >
              Display Name <span className="text-pink-500">*</span>
            </label>
            <input
              id="host-profile-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (saveError) setSaveError("");
                if (saveSuccess) setSaveSuccess("");
              }}
              placeholder="Your creator display name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 focus:border-fuchsia-400 text-xs sm:text-sm text-white placeholder-gray-500 outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="host-profile-age"
              className="block text-[11px] font-bold text-gray-300 mb-1.5"
            >
              Age (18–99) <span className="text-pink-500">*</span>
            </label>
            <input
              id="host-profile-age"
              type="number"
              required
              min={18}
              max={99}
              step={1}
              value={age}
              onChange={(e) => {
                setAge(e.target.value);
                if (saveError) setSaveError("");
                if (saveSuccess) setSaveSuccess("");
              }}
              placeholder="23"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 focus:border-fuchsia-400 text-xs sm:text-sm text-white placeholder-gray-500 font-mono outline-none transition-colors"
            />
          </div>
        </div>

        {/* Bio */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="host-profile-bio" className="block text-[11px] font-bold text-gray-300">
              About Me / Bio
            </label>
            <span className="text-[10px] font-mono text-gray-500">{bio.length}/500</span>
          </div>
          <textarea
            id="host-profile-bio"
            rows={3}
            maxLength={500}
            value={bio}
            onChange={(e) => {
              setBio(e.target.value);
              if (saveError) setSaveError("");
              if (saveSuccess) setSaveSuccess("");
            }}
            placeholder="Share your vibe, hobbies, or conversation topics..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 focus:border-fuchsia-400 text-xs sm:text-sm text-white placeholder-gray-500 outline-none transition-colors resize-none leading-relaxed"
          />
        </div>

        {/* Spoken Languages */}
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-300">
            <Languages className="w-3.5 h-3.5 text-purple-400" />
            <span>
              Spoken Languages <span className="text-pink-500">*</span>
            </span>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {availableLanguages.map((language) => {
              const isSelected = selectedLanguages.includes(language);
              return (
                <button
                  key={language}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleToggleLanguage(language)}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                    isSelected
                      ? "bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white shadow-md border border-fuchsia-400/40"
                      : "bg-[#0c0d1c] border border-white/10 text-gray-400 hover:text-white"
                  }`}
                >
                  <span>{language}</span>
                  {isSelected && <Check className="w-3 h-3 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Private Recovery Email for Forgot PIN OTP */}
        <div className="pt-2 border-t border-white/10 space-y-1.5">
          <label
            htmlFor="host-profile-email"
            className="flex items-center justify-between gap-2 text-[11px] font-bold text-gray-300"
          >
            <span className="flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-cyan-400" />
              <span>Recovery Email (Optional • For Forgot PIN OTP)</span>
            </span>
            <span className="text-[10px] font-semibold text-cyan-300/80">Private</span>
          </label>
          <input
            id="host-profile-email"
            type="email"
            maxLength={160}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (saveError) setSaveError("");
              if (saveSuccess) setSaveSuccess("");
            }}
            placeholder="yourname@example.com (never shown to callers)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 focus:border-cyan-400 text-xs sm:text-sm text-white placeholder-gray-500 outline-none transition-colors"
          />
          <p className="text-[10px] text-gray-500">
            Adding a recovery email lets you reset your Security PIN instantly via 6-digit OTP if
            you ever forget it.
          </p>
        </div>

        {/* Save Button */}
        <button
          type="submit"
          disabled={isSaving}
          className="w-full py-2.5 px-5 rounded-full bg-gradient-to-r from-fuchsia-600 via-purple-600 to-indigo-600 hover:opacity-95 text-white font-extrabold text-xs shadow-lg shadow-purple-950/50 transition-all active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isSaving ? (
            <>
              <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>Saving Profile...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Save Profile Changes</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}

export default HostProfile;
