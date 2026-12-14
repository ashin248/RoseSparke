
import React, { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  RefreshCw,
  KeyRound,
  AlertCircle,
  Smartphone,
  User,
  Languages,
  Check,
  CreditCard,
  Zap,
  Upload,
  RotateCcw,
} from "lucide-react";

import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { normalizeHostData } from "../../context/store/storeDefaults";
import hostApi from "../../services/host/hostApi";
import { triggerHaptic } from "../../utils/haptics";
import { playConnectedSound } from "../../utils/soundEffects";
import {
  UPI_VPA_REGEX,
  BANK_ACCOUNT_REGEX,
  IFSC_REGEX,
} from "../../utils/payoutValidation";
import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
  compressImageFileToDataUrl,
} from "../../utils/imageUpload";
import Toast from "../Toast";

const LANGUAGES_LIST = [
  "Malayalam",
  "English",
  "Tamil",
  "Hindi",
  "Kannada",
  "Telugu",
  "Marathi",
  "Bengali",
  "Gujarati",
  "Punjabi",
  "Urdu",
];

const getErrorMessage = (error, fallback) =>
  typeof error?.message === "string" && error.message.trim()
    ? error.message
    : fallback;

const generateUnbiasedSixDigitPin = () => {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("Secure random generator unavailable.");
  }
  const range = 900000; // 100000..999999
  const maxValid = Math.floor(0xffffffff / range) * range;
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    globalThis.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= maxValid);
  return String(100000 + (val % range));
};

const HOST_INVITE_STORAGE_KEY = "rosesparke_host_invite_token";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const SERVICE_MODE_OPTIONS = [
  { id: "Audio Call", type: "audio", label: "Audio Only", desc: "Voice calls only" },
  { id: "Video Call", type: "video", label: "Video Only", desc: "Live camera calls" },
  { id: "Both", type: "both", label: "Audio & Video", desc: "Recommended • Max calls" },
];

function readStoredInviteToken() {
  try {
    return sessionStorage.getItem(HOST_INVITE_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function writeStoredInviteToken(value) {
  try {
    if (value) {
      sessionStorage.setItem(HOST_INVITE_STORAGE_KEY, value);
    } else {
      sessionStorage.removeItem(HOST_INVITE_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export default function HostJoin() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const urlInviteToken =
    searchParams.get("invite") || searchParams.get("token") || "";
  const [token] = useState(() => {
    if (urlInviteToken) {
      writeStoredInviteToken(urlInviteToken);
      return urlInviteToken;
    }
    return readStoredInviteToken();
  });

  const store = useRoseSparkeStore();

  const {
    setCurrentHost,
    loginHost,
  } = store;

  const isCompletingOnboardingRef = useRef(false);
  const hasValidatedTokenRef = useRef(null);
  const redirectTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  // Invite validation
  const [isValidating, setIsValidating] = useState(true);
  const [validationError, setValidationError] = useState("");
  const [isTransientValidationError, setIsTransientValidationError] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [isPhoneLocked, setIsPhoneLocked] = useState(false);

  // Registration form
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [bio, setBio] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [servicePreference, setServicePreference] = useState("Both");
  const [selectedLanguages, setSelectedLanguages] = useState([]);

  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  const [showPin, setShowPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);

  const [hostImage, setHostImage] = useState("");
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const [gpayNumber, setGpayNumber] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [ifsc, setIfsc] = useState("");

  const [agreedTerms, setAgreedTerms] = useState(false);

  // Submission state
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  // Validate invitation
  useEffect(() => {
    if (isCompletingOnboardingRef.current) return;
    if (hasValidatedTokenRef.current === token && validationAttempt === 0) return;

    let isMounted = true;

    const updateValidationError = (message, { transient = false } = {}) => {
      if (!isMounted) return;

      if (!transient) {
        hasValidatedTokenRef.current = token;
        writeStoredInviteToken("");
      }
      setIsTransientValidationError(transient);
      setValidationError(message);
      setIsValidating(false);
    };

    const applyInvite = (invite) => {
      if (!invite || typeof invite !== "object") {
        updateValidationError("Invalid invitation details.");
        return;
      }

      const status = String(invite.status || "").toLowerCase();

      if (invite.isUsed === true || status === "used") {
        updateValidationError(
          "This invitation link has already been used to register an account."
        );
        return;
      }

      if (status === "revoked") {
        updateValidationError(
          "This invitation link has been revoked by the Administrator."
        );
        return;
      }

      const expiresAt = invite.expiresAt ?? invite.expires_at;

      if (expiresAt) {
        const expiryTime = new Date(expiresAt).getTime();

        if (!Number.isFinite(expiryTime) || Date.now() > expiryTime) {
          updateValidationError(
            "This invitation link has expired. Please contact Admin for a fresh link."
          );
          return;
        }
      }

      const rawInvitePhone =
        typeof invite.phone === "string" ? invite.phone.trim() : "";
      const phoneDigits = rawInvitePhone.replace(/\D/g, "");
      const normalizedInvitePhone =
        phoneDigits.length === 12 && phoneDigits.startsWith("91")
          ? phoneDigits.slice(2)
          : rawInvitePhone || phoneDigits;

      const inviteName =
        typeof invite.nameNote === "string"
          ? invite.nameNote
          : typeof invite.name === "string"
            ? invite.name
            : "";

      if (!isMounted) return;

      hasValidatedTokenRef.current = token;
      setIsTransientValidationError(false);
      setValidationError("");
      setPhone(normalizedInvitePhone || rawInvitePhone);
      setIsPhoneLocked(Boolean(normalizedInvitePhone || rawInvitePhone));

      const normalizedName = inviteName.trim();
      if (normalizedName) {
        setName(normalizedName);
      }

      // Never prefill a plaintext PIN from an invitation.
      setPin("");
      setConfirmPin("");

      // Persist verified token in sessionStorage BEFORE removing query string so refresh keeps form alive
      writeStoredInviteToken(token);
      try {
        if (typeof window !== "undefined" && window.location.search) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch {
        // ignore
      }

      setIsValidating(false);
    };

    async function validateToken() {
      if (!token) {
        updateValidationError(
          "No invite token provided. Please use the official link shared by Admin."
        );
        return;
      }

      setIsValidating(true);
      setValidationError("");
      setIsTransientValidationError(false);

      if (typeof hostApi?.verifyInvite === "function") {
        try {
          const serverRes = await hostApi.verifyInvite(token);

          if (!isMounted) return;

          if (serverRes?.success === true) {
            applyInvite(serverRes.invite || serverRes.payload || serverRes);
            return;
          }

          if (serverRes && serverRes.success === false) {
            const serverMessage =
              typeof serverRes.message === "string" && serverRes.message.trim()
                ? serverRes.message.trim()
                : typeof serverRes.error === "string" && serverRes.error.trim()
                  ? serverRes.error.trim()
                  : "";

            const isTransientServerErr =
              typeof serverRes.status === "number" && serverRes.status >= 500;

            updateValidationError(
              serverMessage ||
                "Invalid or unavailable invitation link. Please request a new invite from Administrator.",
              { transient: isTransientServerErr }
            );
            return;
          }
        } catch {
          // Network unreachable — allow user to retry
        }

        if (!isMounted) return;
      }

      updateValidationError(
        "Unable to verify invitation link with server. Please check your connection and try again.",
        { transient: true }
      );
    }

    validateToken();

    return () => {
      isMounted = false;
    };
  }, [token, validationAttempt]);

  // Language selection
  const handleToggleLanguage = (language) => {
    triggerHaptic(10);

    setSelectedLanguages((previous) =>
      previous.includes(language)
        ? previous.filter((item) => item !== language)
        : [...previous, language]
    );
  };

  // Secure random PIN generation (unbiased 6-digit)
  const handleGenerateRandomPin = () => {
    try {
      const randomPin = generateUnbiasedSixDigitPin();

      setPin(randomPin);
      setConfirmPin(randomPin);
      setShowPin(true);

      triggerHaptic(15);

      setToast({
        message: "Secure 6-digit PIN generated. Please save it safely.",
        type: "success",
      });
    } catch {
      setFormError(
        "Unable to generate a secure PIN. Please enter one manually."
      );
    }
  };

  // Profile photo upload
  const handlePhotoUpload = async (event) => {
    const file = event.target.files?.[0];

    // Allow selecting the same file again.
    event.target.value = "";

    if (!file) return;

    setIsUploadingPhoto(true);
    setFormError("");

    try {
      const dataUrl = await compressImageFileToDataUrl(file);

      setHostImage(dataUrl);
      triggerHaptic(10);
    } catch (error) {
      setFormError(
        getErrorMessage(error, "Failed to load image.")
      );
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  // Registration submission
  const handleFormSubmit = async (event) => {
    event.preventDefault();

    if (isSubmitting || isUploadingPhoto) return;

    setFormError("");

    const cleanName = name.trim();
    const rawDigits = phone.replace(/\D/g, "");
    const cleanPhone =
      rawDigits.length === 12 && rawDigits.startsWith("91")
        ? rawDigits.slice(2)
        : rawDigits;
    const cleanPin = pin.trim();
    const cleanConfirm = confirmPin.trim();
    const cleanBio = bio.trim();
    const cleanRecoveryEmail = recoveryEmail.trim().toLowerCase();
    const cleanUpi = gpayNumber.trim();
    const cleanBankAccountName = bankAccountName.trim();
    const cleanBankAccount = bankAccount.trim();
    const cleanIfsc = ifsc.trim().toUpperCase();
    const numericAge = Number(age);

    if (!cleanName) {
      setFormError("Please enter your display Nickname.");
      triggerHaptic(20);
      return;
    }

    if (
      !Number.isInteger(numericAge) ||
      numericAge < 18 ||
      numericAge > 99
    ) {
      setFormError(
        "You must be between 18 and 99 years of age to register as a Host."
      );
      triggerHaptic(20);
      return;
    }

    if (cleanPhone.length < 10 || cleanPhone.length > 15) {
      setFormError("Please provide a valid Mobile Number (10–15 digits).");
      triggerHaptic(20);
      return;
    }

    if (selectedLanguages.length === 0) {
      setFormError("Please select at least one spoken language.");
      triggerHaptic(20);
      return;
    }

    if (cleanPin.length < 4 || cleanPin.length > 12) {
      setFormError(
        "Security PIN / Password must contain 4 to 12 characters."
      );
      triggerHaptic(20);
      return;
    }

    if (cleanPin !== cleanConfirm) {
      setFormError(
        "Security PIN and Confirmation PIN do not match."
      );
      triggerHaptic(20);
      return;
    }

    if (cleanRecoveryEmail && (cleanRecoveryEmail.length > 160 || !EMAIL_REGEX.test(cleanRecoveryEmail))) {
      setFormError("Please enter a valid recovery email address or leave it blank.");
      triggerHaptic(20);
      return;
    }

    if (cleanBio.length > 500) {
      setFormError("Bio cannot exceed 500 characters.");
      triggerHaptic(20);
      return;
    }

    if (cleanUpi && !UPI_VPA_REGEX.test(cleanUpi)) {
      setFormError(
        "Please enter a valid UPI ID (e.g., yourname@okaxis) or leave it blank."
      );
      triggerHaptic(20);
      return;
    }

    if (Boolean(cleanBankAccount) !== Boolean(cleanIfsc)) {
      setFormError(
        "Please provide both Bank Account Number and IFSC code, or leave both blank."
      );
      triggerHaptic(20);
      return;
    }

    if (cleanBankAccount && cleanBankAccountName.length < 2) {
      setFormError(
        "Please enter the Account Holder Legal Name as shown on your bank account."
      );
      triggerHaptic(20);
      return;
    }

    if (cleanBankAccount && !BANK_ACCOUNT_REGEX.test(cleanBankAccount)) {
      setFormError("Bank Account Number must be 9 to 18 digits.");
      triggerHaptic(20);
      return;
    }

    if (cleanIfsc && !IFSC_REGEX.test(cleanIfsc)) {
      setFormError("Please enter a valid 11-character Bank IFSC code (e.g., SBIN0001234).");
      triggerHaptic(20);
      return;
    }

    if (!agreedTerms) {
      setFormError(
        "Please agree to the Host Safety & Community Guidelines to proceed."
      );
      triggerHaptic(20);
      return;
    }

    if (typeof hostApi?.joinWithInvite !== "function") {
      setFormError(
        "Registration service is unavailable. Please try again later."
      );
      return;
    }

    setIsSubmitting(true);
    triggerHaptic(15);

    try {
      const resolvedPhoto = resolveAvatarSrc(hostImage);

      const selectedModeMeta =
        SERVICE_MODE_OPTIONS.find((item) => item.id === servicePreference) ||
        SERVICE_MODE_OPTIONS[2];

      const hostData = {
        name: cleanName,
        age: numericAge,
        phone: cleanPhone,
        email: cleanRecoveryEmail,
        pin: cleanPin,
        image: resolvedPhoto,
        avatar: resolvedPhoto,
        languages: [...selectedLanguages],
        servicePreference: selectedModeMeta.id,
        serviceType: selectedModeMeta.type,
        upiId: cleanUpi,
        gpayNumber: cleanUpi,
        bankAccount: cleanBankAccount,
        bankAccountName: cleanBankAccountName,
        ifsc: cleanIfsc,
        bankDetails: cleanBankAccount
          ? {
              accountName: cleanBankAccountName,
              accountNumber: cleanBankAccount,
              ifsc: cleanIfsc,
            }
          : undefined,
        appliedAt: "Self-Registered via Secure Invite Link",
        bio: cleanBio || `Available for live conversations in ${selectedLanguages.join(", ")}.`,
      };

      // Self-register the host using the secure invite endpoint (atomically consumes invite on backend).
      const registrationResult = await hostApi.joinWithInvite({
        token,
        ...hostData,
      });

      if (!registrationResult?.success) {
        throw new Error(
          registrationResult?.message || "Host registration failed."
        );
      }

      isCompletingOnboardingRef.current = true;
      writeStoredInviteToken("");

      // Hydrate session directly from joinWithInvite response (token already stored by hostApi)
      if (registrationResult.host && typeof setCurrentHost === "function") {
        setCurrentHost(normalizeHostData(registrationResult.host));
      } else if (typeof loginHost === "function") {
        const loginResult = await loginHost(cleanPhone, cleanPin);
        if (!loginResult?.success) {
          throw new Error(
            loginResult?.message ||
              "Registration completed, but automatic sign-in failed. Please sign in manually."
          );
        }
      }

      triggerHaptic([30, 60, 30]);
      playConnectedSound();

      setToast({
        message: `Welcome, ${cleanName}! Your Host Workstation is ready.`,
        type: "success",
      });

      redirectTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          navigate("/host/dashboard", { replace: true });
        }
      }, 600);
    } catch (error) {
      isCompletingOnboardingRef.current = false;
      console.error("RoseSparke onboarding error:", error);

      setFormError(
        getErrorMessage(
          error,
          "An error occurred during onboarding. Please try again."
        )
      );

      setIsSubmitting(false);
      triggerHaptic(20);
    }
  };

  const avatarSource = resolveAvatarSrc(hostImage);

  return (
    <div className="min-h-screen w-full bg-[#05060d] text-white flex flex-col justify-between selection:bg-pink-500 selection:text-white relative overflow-x-hidden font-sans">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Background */}
      <div className="fixed top-[-10%] left-[-10%] w-[450px] h-[450px] rounded-full bg-blue-600/15 blur-[160px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[450px] h-[450px] rounded-full bg-pink-600/15 blur-[160px] pointer-events-none" />

      {/* Header */}
      <header className="w-full px-5 py-4 flex items-center justify-between border-b border-white/10 relative z-20 bg-[#070714]/80 backdrop-blur-xl">
        <Link
          to="/"
          className="flex items-center gap-1.5 text-xs font-semibold text-gray-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-pink-400" />
          <span>User App</span>
        </Link>

        <div className="flex items-center gap-2">
          <div className="px-3 py-1 rounded-full bg-pink-500/15 border border-pink-500/40 text-pink-300 text-[11px] font-extrabold tracking-wider uppercase flex items-center gap-1.5 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-pink-400 animate-pulse" />
            <span>Host Onboarding</span>
          </div>
        </div>

        <Link
          to="/host/login"
          className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 transition-colors"
        >
          Sign In
        </Link>
      </header>

      {/* Main */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-6 sm:py-8 relative z-10 flex flex-col justify-center">
        {isValidating && (
          <div className="p-8 rounded-3xl bg-[#090a18]/90 border border-purple-500/30 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-purple-600/20 border border-purple-500/40 flex items-center justify-center text-purple-400">
              <RefreshCw className="w-7 h-7 animate-spin" />
            </div>

            <h2 className="text-xl font-black text-white">
              Validating Security Token...
            </h2>

            <p className="text-xs text-gray-400 max-w-xs mx-auto">
              Verifying your invitation and registration details.
            </p>
          </div>
        )}

        {!isValidating && validationError && (
          <div className="p-6 sm:p-8 rounded-3xl bg-[#0c0814]/95 border border-rose-500/40 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <AlertCircle className="w-8 h-8" />
            </div>

            <h2 className="text-xl sm:text-2xl font-black text-white">
              Invitation Link Unavailable
            </h2>

            <p className="text-xs sm:text-sm text-rose-200/90 leading-relaxed max-w-md mx-auto">
              {validationError}
            </p>

            <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
              {isTransientValidationError && (
                <button
                  type="button"
                  onClick={() => setValidationAttempt((c) => c + 1)}
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs shadow-lg transition-all cursor-pointer"
                >
                  Retry Verification
                </button>
              )}

              <Link
                to="/host/login"
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:opacity-95 text-white font-bold text-xs shadow-lg transition-all"
              >
                Go to Host Sign In →
              </Link>

              <Link
                to="/"
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs transition-colors"
              >
                Back to Home
              </Link>
            </div>
          </div>
        )}

        {!isValidating && !validationError && (
          <div className="rounded-3xl bg-[#080916]/95 border border-[#3b1d60] shadow-[0_0_45px_rgba(124,58,237,0.25)] p-5 sm:p-7 relative space-y-6">
            {/* Invitation Banner */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/80 via-teal-950/70 to-emerald-950/80 border border-emerald-500/40 flex items-center gap-3 shadow-md">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center text-emerald-400 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <span className="text-xs font-black text-emerald-300 block">
                  Verified Invitation Token
                </span>

                <p className="text-[11px] text-emerald-200/80 truncate">
                  Registering for:{" "}
                  <strong className="text-white font-mono">
                    {phone}
                  </strong>
                </p>
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleFormSubmit} className="space-y-5">
              {/* Profile */}
              <div className="space-y-3.5">
                <h3 className="text-xs font-extrabold text-[#00f2fe] uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-4 h-4 text-[#00f2fe]" />
                  <span>1. Host Profile Information</span>
                </h3>

                {/* Photo */}
                <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex flex-col sm:flex-row items-center gap-3.5">
                  <img
                    src={avatarSource}
                    alt="Creator Avatar Preview"
                    onError={(event) => {
                      if (event.currentTarget.dataset.fallbackApplied) return;

                      event.currentTarget.dataset.fallbackApplied = "true";
                      event.currentTarget.src = DEFAULT_APP_AVATAR;
                    }}
                    className="w-16 h-16 rounded-2xl object-cover border border-white/15 bg-black/40 shrink-0"
                  />

                  <div className="flex-1 text-center sm:text-left space-y-0.5">
                    <p className="text-xs font-bold text-white">
                      Profile Photo (Optional)
                    </p>

                    <p className="text-[11px] text-gray-400">
                      Upload any photo you like. If none is uploaded, the RoseSparke app icon will be shown.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className={`px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-bold flex items-center gap-1.5 transition-colors ${isUploadingPhoto ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {isUploadingPhoto ? "Loading..." : "Upload Photo"}
                      </span>

                      <input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingPhoto || isSubmitting}
                        className="hidden"
                        onChange={handlePhotoUpload}
                      />
                    </label>

                    {hostImage && (
                      <button
                        type="button"
                        disabled={isUploadingPhoto || isSubmitting}
                        onClick={() => setHostImage("")}
                        className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                        title="Use App Icon"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-gray-300 mb-1.5">
                      Display Nickname <span className="text-pink-500">*</span>
                    </label>

                    <input
                      type="text"
                      required
                      maxLength={50}
                      autoComplete="nickname"
                      placeholder="Enter your nickname"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#0c0d1c] border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-300 mb-1.5">
                      Age (Min 18) <span className="text-pink-500">*</span>
                    </label>

                    <input
                      type="number"
                      required
                      min={18}
                      max={99}
                      step={1}
                      value={age}
                      onChange={(event) => setAge(event.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#0c0d1c] border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 font-mono transition-colors"
                    />
                  </div>
                </div>

                {/* Phone number (locked if assigned by invite) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-gray-300">
                      Registered Mobile Number <span className="text-pink-500">*</span>
                    </label>

                    {isPhoneLocked && (
                      <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" />
                        <span>Admin Assigned • Locked</span>
                      </span>
                    )}
                  </div>

                  <div
                    className={`flex items-center rounded-xl px-4 py-3 gap-2.5 ${
                      isPhoneLocked
                        ? "bg-[#070712] border border-emerald-500/30 cursor-not-allowed select-none"
                        : "bg-[#0c0d1c] border border-white/10 focus-within:border-cyan-400"
                    }`}
                  >
                    <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />

                    <input
                      type="tel"
                      inputMode="numeric"
                      readOnly={isPhoneLocked}
                      disabled={isPhoneLocked}
                      required
                      placeholder="Enter 10-digit mobile number"
                      value={phone}
                      onChange={(event) => {
                        if (isPhoneLocked) return;
                        let digits = event.target.value.replace(/\D/g, "");
                        if (digits.length > 10 && digits.startsWith("91")) {
                          digits = digits.slice(2);
                        }
                        setPhone(digits.slice(0, 10));
                      }}
                      aria-label="Registered mobile number"
                      className={`w-full bg-transparent text-sm font-mono tracking-wider focus:outline-none ${
                        isPhoneLocked
                          ? "text-emerald-200 cursor-not-allowed select-all"
                          : "text-white placeholder-gray-500"
                      }`}
                    />

                    {isPhoneLocked && (
                      <Lock className="w-4 h-4 text-emerald-400/80 shrink-0" />
                    )}
                  </div>

                  {isPhoneLocked && (
                    <p className="text-[10px] text-gray-400 mt-1">
                      This phone number was assigned by Admin for this invitation link.
                    </p>
                  )}
                </div>

                {/* Service Preference */}
                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1.5">
                    Service Preference <span className="text-pink-500">*</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {SERVICE_MODE_OPTIONS.map((option) => {
                      const isSelected = servicePreference === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            triggerHaptic(10);
                            setServicePreference(option.id);
                          }}
                          className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                            isSelected
                              ? "bg-purple-600/25 border-purple-400/70 text-white shadow-md"
                              : "bg-[#0c0d1c] border-white/10 text-gray-400 hover:text-white"
                          }`}
                        >
                          <span className="text-xs font-bold block">{option.label}</span>
                          <span className="text-[10px] text-gray-400 block mt-0.5 leading-tight">
                            {option.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Bio */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="host-join-bio"
                      className="block text-xs font-bold text-gray-300"
                    >
                      Custom Bio / Introduction (Optional)
                    </label>
                    <span className="text-[10px] font-mono text-gray-500">{bio.length}/500</span>
                  </div>
                  <textarea
                    id="host-join-bio"
                    rows={3}
                    maxLength={500}
                    placeholder="Tell callers a bit about yourself, your vibe, or topics you enjoy..."
                    value={bio}
                    onChange={(event) => setBio(event.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 transition-colors resize-none"
                  />
                </div>

                {/* Optional Private Recovery Email */}
                <div>
                  <label
                    htmlFor="host-join-email"
                    className="block text-xs font-bold text-gray-300 mb-1.5"
                  >
                    Recovery Email (Optional • Private for Forgot PIN OTP)
                  </label>
                  <input
                    id="host-join-email"
                    type="email"
                    maxLength={160}
                    autoComplete="email"
                    placeholder="e.g., yourname@gmail.com (never shown to callers)"
                    value={recoveryEmail}
                    onChange={(event) => setRecoveryEmail(event.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 transition-colors"
                  />
                </div>
              </div>

              {/* Languages */}
              <div className="space-y-2.5 pt-1">
                <h3 className="text-xs font-extrabold text-[#00f2fe] uppercase tracking-wider flex items-center gap-1.5">
                  <Languages className="w-4 h-4 text-[#00f2fe]" />
                  <span>
                    2. Spoken Languages <span className="text-pink-500">*</span>
                  </span>
                </h3>

                <div className="flex flex-wrap gap-2">
                  {LANGUAGES_LIST.map((language) => {
                    const isSelected =
                      selectedLanguages.includes(language);

                    return (
                      <button
                        key={language}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleToggleLanguage(language)}
                        className={`py-1.5 px-3.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                          isSelected
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md border border-blue-400/40"
                            : "bg-[#0c0d1c] border border-white/10 text-gray-300 hover:text-white"
                        }`}
                      >
                        <span>{language}</span>
                        {isSelected && (
                          <Check className="w-3 h-3 text-white" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Security */}
              <div className="space-y-3.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                    <span>
                      3. Create Security PIN / Password <span className="text-pink-500">*</span>
                    </span>
                  </h3>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleGenerateRandomPin}
                    className="text-[10px] font-bold text-amber-300 hover:text-amber-200 bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Random 6-Digit PIN
                  </button>
                </div>

                <p className="text-[11px] text-gray-400 leading-relaxed">
                  Set a 4 to 12 character Security PIN or password. You will use it whenever you sign into your Workstation dashboard.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-gray-300 mb-1.5">
                      Security PIN / Password <span className="text-pink-500">*</span>
                    </label>

                    <div className="flex items-center bg-[#0c0d1c] border border-white/10 rounded-xl px-4 py-3 focus-within:border-amber-400 transition-colors">
                      <Lock className="w-4 h-4 text-gray-400 shrink-0 mr-2" />

                      <input
                        type={showPin ? "text" : "password"}
                        required
                        minLength={4}
                        maxLength={12}
                        autoComplete="new-password"
                        placeholder="Enter 4–12 character PIN"
                        value={pin}
                        onChange={(event) => setPin(event.target.value)}
                        className="w-full bg-transparent text-sm text-white placeholder-gray-500 focus:outline-none font-mono"
                      />

                      <button
                        type="button"
                        onClick={() => setShowPin((previous) => !previous)}
                        className="text-gray-400 hover:text-white transition-colors cursor-pointer ml-2"
                        aria-label={showPin ? "Hide PIN" : "Show PIN"}
                      >
                        {showPin ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-300 mb-1.5">
                      Confirm Security PIN <span className="text-pink-500">*</span>
                    </label>

                    <div className="flex items-center bg-[#0c0d1c] border border-white/10 rounded-xl px-4 py-3 focus-within:border-amber-400 transition-colors">
                      <Lock className="w-4 h-4 text-gray-400 shrink-0 mr-2" />

                      <input
                        type={showConfirmPin ? "text" : "password"}
                        required
                        minLength={4}
                        maxLength={12}
                        autoComplete="new-password"
                        placeholder="Re-enter PIN or password"
                        value={confirmPin}
                        onChange={(event) => setConfirmPin(event.target.value)}
                        className="w-full bg-transparent text-sm text-white placeholder-gray-500 focus:outline-none font-mono"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setShowConfirmPin((previous) => !previous)
                        }
                        className="text-gray-400 hover:text-white transition-colors cursor-pointer ml-2"
                        aria-label={
                          showConfirmPin
                            ? "Hide confirmation PIN"
                            : "Show confirmation PIN"
                        }
                      >
                        {showConfirmPin ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Payout */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                <h3 className="text-xs font-extrabold text-[#00f2fe] uppercase tracking-wider flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#00f2fe]" />
                  <span>4. Bank / UPI Payout Details (Optional)</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="host-join-upi"
                      className="block text-[11px] font-bold text-gray-300 mb-1"
                    >
                      UPI ID (Optional)
                    </label>

                    <input
                      id="host-join-upi"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g., name@okaxis"
                      value={gpayNumber}
                      onChange={(event) => setGpayNumber(event.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="host-join-bank-holder"
                      className="block text-[11px] font-bold text-gray-300 mb-1"
                    >
                      Account Holder Legal Name{" "}
                      {bankAccount || ifsc ? (
                        <span className="text-pink-500">*</span>
                      ) : (
                        <span className="text-gray-500">(for Bank Payouts)</span>
                      )}
                    </label>

                    <input
                      id="host-join-bank-holder"
                      type="text"
                      maxLength={120}
                      autoComplete="name"
                      required={Boolean(bankAccount.trim() || ifsc.trim())}
                      placeholder="Full legal name as on bank passbook"
                      value={bankAccountName}
                      onChange={(event) => setBankAccountName(event.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="host-join-bank-acc"
                      className="block text-[11px] font-bold text-gray-300 mb-1"
                    >
                      Bank Account No.
                    </label>

                    <input
                      id="host-join-bank-acc"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Enter 9–18 digit account number"
                      value={bankAccount}
                      onChange={(event) => setBankAccount(event.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="host-join-ifsc"
                      className="block text-[11px] font-bold text-gray-300 mb-1"
                    >
                      Bank IFSC
                    </label>

                    <input
                      id="host-join-ifsc"
                      type="text"
                      maxLength={11}
                      autoComplete="off"
                      placeholder="e.g., SBIN0001234"
                      value={ifsc}
                      onChange={(event) =>
                        setIfsc(event.target.value.toUpperCase())
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0d1c] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400 font-mono uppercase"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-gray-500">
                  Your legal bank account holder name is kept strictly private for Cashfree payouts
                  and is never shown to callers.
                </p>
              </div>

              {/* Terms */}
              <div className="pt-2">
                <label
                  htmlFor="terms"
                  className="flex items-start gap-2.5 cursor-pointer group select-none"
                >
                  <div className="relative flex items-center justify-center mt-0.5 shrink-0">
                    <input
                      type="checkbox"
                      id="terms"
                      checked={agreedTerms}
                      onChange={(event) =>
                        setAgreedTerms(event.target.checked)
                      }
                      className="sr-only peer"
                    />

                    <div
                      className={`w-[18px] h-[18px] rounded-md border flex items-center justify-center transition-all duration-200 ${
                        agreedTerms
                          ? "bg-rose-500 border-rose-500 text-white shadow-sm"
                          : "bg-white/[0.04] border-white/20 group-hover:border-rose-400/50"
                      }`}
                    >
                      <Check
                        className={`w-3 h-3 stroke-[3] transition-opacity ${
                          agreedTerms ? "opacity-100" : "opacity-0"
                        }`}
                      />
                    </div>
                  </div>

                  <span className="text-xs text-gray-400 leading-relaxed font-normal">
                    I confirm that I am 18 or older and agree to follow the{" "}
                    <Link
                      to="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-rose-400 hover:text-rose-300 font-medium underline underline-offset-2"
                    >
                      RoseSparke Host Safety &amp; Community Guidelines
                    </Link>
                    .
                  </span>
                </label>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={isSubmitting || isUploadingPhoto}
                className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-pink-500 via-fuchsia-600 to-indigo-600 hover:opacity-95 text-white font-extrabold text-sm shadow-[0_4px_25px_rgba(236,72,153,0.4)] flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    <span>Activating Workstation & Signing In...</span>
                  </div>
                ) : isUploadingPhoto ? (
                  <span>Loading Profile Photo...</span>
                ) : (
                  <>
                    <Zap className="w-4 h-4 fill-white text-white" />
                    <span>Complete Onboarding & Enter Workstation</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
