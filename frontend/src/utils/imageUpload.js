export const DEFAULT_APP_AVATAR = "/rosesparke.logoMain.png";

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

/**
 * Resolves an avatar/profile image URL, replacing missing values, unsafe
 * protocols, or legacy stock placeholder URLs with the RoseSparke app icon.
 */
export function resolveAvatarSrc(src) {
  const trimmed = typeof src === "string" ? src.trim() : "";
  if (!trimmed || trimmed.includes("unsplash.com")) {
    return DEFAULT_APP_AVATAR;
  }
  const lower = trimmed.toLowerCase();
  if (
    trimmed.startsWith("//") ||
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
 * Validates and compresses a user-selected raster image File into a lightweight
 * Data URL. Blocks SVGs and non-image payloads for XSS safety.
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
    const normalizedType = String(file.type || "").toLowerCase();
    if (!normalizedType || !ALLOWED_IMAGE_MIME_TYPES.has(normalizedType)) {
      reject(new Error("Please choose a valid image file (PNG, JPG, WEBP, or GIF)."));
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
      if (
        typeof rawDataUrl !== "string" ||
        !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawDataUrl)
      ) {
        reject(new Error("Invalid or unsupported image data."));
        return;
      }

      // Preserve animated GIFs directly if compact
      if (normalizedType === "image/gif" && file.size < 350 * 1024) {
        resolve(rawDataUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error("Unable to decode the selected image file."));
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
            reject(new Error("Image processing is unavailable in this browser."));
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const outputType =
            normalizedType === "image/png" && rawDataUrl.length < 180 * 1024
              ? "image/png"
              : "image/jpeg";
          const compressed = canvas.toDataURL(outputType, quality);
          if (!compressed || !/^data:image\/(png|jpeg);base64,/i.test(compressed)) {
            reject(new Error("Failed to encode compressed image."));
            return;
          }
          resolve(compressed);
        } catch {
          reject(new Error("Failed to process image file."));
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
