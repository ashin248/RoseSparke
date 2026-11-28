/**
 * Host Registration & Invitation Validation Utilities
 * Strictly enforces Indian mobile numbers, age limits, and PIN complexity.
 */

export function sanitizeDigits(val) {
  return String(val || "").replace(/\D/g, "");
}

export function validateIndianMobile(phone) {
  const digits = sanitizeDigits(phone);
  return digits.length === 10 && /^[6-9]\d{9}$/.test(digits);
}

export function validateAge(age) {
  const num = Number(age);
  return !isNaN(num) && num >= 18 && num <= 99;
}

export function validatePin(pin) {
  const clean = String(pin || "").trim();
  return clean.length >= 4 && clean.length <= 12;
}

export function validateHostRegistration({ name, age, phone, selectedLanguages, pin }) {
  const cleanName = String(name || "").trim();
  if (!cleanName) {
    return { isValid: false, error: "Please enter the provider's Nickname." };
  }

  if (!validateAge(age)) {
    return { isValid: false, error: "Only providers aged 18 and above can be registered." };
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

  if (!validatePin(pin)) {
    return { isValid: false, error: "Please set a Security PIN of at least 4 digits." };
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
