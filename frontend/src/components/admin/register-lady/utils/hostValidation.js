/**
 * Host Registration & Invitation Validation Utilities
 * Strictly enforces Indian mobile numbers, age limits, payout format, and PIN complexity.
 */
import {
  IFSC_REGEX,
  BANK_ACCOUNT_REGEX,
  UPI_VPA_REGEX,
} from "../../../../utils/payoutValidation";

export function sanitizeDigits(val) {
  return String(val || "").replace(/\D/g, "");
}

export function validateIndianMobile(phone) {
  const digits = sanitizeDigits(phone);
  return digits.length === 10 && /^[6-9]\d{9}$/.test(digits);
}

export function validateAge(age) {
  const trimmed = String(age ?? "").trim();
  if (!trimmed) return false;
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 18 && num <= 99;
}

export function validatePin(pin) {
  const clean = String(pin || "").trim();
  return clean.length >= 4 && clean.length <= 12;
}

export function validateHostRegistration({
  name,
  age,
  phone,
  selectedLanguages,
  pin,
  gpayNumber,
  bankAccountName,
  bankAccount,
  ifsc,
}) {
  const cleanName = String(name || "").trim();
  if (!cleanName) {
    return { isValid: false, error: "Please enter the host's Nickname." };
  }

  if (!validateAge(age)) {
    return {
      isValid: false,
      error: "Age must be a whole number between 18 and 99.",
    };
  }

  if (!validateIndianMobile(phone)) {
    return {
      isValid: false,
      error: "Please enter a valid 10-digit Indian Mobile Number starting with 6, 7, 8, or 9.",
    };
  }

  if (!Array.isArray(selectedLanguages) || selectedLanguages.length === 0) {
    return { isValid: false, error: "Please select at least one language spoken." };
  }

  const cleanUpi = String(gpayNumber || "").trim();
  const cleanBankName = String(bankAccountName || "").trim();
  const cleanBank = String(bankAccount || "").trim();
  const cleanIfsc = String(ifsc || "").trim().toUpperCase();

  if (cleanBank && cleanBankName && cleanBankName.length < 2) {
    return {
      isValid: false,
      error: "Account holder legal name must be at least 2 characters.",
    };
  }

  if (cleanUpi && !UPI_VPA_REGEX.test(cleanUpi)) {
    return {
      isValid: false,
      error: "Please enter a valid UPI ID (e.g., name@okaxis) or leave it blank.",
    };
  }

  if ((cleanBank && !cleanIfsc) || (!cleanBank && cleanIfsc)) {
    return {
      isValid: false,
      error: "Please provide both Bank Account Number and Bank IFSC Code together.",
    };
  }

  if (cleanBank && !BANK_ACCOUNT_REGEX.test(cleanBank)) {
    return {
      isValid: false,
      error: "Bank account number must be 9 to 18 digits.",
    };
  }

  if (cleanIfsc && !IFSC_REGEX.test(cleanIfsc)) {
    return {
      isValid: false,
      error: "Please enter a valid 11-character Bank IFSC code (e.g., SBIN0001234).",
    };
  }

  if (!validatePin(pin)) {
    return {
      isValid: false,
      error: "Security PIN must be between 4 and 12 characters.",
    };
  }

  return { isValid: true, error: null };
}

export function validateInviteGeneration({ invitePhone }) {
  if (!validateIndianMobile(invitePhone)) {
    return {
      isValid: false,
      error: "Please enter a valid 10-digit Indian Mobile Number starting with 6, 7, 8, or 9.",
    };
  }

  return { isValid: true, error: null };
}
