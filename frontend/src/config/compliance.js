/**
 * RoseSparke Central Legal, Compliance & Public Contact Metadata
 *
 * All placeholder fields below can be populated via frontend/.env (VITE_*)
 * before submitting to Cashfree Merchant KYC and Google OAuth verification.
 */

export const COMPLIANCE_INFO = {
  brandName: "RoseSparke",
  legalEntityName:
    (import.meta.env.VITE_COMPANY_LEGAL_NAME || "").trim() ||
    "[Legal Business Entity Name]",
  effectiveDate:
    (import.meta.env.VITE_LEGAL_EFFECTIVE_DATE || "").trim() ||
    "December 2026",
  supportEmail:
    (import.meta.env.VITE_SUPPORT_EMAIL || "").trim() ||
    "support@rosesparke.com",
  grievanceEmail:
    (import.meta.env.VITE_GRIEVANCE_EMAIL || "").trim() ||
    "grievance@rosesparke.com",
  legalEmail:
    (import.meta.env.VITE_LEGAL_EMAIL || "").trim() ||
    "legal@rosesparke.com",
  supportHours:
    (import.meta.env.VITE_SUPPORT_HOURS || "").trim() ||
    "Monday – Saturday, 10:00 AM – 7:00 PM IST",
  grievanceOfficer: {
    name:
      (import.meta.env.VITE_GRIEVANCE_OFFICER_NAME || "").trim() ||
      "[Grievance Officer Full Name]",
    designation: "Designated Grievance Officer (IT Rules 2021)",
    phone:
      (import.meta.env.VITE_GRIEVANCE_OFFICER_PHONE || "").trim() ||
      "[+91-XXXXXXXXXX]",
    email:
      (import.meta.env.VITE_GRIEVANCE_EMAIL || "").trim() ||
      "grievance@rosesparke.com",
    address:
      (import.meta.env.VITE_COMPANY_ADDRESS || "").trim() ||
      "[Registered Office Street Address, City, State, PIN Code, India]",
  },
};

export const FALLBACK_PUBLIC_COIN_PACKS = [
  { id: 1, label: "Starter", priceINR: 29, coins: 150, audioTimeShort: "3m", videoTimeShort: "1m 40s" },
  { id: 2, label: "Basic", priceINR: 59, coins: 320, audioTimeShort: "6m 24s", videoTimeShort: "3m 33s" },
  { id: 3, label: "Popular", priceINR: 99, coins: 580, audioTimeShort: "11m 36s", videoTimeShort: "6m 26s", highlight: true },
  { id: 4, label: "Value", priceINR: 199, coins: 1250, audioTimeShort: "25m", videoTimeShort: "13m 53s" },
  { id: 5, label: "Pro", priceINR: 499, coins: 3300, audioTimeShort: "66m", videoTimeShort: "36m 40s" },
  { id: 6, label: "VIP", priceINR: 999, coins: 7200, audioTimeShort: "144m", videoTimeShort: "80m" },
  { id: 7, label: "Elite", priceINR: 1999, coins: 16000, audioTimeShort: "320m", videoTimeShort: "177m" },
];

export default COMPLIANCE_INFO;
