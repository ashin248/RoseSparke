/**
 * RoseSparke Host Invite Formatting & WhatsApp Dispatch Utilities
 * Invite tokens and expirations are generated and validated exclusively on the backend.
 */

/**
 * Formats link validity selector value into human label
 */
export function formatValidityLabel(validity) {
  switch (validity) {
    case "24h":
      return "Valid for 24 Hours";
    case "48h":
      return "Valid for 48 Hours";
    case "7d":
      return "Valid for 7 Days";
    case "onetime":
      return "One-Time Use (Expires upon completion)";
    default:
      return "Valid for 24 Hours";
  }
}

/**
 * Cleans phone number for WhatsApp wa.me link (digits only with India 91 prefix for 10-digit numbers)
 */
export function cleanPhoneNumberForWhatsApp(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

/**
 * Builds the official RoseSparke WhatsApp invitation message & wa.me URL
 */
export function buildWhatsAppInviteUrl({ phone, cleanPhone, nameNote, inviteUrl, validity }) {
  const targetPhone = cleanPhoneNumberForWhatsApp(cleanPhone || phone);
  const nameGreeting = nameNote ? ` *${nameNote.trim()}*` : "";
  const validityText = formatValidityLabel(validity);
  const phoneLabel = phone ? ` (${phone})` : "";

  const lines = [
    `✨ *RoseSparke Host Invitation* ✨`,
    ``,
    `Hello${nameGreeting}! You have been invited by the RoseSparke Administration to onboard as a Host.`,
    ``,
    `🔒 *Your Secure Onboarding Link:*`,
    `${inviteUrl || ""}`,
    ``,
    `💎 *Host Highlights:*`,
    `• Direct UPI & Bank payouts (subject to platform limits & review)`,
    `• Private voice & video calling experience`,
    `• Flexible online / offline shift availability`,
    ``,
    `⚠️ *Security Notice:* This invite link is registered to your mobile number${phoneLabel}. ${validityText}.`,
    ``,
    `Tap the link above to complete your profile and get started!`,
  ];

  const message = lines.join("\n");
  return `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Builds WhatsApp activation notice WITHOUT embedding plaintext PINs in URL query strings.
 */
export function buildWhatsAppCredentialsUrl({ name, phone, loginUrl }) {
  const cleanPhone = cleanPhoneNumberForWhatsApp(phone);
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "";
  const resolvedLoginUrl =
    loginUrl && /^https?:\/\//i.test(loginUrl)
      ? loginUrl
      : `${origin}${loginUrl || "/host/login"}`;

  const message = [
    `✨ *RoseSparke Host Account Activated* ✨`,
    ``,
    `Hello ${name || "Host"}! Your RoseSparke Host Workstation account is ready and activated.`,
    ``,
    `📱 *Registered Mobile:* ${phone || "Registered mobile"}`,
    `🔑 *Security PIN:* Please use the PIN shared securely by your administrator.`,
    `🌐 *Login Link:* ${resolvedLoginUrl}`,
    ``,
    `Keep your PIN private and update it from your Host Profile settings if needed.`,
  ].join("\n");

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}
