export const DEFAULT_APP_AVATAR = "/rosesparke.logoMain.png";

/**
 * Resolves an avatar/profile image URL, replacing missing values or legacy
 * stock placeholder URLs with the RoseSparke app icon.
 */
export function resolveAvatarSrc(src) {
  const trimmed = typeof src === "string" ? src.trim() : "";
  if (!trimmed || trimmed.includes("unsplash.com")) {
    return DEFAULT_APP_AVATAR;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:image/svg+xml") ||
    lower.startsWith("data:text/")
  ) {
    return DEFAULT_APP_AVATAR;
  }
  if (
    trimmed.startsWith("/") ||
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return DEFAULT_APP_AVATAR;
}

/**
 * Validates and compresses a user-selected image File into a lightweight
 * Data URL so it fits comfortably in localStorage and MongoDB payloads.
 */
export function compressImageFileToDataUrl(
  file,
  { maxSize = 480, quality = 0.82, maxInputBytes = 10 * 1024 * 1024 } = {}
) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("No image file selected."));
      return;
    }
    if (file.type && !file.type.startsWith("image/")) {
      reject(new Error("Please choose a valid image file (PNG, JPG, WEBP)."));
      return;
    }
    if (file.size > maxInputBytes) {
      reject(new Error("Image is too large. Please select an image under 10 MB."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== "string") {
        reject(new Error("Invalid image data."));
        return;
      }

      // Preserve animated GIFs directly if compact (SVGs blocked for XSS safety)
      if (file.type === "image/gif" && file.size < 350 * 1024) {
        resolve(rawDataUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        try {
          const width = img.naturalWidth || img.width || maxSize;
          const height = img.naturalHeight || img.height || maxSize;
          const scale = Math.min(1, maxSize / Math.max(width, height));
          const targetW = Math.max(1, Math.round(width * scale));
          const targetH = Math.max(1, Math.round(height * scale));

          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const outputType = file.type === "image/png" && rawDataUrl.length < 180 * 1024
            ? "image/png"
            : "image/jpeg";
          const compressed = canvas.toDataURL(outputType, quality);
          resolve(compressed || rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
