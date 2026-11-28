import React from "react";
import { Upload, RotateCcw } from "lucide-react";
import { DEFAULT_APP_AVATAR, resolveAvatarSrc } from "../../../../utils/imageUpload";

export default function HostImageUpload({
  hostImage,
  isUploadingPhoto,
  onPhotoUpload,
  onResetPhoto,
}) {
  return (
    <div className="p-4 rounded-2xl bg-[#0b0b17] border border-[#23233b] flex flex-col sm:flex-row items-center gap-4">
      <img
        src={resolveAvatarSrc(hostImage)}
        onError={(e) => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = DEFAULT_APP_AVATAR;
        }}
        alt="Host Profile Preview"
        className="w-16 h-16 rounded-2xl object-cover border border-white/15 bg-black/40 shrink-0"
      />
      <div className="flex-1 text-center sm:text-left space-y-1">
        <p className="text-xs font-bold text-white">Profile Image (Optional)</p>
        <p className="text-[11px] text-gray-400">
          Upload any custom photo for this host. If left empty, the RoseSparke app icon will be used automatically.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <label
          className={`px-3.5 py-2 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-bold flex items-center gap-1.5 transition-colors ${
            isUploadingPhoto
              ? "opacity-50 cursor-not-allowed"
              : "hover:bg-cyan-500/25 cursor-pointer"
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{isUploadingPhoto ? "Processing..." : "Upload Photo"}</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={isUploadingPhoto}
            onChange={onPhotoUpload}
          />
        </label>
        {hostImage && (
          <button
            type="button"
            onClick={onResetPhoto}
            className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            title="Reset to RoseSparke app icon"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </div>
  );
}
