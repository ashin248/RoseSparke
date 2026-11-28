import crypto from "crypto";

const DEV_INVITE_SECRET =
  "RoseSparke_VIP_Host_Secure_Invite_Token_AES256_AuthKey_2026_x99_SecureVault";

const KNOWN_PLACEHOLDER_INVITE_SECRETS = new Set([
  DEV_INVITE_SECRET.toLowerCase(),
  "your_invite_token_secret",
  "changeme",
  "default_invite_secret",
  "invite_secret_placeholder",
]);

const isPlaceholderInviteSecret = (value) =>
  !value ||
  KNOWN_PLACEHOLDER_INVITE_SECRETS.has(value.toLowerCase()) ||
  /_aes256_authkey_/i.test(value) ||
  /^your_/i.test(value) ||
  /placeholder/i.test(value);

export function getInviteSecret() {
  const configured = String(process.env.INVITE_TOKEN_SECRET || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    if (isPlaceholderInviteSecret(configured)) {
      throw new Error(
        "Security configuration error: INVITE_TOKEN_SECRET must be set to a strong non-default secret in production."
      );
    }
    return configured;
  }

  return configured || DEV_INVITE_SECRET;
}

/**
 * Generates an encrypted AES-256-GCM invite token for host registration
 */
export function generateEncryptedInviteToken(payload) {
  const completePayload = {
    phone: String(payload.phone || "").trim(),
    name: String(payload.nameNote || payload.name || "").trim(),
    pin: payload.pin ? String(payload.pin).trim() : null,
    created_at: Number(payload.created_at) || Date.now(),
    expires_at: Number(payload.expires_at) || Date.now() + 24 * 60 * 60 * 1000,
    salt: crypto.randomBytes(8).toString("hex"),
    role: "host",
    validity: payload.validity || "24h",
  };

  const key = crypto.createHash("sha256").update(getInviteSecret()).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  const jsonStr = JSON.stringify(completePayload);
  let encrypted = cipher.update(jsonStr, "utf8");
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  const tag = cipher.getAuthTag();

  // Prefix version 0x01 + 12-byte IV + 16-byte tag + ciphertext
  const combined = Buffer.concat([Buffer.from([0x01]), iv, tag, encrypted]);
  return combined.toString("base64url");
}

function decryptAesGcmLayout(key, iv, tag, encrypted) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(encrypted, null, "utf8");
  decrypted += decipher.final("utf8");
  return JSON.parse(decrypted);
}

/**
 * Decrypts an invite token (supports Node AES-GCM, WebCrypto AES-GCM, and non-prod LAN XOR fallback)
 */
export function decryptInviteToken(token) {
  const secret = getInviteSecret();
  try {
    if (!token) return { success: false, error: "Empty token" };

    const buffer = Buffer.from(token, "base64url");
    if (buffer.length < 2) {
      return { success: false, error: "Malformed token" };
    }

    const version = buffer[0];

    if (version === 0xfb && process.env.NODE_ENV !== "production") {
      const saltLen = buffer[1];
      if (buffer.length < 2 + saltLen) {
        return { success: false, error: "Malformed fallback token" };
      }
      const salt = buffer.subarray(2, 2 + saltLen).toString("utf8");
      const cipher = buffer.subarray(2 + saltLen);
      const keyBytes = Buffer.from(secret + salt, "utf8");
      const plainBytes = Buffer.alloc(cipher.length);
      for (let i = 0; i < cipher.length; i++) {
        plainBytes[i] = cipher[i] ^ keyBytes[i % keyBytes.length];
      }
      const payload = JSON.parse(plainBytes.toString("utf8"));
      return { success: true, payload };
    }

    if (version !== 0x01) {
      return { success: false, error: "Unsupported token version" };
    }

    if (buffer.length < 29) {
      return { success: false, error: "Malformed AES-GCM token" };
    }

    const key = crypto.createHash("sha256").update(secret).digest();
    const iv = buffer.subarray(1, 13);

    // 1. Try Node backend layout: [0x01][12B IV][16B tag][ciphertext]
    try {
      const tag = buffer.subarray(13, 29);
      const encrypted = buffer.subarray(29);
      const payload = decryptAesGcmLayout(key, iv, tag, encrypted);
      return { success: true, payload };
    } catch {
      // 2. Fallback to WebCrypto browser layout: [0x01][12B IV][ciphertext][16B tag]
      const encrypted = buffer.subarray(13, buffer.length - 16);
      const tag = buffer.subarray(buffer.length - 16);
      const payload = decryptAesGcmLayout(key, iv, tag, encrypted);
      return { success: true, payload };
    }
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export default {
  getInviteSecret,
  generateEncryptedInviteToken,
  decryptInviteToken,
};
