
import React from "react";
import {
  X,
  Camera,
  Upload,
  RotateCcw,
  Check,
  AlertTriangle,
  Lock,
  Eye,
  EyeOff,
} from "lucide-react";

import {
  DEFAULT_APP_AVATAR,
  compressImageFileToDataUrl,
} from "../../../utils/imageUpload";

/**
 * RoseSparke Profile Editor Component
 *
 * Provides modals for:
 * - Updating host profile photo
 * - Changing security login PIN
 */
export function ProfileEditor({
  // Photo modal props
  showPhotoModal,
  setShowPhotoModal,
  photoDraft,
  setPhotoDraft,
  photoError,
  setPhotoError,
  isUploadingHostPhoto,
  setIsUploadingHostPhoto,
  photoSuccessToast = false,
  onSavePhoto,

  // PIN modal props
  showChangePinModal,
  setShowChangePinModal,
  currentPinInput = "",
  setCurrentPinInput,
  newPinInput,
  setNewPinInput,
  confirmPinInput,
  setConfirmPinInput,
  showNewPin,
  setShowNewPin,
  pinChangeError,
  pinSuccessToast = false,
  onChangePinSubmit,
}) {
  const handlePhotoUpload = async (event) => {
    const file = event.target.files?.[0];

    // Allow selecting the same file again.
    event.target.value = "";

    if (!file || isUploadingHostPhoto) {
      return;
    }

    setPhotoError?.("");
    setIsUploadingHostPhoto?.(true);

    try {
      const dataUrl = await compressImageFileToDataUrl(file);

      setPhotoDraft?.(dataUrl);
    } catch (error) {
      setPhotoError?.(
        error?.message || "Failed to process image."
      );
    } finally {
      setIsUploadingHostPhoto?.(false);
    }
  };

  const handleResetPhoto = () => {
    setPhotoError?.("");
    setPhotoDraft?.(DEFAULT_APP_AVATAR);
  };

  const handlePinSubmit = (event) => {
    event.preventDefault();

    if (typeof onChangePinSubmit === "function") {
      onChangePinSubmit(event);
    }
  };

  return (
    <>
      {(photoSuccessToast || pinSuccessToast) && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 top-16 z-50 mx-auto flex max-w-xs items-center justify-center gap-2 rounded-2xl border border-emerald-500/50 bg-emerald-950/95 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 shadow-2xl"
        >
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            {pinSuccessToast
              ? "Security PIN updated successfully."
              : "Profile photo updated successfully."}
          </span>
        </div>
      )}

      {/* 1. Profile Photo Upload Modal */}
      {showPhotoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-photo-title"
        >
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-fuchsia-500/40 bg-[#070712] p-5 text-left shadow-2xl shadow-fuchsia-950/60">
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/20 text-fuchsia-400">
                  <Camera className="h-4 w-4" />
                </div>

                <div>
                  <h3
                    id="profile-photo-title"
                    className="text-sm font-black text-white"
                  >
                    Profile Photo
                  </h3>

                  <p className="text-[10px] text-gray-400">
                    Update workstation picture
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowPhotoModal?.(false)}
                aria-label="Close photo editor"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Avatar Preview */}
            <div className="flex flex-col items-center justify-center space-y-2 py-2">
              <img
                key={photoDraft || DEFAULT_APP_AVATAR}
                src={photoDraft || DEFAULT_APP_AVATAR}
                alt="Host profile preview"
                className="h-24 w-24 rounded-full object-cover shadow-xl ring-4 ring-fuchsia-500/60"
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = DEFAULT_APP_AVATAR;
                }}
              />

              <span className="text-[10px] text-gray-400">
                Preview
              </span>
            </div>

            {/* Photo Error */}
            {photoError && (
              <div
                role="alert"
                className="flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-300"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />

                <span>{photoError}</span>
              </div>
            )}

            {/* File Upload */}
            <label
              className={`flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-gray-200 transition-colors ${
                isUploadingHostPhoto
                  ? "cursor-not-allowed opacity-50"
                  : "cursor-pointer hover:bg-white/10 hover:text-white"
              }`}
            >
              <Upload className="h-4 w-4 text-fuchsia-400" />

              <span>
                {isUploadingHostPhoto
                  ? "Compressing..."
                  : "Choose Image File"}
              </span>

              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={isUploadingHostPhoto}
                onChange={handlePhotoUpload}
              />
            </label>

            {/* Photo Actions */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleResetPhoto}
                disabled={isUploadingHostPhoto}
                title="Reset to default icon"
                className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-gray-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />

                <span>Reset</span>
              </button>

              <button
                type="button"
                onClick={onSavePhoto}
                disabled={isUploadingHostPhoto || !photoDraft}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-purple-600 py-2 text-xs font-bold text-white shadow-lg shadow-fuchsia-950/60 transition-all hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check className="h-4 w-4" />

                <span>
                  {isUploadingHostPhoto ? "Please wait..." : "Save Photo"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Security PIN Change Modal */}
      {showChangePinModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="security-pin-title"
        >
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-cyan-500/40 bg-[#070712] p-5 text-left shadow-2xl shadow-cyan-950/60">
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/20 text-cyan-400">
                  <Lock className="h-4 w-4" />
                </div>

                <div>
                  <h3
                    id="security-pin-title"
                    className="text-sm font-black text-white"
                  >
                    Security PIN
                  </h3>

                  <p className="text-[10px] text-gray-400">
                    Change your login PIN
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowChangePinModal?.(false)}
                aria-label="Close PIN editor"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* PIN Error */}
            {pinChangeError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />

                <span>{pinChangeError}</span>
              </div>
            )}

            {/* PIN Form */}
            <form
              onSubmit={handlePinSubmit}
              className="space-y-3"
            >
              {/* Current PIN */}
              <div>
                <label
                  htmlFor="current-security-pin"
                  className="mb-1 block text-[11px] font-semibold text-gray-200"
                >
                  Current Security PIN *
                </label>

                <input
                  id="current-security-pin"
                  type={showNewPin ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter current PIN"
                  value={currentPinInput}
                  onChange={(event) =>
                    setCurrentPinInput?.(event.target.value.slice(0, 32))
                  }
                  required
                  className="w-full rounded-xl border border-white/15 bg-[#0c0d1c] px-3 py-2 font-mono text-sm tracking-widest text-white outline-none transition-colors placeholder:text-gray-500 focus:border-cyan-500"
                />
              </div>

              {/* New PIN */}
              <div>
                <label
                  htmlFor="new-security-pin"
                  className="mb-1 block text-[11px] font-semibold text-gray-200"
                >
                  New Security PIN / Password (4–12 chars) *
                </label>

                <div className="relative">
                  <input
                    id="new-security-pin"
                    type={showNewPin ? "text" : "password"}
                    minLength={4}
                    maxLength={12}
                    autoComplete="new-password"
                    placeholder="Enter new PIN (4–12 chars)"
                    value={newPinInput}
                    onChange={(event) =>
                      setNewPinInput?.(event.target.value.slice(0, 12))
                    }
                    required
                    className="w-full rounded-xl border border-white/15 bg-[#0c0d1c] px-3 py-2 pr-10 font-mono text-sm tracking-widest text-white outline-none transition-colors placeholder:text-gray-500 focus:border-cyan-500"
                  />

                  <button
                    type="button"
                    onClick={() => setShowNewPin?.(!showNewPin)}
                    aria-label={
                      showNewPin ? "Hide PIN" : "Show PIN"
                    }
                    aria-pressed={Boolean(showNewPin)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-gray-400 hover:text-white"
                  >
                    {showNewPin ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Confirm PIN */}
              <div>
                <label
                  htmlFor="confirm-security-pin"
                  className="mb-1 block text-[11px] font-semibold text-gray-200"
                >
                  Confirm Security PIN *
                </label>

                <input
                  id="confirm-security-pin"
                  type={showNewPin ? "text" : "password"}
                  minLength={4}
                  maxLength={12}
                  autoComplete="new-password"
                  placeholder="Re-enter new PIN"
                  value={confirmPinInput}
                  onChange={(event) =>
                    setConfirmPinInput?.(event.target.value.slice(0, 12))
                  }
                  required
                  className="w-full rounded-xl border border-white/15 bg-[#0c0d1c] px-3 py-2 font-mono text-sm tracking-widest text-white outline-none transition-colors placeholder:text-gray-500 focus:border-cyan-500"
                />
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={
                  !currentPinInput ||
                  !newPinInput ||
                  !confirmPinInput ||
                  newPinInput.trim().length < 4 ||
                  newPinInput.trim() !== confirmPinInput.trim()
                }
                className="mt-2 w-full cursor-pointer rounded-full bg-gradient-to-r from-cyan-600 to-blue-600 py-2.5 text-xs font-bold text-white shadow-lg shadow-cyan-950/60 transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Update Security PIN
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export default ProfileEditor;
