import crypto from "crypto";

// Ephemeral per-process dev fallback (never a committed static secret literal)
const EPHEMERAL_DEV_INVITE_SECRET = crypto.randomBytes(32).toString("hex");
const EPHEMERAL_DEV_BANK_SECRET = crypto.randomBytes(32).toString("hex");

const MIN_PROD_SECRET_LENGTH = 32;
const INVITE_HKDF_SALT = "rosesparke-invite-salt-v2";
const INVITE_HKDF_INFO = "rosesparke-host-invite-aes256gcm-v2";
const INVITE_V2_AAD = Buffer.from("rosesparke-host-invite-v2", "utf8");

const BANK_ENC_PREFIX = "enc:v1:";
const BANK_HKDF_SALT = "rosesparke-bank-salt-v1";
const BANK_HKDF_INFO = "rosesparke-bank-account-aes256gcm-v1";
const BANK_V1_AAD = Buffer.from("rosesparke-bank-account-v1", "utf8");

let warnedMissingBankKeyInProd = false;

const KNOWN_PLACEHOLDER_INVITE_SECRETS = new Set([
  "rosesparke_vip_host_secure_invite_token_aes256_authkey_2026_x99_securevault",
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
  /^<.+>$/.test(value) ||
  /placeholder/i.test(value);

export function getInviteSecret() {
  const configured = String(process.env.INVITE_TOKEN_SECRET || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    if (
      isPlaceholderInviteSecret(configured) ||
      configured.length < MIN_PROD_SECRET_LENGTH
    ) {
      throw new Error(
        `Security configuration error: INVITE_TOKEN_SECRET must be at least ${MIN_PROD_SECRET_LENGTH} characters and non-default in production.`
      );
    }
    return configured;
  }

  return configured || EPHEMERAL_DEV_INVITE_SECRET;
}

function deriveInviteKeyV2(secret) {
  return Buffer.from(
    crypto.hkdfSync("sha256", secret, INVITE_HKDF_SALT, INVITE_HKDF_INFO, 32)
  );
}

function deriveInviteKeyLegacyV1(secret) {
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Generates an authenticated AES-256-GCM invite token (v2: HKDF-SHA256 + AAD).
 * Never embeds plaintext host PINs inside URL-transported invite tokens.
 */
export function generateEncryptedInviteToken(payload) {
  const completePayload = {
    phone: String(payload.phone || "").trim(),
    name: String(payload.nameNote || payload.name || "").trim(),
    created_at: Number(payload.created_at) || Date.now(),
    expires_at: Number(payload.expires_at) || Date.now() + 24 * 60 * 60 * 1000,
    salt: crypto.randomBytes(8).toString("hex"),
    role: "host",
    validity: payload.validity || "24h",
  };

  const key = deriveInviteKeyV2(getInviteSecret());
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(INVITE_V2_AAD);

  const jsonStr = JSON.stringify(completePayload);
  let encrypted = cipher.update(jsonStr, "utf8");
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  const tag = cipher.getAuthTag();

  // Prefix version 0x02 + 12-byte IV + 16-byte tag + ciphertext
  const combined = Buffer.concat([Buffer.from([0x02]), iv, tag, encrypted]);
  return combined.toString("base64url");
}

function decryptAesGcmLayout(key, iv, tag, encrypted, aad = null) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  if (aad) {
    decipher.setAAD(aad);
  }
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(encrypted, null, "utf8");
  decrypted += decipher.final("utf8");
  return JSON.parse(decrypted);
}

/**
 * Decrypts an invite token (supports v2 HKDF+AAD AES-256-GCM and legacy v1 Node/WebCrypto AES-256-GCM).
 * Unauthenticated XOR fallback tokens are permanently rejected.
 */
export function decryptInviteToken(token) {
  const secret = getInviteSecret();
  try {
    if (!token || typeof token !== "string") {
      return { success: false, error: "Empty token" };
    }

    const buffer = Buffer.from(token, "base64url");
    if (buffer.length < 29) {
      return { success: false, error: "Malformed AES-GCM token" };
    }

    const version = buffer[0];
    const iv = buffer.subarray(1, 13);

    if (version === 0x02) {
      const key = deriveInviteKeyV2(secret);
      const tag = buffer.subarray(13, 29);
      const encrypted = buffer.subarray(29);
      const payload = decryptAesGcmLayout(key, iv, tag, encrypted, INVITE_V2_AAD);
      return { success: true, payload };
    }

    if (version === 0x01) {
      const key = deriveInviteKeyLegacyV1(secret);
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
    }

    return { success: false, error: "Unsupported token version" };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function getBankEncryptionKey() {
  const dedicated = String(process.env.BANK_ENCRYPTION_KEY || "").trim();
  const isProd = process.env.NODE_ENV === "production";

  if (
    dedicated &&
    !/^your_/i.test(dedicated) &&
    !/^<.+>$/.test(dedicated) &&
    !/placeholder/i.test(dedicated)
  ) {
    if (isProd && dedicated.length < MIN_PROD_SECRET_LENGTH) {
      throw new Error(
        `Security configuration error: BANK_ENCRYPTION_KEY must be at least ${MIN_PROD_SECRET_LENGTH} characters in production.`
      );
    }
    return Buffer.from(
      crypto.hkdfSync("sha256", dedicated, BANK_HKDF_SALT, BANK_HKDF_INFO, 32)
    );
  }

  // Fallback to domain-separated HKDF subkey derived from JWT_SECRET (or ephemeral dev key)
  const fallbackSecret = String(process.env.JWT_SECRET || "").trim();
  if (isProd) {
    if (!fallbackSecret || fallbackSecret.length < MIN_PROD_SECRET_LENGTH) {
      throw new Error(
        "Security configuration error: BANK_ENCRYPTION_KEY (or strong JWT_SECRET) is required for bank encryption in production."
      );
    }
    if (!warnedMissingBankKeyInProd) {
      warnedMissingBankKeyInProd = true;
      console.warn(
        "[Security Warning] BANK_ENCRYPTION_KEY is not explicitly set; deriving AES-256-GCM bank encryption subkey via HKDF from JWT_SECRET. Configure a dedicated BANK_ENCRYPTION_KEY for key isolation."
      );
    }
    return Buffer.from(
      crypto.hkdfSync("sha256", fallbackSecret, BANK_HKDF_SALT, BANK_HKDF_INFO, 32)
    );
  }

  const devMaterial = fallbackSecret || EPHEMERAL_DEV_BANK_SECRET;
  return Buffer.from(
    crypto.hkdfSync("sha256", devMaterial, BANK_HKDF_SALT, BANK_HKDF_INFO, 32)
  );
}

export function isEncryptedBankAccount(value) {
  return typeof value === "string" && value.startsWith(BANK_ENC_PREFIX);
}

/**
 * Encrypts a bank account number at rest using AES-256-GCM with domain-separated HKDF key & AAD.
 * Idempotent: returns already-encrypted values untouched.
 */
export function encryptBankAccount(plainValue) {
  const clean = typeof plainValue === "string" ? plainValue.trim() : "";
  if (!clean) return "";
  if (isEncryptedBankAccount(clean)) return clean;

  const key = getBankEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(BANK_V1_AAD);

  const encrypted = Buffer.concat([
    cipher.update(clean, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${BANK_ENC_PREFIX}${Buffer.concat([iv, tag, encrypted]).toString("base64url")}`;
}

/**
 * Decrypts an encrypted bank account number.
 * Backward-compatible: transparently returns legacy plaintext values stored prior to encryption rollout.
 */
export function decryptBankAccount(storedValue) {
  const clean = typeof storedValue === "string" ? storedValue.trim() : "";
  if (!clean) return "";
  if (!isEncryptedBankAccount(clean)) {
    return clean;
  }

  try {
    const raw = Buffer.from(clean.slice(BANK_ENC_PREFIX.length), "base64url");
    if (raw.length < 29) return "";
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = getBankEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(BANK_V1_AAD);
    decipher.setAuthTag(tag);
    let decrypted = decipher.update(ciphertext, null, "utf8");
    decrypted += decipher.final("utf8");
    return decrypted.trim();
  } catch (err) {
    console.error("[CryptoHelper] Failed to decrypt bank account value:", err.message);
    return "";
  }
}

export function getBankAccountLast4(rawOrEncrypted) {
  const decrypted = decryptBankAccount(rawOrEncrypted);
  if (!decrypted) return "";
  return decrypted.length <= 4 ? decrypted : decrypted.slice(-4);
}

export default {
  getInviteSecret,
  generateEncryptedInviteToken,
  decryptInviteToken,
  isEncryptedBankAccount,
  encryptBankAccount,
  decryptBankAccount,
  getBankAccountLast4,
};
