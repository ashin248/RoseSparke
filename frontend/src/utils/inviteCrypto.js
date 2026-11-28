/**
 * RoseSparke VIP Host Invite Formatting & WhatsApp Dispatch Utilities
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
 * Cleans phone number for WhatsApp wa.me link (digits only, no '+' or spaces)
 */
export function cleanPhoneNumberForWhatsApp(phone) {
  return String(phone || "").replace(/\D/g, "");
}

/**
 * Builds the official RoseSparke WhatsApp invitation message & wa.me URL
 */
export function buildWhatsAppInviteUrl({ phone, cleanPhone, nameNote, inviteUrl, validity }) {
  const targetPhone = cleanPhone || cleanPhoneNumberForWhatsApp(phone);
  const nameGreeting = nameNote ? ` *${nameNote.trim()}*` : "";
  const validityText = formatValidityLabel(validity);

  const message = [
    `✨ *RoseSparke Exclusive VIP Host Invitation* ✨`,
    ``,
    `Hello${nameGreeting}! You have been personally invited by the RoseSparke Administration to onboard as a Verified Service Provider / Host.`,
    ``,
    `🔒 *Your Secure One-Click Activation Link:*`,
    `${inviteUrl}`,
    ``,
    `💎 *Host Highlights:*`,
    `• Instant real-time UPI & Bank direct payouts`,
    `• Complete anonymity & high-paying VIP callers`,
    `• Flexible online / offline shift freedom`,
    ``,
    `⚠️ *Security Notice:* This link is encrypted and strictly registered to your mobile number (${phone}). ${validityText}.`,
    ``,
    `Tap the link above to complete your profile in 2 minutes and start earning! 🚀`,
  ]
    .filter(Boolean)
    .join("\n");

  return `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Builds WhatsApp message with direct host login credentials
 */
export function buildWhatsAppCredentialsUrl({ name, phone, pin, loginUrl }) {
  const cleanPhone = cleanPhoneNumberForWhatsApp(phone);
  const message = [
    `✨ *RoseSparke Creator Account Activated* ✨`,
    ``,
    `Hello ${name || "Creator"}! Your RoseSparke Host Workstation account is ready and activated.`,
    ``,
    `📱 *Registered Mobile:* ${phone}`,
    `🔑 *Security PIN:* ${pin || "Set by Admin"}`,
    `🌐 *Login Link:* ${loginUrl || "/host/login"}`,
    ``,
    `Keep your PIN safe. You can log into your workstation anytime to start receiving calls! 🚀`,
  ].join("\n");

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}
