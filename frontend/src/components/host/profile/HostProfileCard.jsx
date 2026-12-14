
import React from "react";
import { Camera, ShieldCheck, Languages } from "lucide-react";
import { DEFAULT_APP_AVATAR } from "../../../utils/imageUpload";
import { triggerHaptic } from "../../../utils/haptics";

/**
 * RoseSparke Host Profile Card Component
 *
 * Displays host profile information:
 * - Profile photo
 * - Name and phone number
 * - Online status
 * - Service preference
 * - Languages and bio
 * - Verification status
 */
export function HostProfileCard({
  activeHost,
  activeHostAvatar,
  onOpenPhotoModal,
}) {
  const isOnline = Boolean(
    activeHost?.online ?? activeHost?.isOnline ?? false
  );

  const hostName = activeHost?.name || "Host";
  const phone = activeHost?.phone;
  const rawServicePref = String(
    activeHost?.servicePreference || activeHost?.serviceType || "both"
  )
    .trim()
    .toLowerCase();

  const servicePreferenceLabel =
    rawServicePref.includes("both") ||
    (rawServicePref.includes("audio") && rawServicePref.includes("video"))
      ? "Audio & Video Calls"
      : rawServicePref.includes("audio")
        ? "Audio Calls"
        : rawServicePref.includes("video")
          ? "Video Calls"
          : "Audio & Video Calls";

  const languages = Array.isArray(activeHost?.languages)
    ? activeHost.languages.filter(
        (language) =>
          typeof language === "string" && language.trim()
      )
    : [];

  const bio =
    typeof activeHost?.bio === "string"
      ? activeHost.bio.trim()
      : "";

  const isVerified = Boolean(
    activeHost?.isVerified ?? activeHost?.verified ?? false
  );

  const handlePhotoClick = () => {
    triggerHaptic(10);
    onOpenPhotoModal?.();
  };

  return (
    <div className="space-y-4 rounded-3xl border border-white/10 bg-[#090b1c] p-4 shadow-xl sm:p-5">
      {/* Avatar and host identity */}
      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          <img
            key={activeHostAvatar || DEFAULT_APP_AVATAR}
            src={activeHostAvatar || DEFAULT_APP_AVATAR}
            alt={`${hostName} profile`}
            className="h-16 w-16 rounded-full object-cover shadow-lg ring-2 ring-fuchsia-500/60"
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = DEFAULT_APP_AVATAR;
            }}
          />

          <button
            type="button"
            onClick={handlePhotoClick}
            title="Change Photo"
            aria-label="Change profile photo"
            className="absolute bottom-0 right-0 cursor-pointer rounded-full bg-fuchsia-600 p-1.5 text-white shadow-md transition-transform hover:bg-fuchsia-500 active:scale-95"
          >
            <Camera
              className="h-3.5 w-3.5"
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Identity and status */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-base font-extrabold text-white">
              {hostName}
            </h3>

            {Number.isFinite(Number(activeHost?.age)) && Number(activeHost.age) >= 18 && (
              <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold text-gray-300">
                {Number(activeHost.age)} yrs
              </span>
            )}

            {isVerified && (
              <span
                className="shrink-0 rounded-full bg-emerald-500/20 p-0.5 text-emerald-400"
                title="Verified Host"
                aria-label="Verified Host"
              >
                <ShieldCheck
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                />
              </span>
            )}
          </div>

          <p className="break-all font-mono text-xs text-gray-400">
            {phone || "No phone linked"}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            {/* Online status */}
            <span
              className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                isOnline
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-700 bg-zinc-800 text-zinc-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isOnline
                    ? "animate-pulse bg-emerald-400"
                    : "bg-zinc-500"
                }`}
              />

              <span>{isOnline ? "Online" : "Offline"}</span>
            </span>

            {/* Service preference */}
            <span className="rounded-full border border-purple-500/30 bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-300">
              {servicePreferenceLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Languages and bio */}
      {(languages.length > 0 || bio) && (
        <div className="space-y-2 border-t border-white/10 pt-2 text-xs">
          {languages.length > 0 && (
            <div className="flex items-start gap-2 text-gray-300">
              <Languages
                className="mt-0.5 h-4 w-4 shrink-0 text-purple-400"
                aria-hidden="true"
              />

              <span className="shrink-0 text-gray-400">
                Languages:
              </span>

              <span className="font-semibold text-white">
                {languages.join(", ")}
              </span>
            </div>
          )}

          {bio && (
            <p className="break-words text-[11px] italic leading-relaxed text-gray-400">
              "{bio}"
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default HostProfileCard;
