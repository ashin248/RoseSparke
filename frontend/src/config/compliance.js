/**
 * RoseSparke Central Legal, Compliance & Public Contact Metadata
 *
 * Configure legal entity, registered address, and grievance officer details via frontend/.env (VITE_*).
 */

export const COMPLIANCE_INFO = {
  brandName: "RoseSparke",
  legalEntityName:
    (import.meta.env.VITE_COMPANY_LEGAL_NAME || "").trim() || "RoseSparke",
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
      "RoseSparke Grievance Desk",
    designation: "Designated Grievance Officer (IT Rules 2021)",
    phone: (import.meta.env.VITE_GRIEVANCE_OFFICER_PHONE || "").trim(),
    email:
      (import.meta.env.VITE_GRIEVANCE_EMAIL || "").trim() ||
      "grievance@rosesparke.com",
    address: (import.meta.env.VITE_COMPANY_ADDRESS || "").trim(),
  },
};

export default COMPLIANCE_INFO;
