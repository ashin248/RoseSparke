/**
 * RoseSparke Central Legal, Compliance & Public Contact Metadata
 *
 * Configure legal entity and public contact details via frontend/.env (VITE_*).
 */

export const COMPLIANCE_INFO = {
  brandName: "RoseSparke",
  legalEntityName:
    (import.meta.env.VITE_COMPANY_LEGAL_NAME || "").trim() || "RoseSparke",
  companyAddress: (import.meta.env.VITE_COMPANY_ADDRESS || "").trim(),
  effectiveDate:
    (import.meta.env.VITE_LEGAL_EFFECTIVE_DATE || "").trim() ||
    "December 2026",
  supportEmail:
    (import.meta.env.VITE_SUPPORT_EMAIL || "").trim() ||
    "rosesparke.official@gmail.com",
  legalEmail:
    (import.meta.env.VITE_LEGAL_EMAIL || "").trim() ||
    "legal@rosesparke.com",
  supportHours:
    (import.meta.env.VITE_SUPPORT_HOURS || "").trim() ||
    "Monday – Saturday, 10:00 AM – 7:00 PM IST",
};

export default COMPLIANCE_INFO;
