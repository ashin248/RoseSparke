import React, { useState, useEffect, useRef, useCallback } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Mail,
  Lock,
  User,
  Info,
  ArrowRight,
  ArrowLeft,
  Check,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Clock,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";
import { playConnectedSound } from "../../utils/soundEffects";
import TermsModal from "../common/TermsModal";
import {
  sanitizeNicknameInput,
  validateNicknameClient,
} from "../../utils/nicknameValidation";

const GOOGLE_CLIENT_ID = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID || ""
).trim();

const isGoogleConfigured = Boolean(
  GOOGLE_CLIENT_ID &&
  !GOOGLE_CLIENT_ID.includes("your_google_client_id")
);

// Google Identity Services is a global window singleton: initialize() must only be called once per client_id.
let initializedGsiClientId = "";
let activeGsiCredentialHandler = null;

const getGoogleOriginSupport = () => {
  if (typeof window === "undefined") {
    return { supported: true, origin: "" };
  }
  const { protocol, hostname, origin } = window.location;
  const normalizedHost = (hostname || "").toLowerCase();
  const isRawIp =
    /^\d{1,3}(\.\d{1,3}){3}$/.test(normalizedHost) ||
    normalizedHost.includes(":");

  if (isRawIp) {
    return { supported: false, origin };
  }
  if (normalizedHost === "localhost" || protocol === "https:") {
    return { supported: true, origin };
  }
  return { supported: false, origin };
};

const GoogleIcon = () => (
  <svg
    className="w-5 h-5 shrink-0"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
);

const isValidEmail = (value) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

export default function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const rawRedirectPath =
    typeof location.state?.from?.pathname === "string"
      ? location.state.from.pathname
      : "";
  const normalizedRedirectPath = rawRedirectPath.toLowerCase();

  const redirectPath =
    rawRedirectPath &&
    rawRedirectPath.startsWith("/") &&
    !rawRedirectPath.startsWith("//") &&
    !["/auth", "/login", "/register"].includes(normalizedRedirectPath) &&
    normalizedRedirectPath !== "/admin" &&
    !normalizedRedirectPath.startsWith("/admin/") &&
    normalizedRedirectPath !== "/host" &&
    !normalizedRedirectPath.startsWith("/host/")
      ? rawRedirectPath
      : "/";

  const {
    authUser,
    isAuthLoading,
    verifyUserOtp,
    sendUserOtp,
    loginWithGoogle,
    logoutUser,
    checkNicknameAvailability,
  } = useRoseSparkeStore();

  const { supported: isGoogleOriginSupported, origin: currentOrigin } =
    getGoogleOriginSupport();
  const canUseGoogleSignIn = isGoogleConfigured && isGoogleOriginSupported;

  const initialMode = location.pathname.toLowerCase().includes("register")
    ? "register"
    : "login";

  const [mode, setMode] = useState(initialMode);
  // Two-step progressive flow inside the same card (zero page refreshes):
  // "details" (Email + Mandatory Nickname + Terms) -> "otp" (6-digit numeric OTP)
  const [step, setStep] = useState("details");

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [nickname, setNickname] = useState("");

  // Live nickname validation & availability check state
  const [isCheckingNickname, setIsCheckingNickname] = useState(false);
  const [nicknameStatus, setNicknameStatus] = useState(null);
  const [nicknameFieldError, setNicknameFieldError] = useState("");

  // Explicit Terms & Conditions consent state (never auto-accepted)
  const [is18PlusAccepted, setIs18PlusAccepted] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const [termsShakeKey, setTermsShakeKey] = useState(0);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  // 15-minute Google pending profile completion state (avoids second Google popup)
  const [pendingGoogle, setPendingGoogle] = useState(null);

  // Separated cooldowns so hitting OTP resend limit NEVER blocks verifying an already received OTP
  const [otpSendCooldown, setOtpSendCooldown] = useState(0);
  const [otpVerifyCooldown, setOtpVerifyCooldown] = useState(0);
  const [otpExpirySeconds, setOtpExpirySeconds] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleScriptReady, setGoogleScriptReady] = useState(false);
  const [googleScriptFailed, setGoogleScriptFailed] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const emailInputRef = useRef(null);
  const otpInputRef = useRef(null);
  const nicknameInputRef = useRef(null);
  const termsBoxRef = useRef(null);
  const googleBtnRef = useRef(null);

  const nicknameDebounceRef = useRef(null);
  const nicknameRequestIdRef = useRef(0);

  const is18PlusRef = useRef(is18PlusAccepted);
  const nicknameRef = useRef(nickname);
  const modeRef = useRef(mode);

  useEffect(() => {
    is18PlusRef.current = is18PlusAccepted;
    nicknameRef.current = nickname;
    modeRef.current = mode;
  }, [is18PlusAccepted, nickname, mode]);

  // Keep local mode synced with route changes
  useEffect(() => {
    const routeMode = location.pathname.includes("register")
      ? "register"
      : "login";
    setMode((prev) => (prev === routeMode ? prev : routeMode));
  }, [location.pathname]);

  // Remove legacy saved-email caches on mount
  useEffect(() => {
    try {
      [
        "rosesparke_saved_accounts",
        "rosesparke_browser_email",
        "rosesparke_last_browser_email",
      ].forEach((key) => localStorage.removeItem(key));
    } catch {
      // Storage may be unavailable.
    }
  }, []);

  // Cleanup nickname availability debounce timer
  useEffect(() => {
    return () => {
      if (nicknameDebounceRef.current) {
        clearTimeout(nicknameDebounceRef.current);
      }
      nicknameRequestIdRef.current += 1;
    };
  }, []);

  // Redirect authenticated (non-banned) users
  useEffect(() => {
    if (!isAuthLoading && authUser && authUser.isBanned !== true) {
      navigate(redirectPath, { replace: true });
    }
  }, [authUser, isAuthLoading, navigate, redirectPath]);

  // OTP Send/Resend cooldown timer
  useEffect(() => {
    if (otpSendCooldown <= 0) return undefined;
    const timer = setTimeout(() => {
      setOtpSendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [otpSendCooldown]);

  // OTP Verify rate-limit cooldown timer (independent of Send cooldown)
  useEffect(() => {
    if (otpVerifyCooldown <= 0) return undefined;
    const timer = setTimeout(() => {
      setOtpVerifyCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [otpVerifyCooldown]);

  // OTP validity countdown timer (matches backend 10-minute OTP TTL)
  useEffect(() => {
    if (step !== "otp" || otpExpirySeconds <= 0) return undefined;
    const timer = setTimeout(() => {
      setOtpExpirySeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [step, otpExpirySeconds]);

  const highlightTermsBox = useCallback(
    (customMessage) => {
      setTermsError(true);
      setTermsShakeKey((prev) => prev + 1);
      setError(
        customMessage ||
          (mode === "login"
            ? "Please tick the Terms & Conditions checkbox below before signing in."
            : "Please tick the Terms & Conditions checkbox below before registering.")
      );
      triggerHaptic([20, 35]);
      requestAnimationFrame(() => {
        termsBoxRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      });
    },
    [mode]
  );

  const highlightNicknameField = useCallback((message) => {
    setNicknameFieldError(message);
    setError(message);
    triggerHaptic(20);
    requestAnimationFrame(() => {
      nicknameInputRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      nicknameInputRef.current?.focus();
    });
  }, []);

  const syncModeAndUrl = useCallback(
    (newMode, { keepEmail = true, resetStep = true } = {}) => {
      setMode(newMode);
      if (resetStep) {
        setStep("details");
        setOtp("");
        setOtpExpirySeconds(0);
      }
      if (!keepEmail) {
        setEmail("");
      }
      setPendingGoogle(null);
      setTermsError(false);
      setNicknameFieldError("");

      const targetRoute = newMode === "register" ? "/register" : "/auth";
      if (location.pathname !== targetRoute) {
        navigate(targetRoute, { replace: true, state: location.state });
      }
    },
    [location.pathname, location.state, navigate]
  );

  const switchMode = (newMode) => {
    if (newMode === mode && !pendingGoogle) return;
    triggerHaptic(10);
    setError("");
    setSuccessMsg("");
    syncModeAndUrl(newMode, { keepEmail: true, resetStep: true });
  };

  const handleNicknameChange = useCallback(
    (rawValue) => {
      const clean = sanitizeNicknameInput(rawValue);
      setNickname(clean);
      setNicknameFieldError("");
      setNicknameStatus(null);
      if (error) setError("");

      if (nicknameDebounceRef.current) {
        clearTimeout(nicknameDebounceRef.current);
      }
      nicknameRequestIdRef.current += 1;
      const currentReqId = nicknameRequestIdRef.current;

      if (!clean) {
        setIsCheckingNickname(false);
        return;
      }

      const localCheck = validateNicknameClient(clean);
      if (!localCheck.valid) {
        setIsCheckingNickname(false);
        setNicknameStatus({
          available: false,
          code: localCheck.code,
          message: localCheck.message,
        });
        return;
      }

      if (typeof checkNicknameAvailability !== "function") {
        setIsCheckingNickname(false);
        return;
      }

      setIsCheckingNickname(true);
      nicknameDebounceRef.current = setTimeout(async () => {
        try {
          const result = await checkNicknameAvailability(clean);
          if (nicknameRequestIdRef.current !== currentReqId) return;
          setNicknameStatus(result);
        } catch {
          if (nicknameRequestIdRef.current !== currentReqId) return;
          setNicknameStatus(null);
        } finally {
          if (nicknameRequestIdRef.current === currentReqId) {
            setIsCheckingNickname(false);
          }
        }
      }, 380);
    },
    [checkNicknameAvailability, error]
  );

  const validateRegisterNicknameBeforeSubmit = useCallback(() => {
    const localCheck = validateNicknameClient(nickname);
    if (!localCheck.valid) {
      highlightNicknameField(localCheck.message);
      return false;
    }
    if (isCheckingNickname) {
      highlightNicknameField("Please wait a moment while we check nickname availability.");
      return false;
    }
    if (nicknameStatus && nicknameStatus.available === false && !nicknameStatus.error) {
      highlightNicknameField(
        nicknameStatus.message || "This nickname is unavailable. Please choose another."
      );
      return false;
    }
    return true;
  }, [nickname, isCheckingNickname, nicknameStatus, highlightNicknameField]);

  const applySendCooldownFromResult = (result) => {
    if (!result || result.code === "EMAIL_DELIVERY_FAILED") return;
    const retrySecs =
      Number(result.retryAfterSeconds) > 0
        ? Math.ceil(Number(result.retryAfterSeconds))
        : Number(result.remainingSeconds) > 0
        ? Math.ceil(Number(result.remainingSeconds))
        : result.status === 429
        ? 60
        : 0;
    if (retrySecs > 0) {
      setOtpSendCooldown((prev) => Math.max(prev, retrySecs));
    }
  };

  const applyVerifyCooldownFromResult = (result) => {
    if (!result || result.code === "OTP_MAX_ATTEMPTS") return;
    const retrySecs =
      Number(result.retryAfterSeconds) > 0
        ? Math.ceil(Number(result.retryAfterSeconds))
        : result.status === 429
        ? 60
        : 0;
    if (retrySecs > 0) {
      setOtpVerifyCooldown((prev) => Math.max(prev, retrySecs));
    }
  };

  const handleSendOtp = async (targetEmail = email) => {
    const cleanEmail = String(targetEmail || "").trim().toLowerCase();

    if (!cleanEmail) {
      setError("Please enter your email address first.");
      emailInputRef.current?.focus();
      triggerHaptic(20);
      return false;
    }

    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address.");
      emailInputRef.current?.focus();
      triggerHaptic(20);
      return false;
    }

    if (mode === "register") {
      if (!validateRegisterNicknameBeforeSubmit()) {
        return false;
      }
      if (!is18PlusAccepted) {
        highlightTermsBox();
        return false;
      }
    }

    if (typeof sendUserOtp !== "function") {
      setError("OTP service is currently unavailable. Please try again later.");
      return false;
    }

    if (isSendingOtp || otpSendCooldown > 0) {
      return false;
    }

    setError("");
    setSuccessMsg("");
    setTermsError(false);
    setNicknameFieldError("");
    setIsSendingOtp(true);
    triggerHaptic(10);

    try {
      const res = await sendUserOtp(cleanEmail, "verification", mode);

      if (res?.success === true) {
        triggerHaptic([15, 30]);
        setStep("otp");
        setOtp("");
        setSuccessMsg(
          `6-digit verification code sent to ${cleanEmail}. Please check your inbox.`
        );
        setOtpSendCooldown(
          Number(res.remainingSeconds) > 0 ? Number(res.remainingSeconds) : 60
        );
        setOtpExpirySeconds(
          Number(res.expiresInSeconds) > 0 ? Number(res.expiresInSeconds) : 600
        );

        setTimeout(() => {
          otpInputRef.current?.focus();
        }, 120);

        return true;
      }

      if (res?.code === "ACCOUNT_NOT_FOUND") {
        syncModeAndUrl("register", { keepEmail: true, resetStep: true });
        setSuccessMsg("");
        setError(
          `No account found for ${cleanEmail}. Switched to Create Account — choose your nickname and accept Terms to register.`
        );
        setTimeout(() => nicknameInputRef.current?.focus(), 120);
        return false;
      }

      if (res?.code === "ACCOUNT_ALREADY_EXISTS") {
        syncModeAndUrl("login", { keepEmail: true, resetStep: true });
        setSuccessMsg("");
        setError(
          `An account already exists for ${cleanEmail}. Switched to Sign In — click Send Verification Code to continue.`
        );
        return false;
      }

      applySendCooldownFromResult(res);
      setError(
        res?.message || "Failed to send verification code. Please try again."
      );
      triggerHaptic([25, 40]);
      return false;
    } catch (err) {
      applySendCooldownFromResult(err);
      setError(
        err?.message || "Failed to send verification code. Please try again."
      );
      return false;
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleCompletePendingGoogle = async (event) => {
    event.preventDefault();
    if (!pendingGoogle?.pendingToken || isGoogleLoading) return;

    setError("");
    setSuccessMsg("");

    if (!validateRegisterNicknameBeforeSubmit()) {
      return;
    }
    if (!is18PlusAccepted) {
      highlightTermsBox();
      return;
    }
    if (typeof loginWithGoogle !== "function") {
      setError("Google Sign-In service is unavailable.");
      return;
    }

    setIsGoogleLoading(true);
    triggerHaptic(15);

    try {
      const res = await loginWithGoogle({
        pendingToken: pendingGoogle.pendingToken,
        nickname: nickname.trim(),
        is18PlusVerified: true,
        termsAccepted: true,
        mode: "register",
      });

      if (res?.success === true) {
        triggerHaptic([20, 50]);
        playConnectedSound();
        navigate(redirectPath, { replace: true });
        return;
      }

      if (
        res?.code === "PENDING_TOKEN_EXPIRED" ||
        res?.code === "INVALID_PENDING_TOKEN"
      ) {
        setPendingGoogle(null);
        setError(
          res.message ||
            "Your Google session expired after 15 minutes. Please tap Continue with Google again."
        );
        return;
      }

      if (res?.code === "TERMS_REQUIRED") {
        highlightTermsBox(res.message);
        return;
      }

      if (
        res?.code === "NICKNAME_REQUIRED" ||
        res?.code === "NICKNAME_INVALID" ||
        res?.code === "NICKNAME_RESERVED" ||
        res?.code === "NICKNAME_TAKEN"
      ) {
        highlightNicknameField(res.message);
        return;
      }

      setError(res?.message || "Could not complete registration. Please try again.");
      triggerHaptic([25, 45]);
    } catch (err) {
      setError(err?.message || "Could not complete registration. Please try again.");
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (pendingGoogle) {
      await handleCompletePendingGoogle(event);
      return;
    }

    if (step === "details") {
      await handleSendOtp(email);
      return;
    }

    // Step 2: Verify OTP (NEVER blocked by otpSendCooldown!)
    if (isSubmitting || otpVerifyCooldown > 0) return;

    setError("");
    setSuccessMsg("");

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = String(otp || "").trim();

    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setStep("details");
      setError("Please enter a valid email address.");
      return;
    }

    if (mode === "register") {
      if (!validateRegisterNicknameBeforeSubmit()) {
        return;
      }
      if (!is18PlusAccepted) {
        highlightTermsBox();
        return;
      }
    }

    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the complete 6-digit OTP code from your email.");
      otpInputRef.current?.focus();
      triggerHaptic(20);
      return;
    }

    if (typeof verifyUserOtp !== "function") {
      setError("OTP verification service is unavailable.");
      return;
    }

    setIsSubmitting(true);
    triggerHaptic(15);

    try {
      const res = await verifyUserOtp({
        email: cleanEmail,
        otp: cleanOtp,
        nickname: mode === "register" ? nickname.trim() : undefined,
        is18PlusVerified: mode === "register" ? Boolean(is18PlusAccepted) : true,
        termsAccepted: mode === "register" ? Boolean(is18PlusAccepted) : true,
        mode,
      });

      if (res?.success === true) {
        triggerHaptic([20, 50]);
        playConnectedSound();
        navigate(redirectPath, { replace: true });
        return;
      }

      if (res?.code === "ACCOUNT_NOT_FOUND") {
        syncModeAndUrl("register", { keepEmail: true, resetStep: true });
        setError(
          `No account found for ${cleanEmail}. Switched to Create Account — add your nickname to register.`
        );
        return;
      }

      if (res?.code === "ACCOUNT_ALREADY_EXISTS") {
        syncModeAndUrl("login", { keepEmail: true, resetStep: true });
        setError(
          `An account already exists for ${cleanEmail}. Switched to Sign In.`
        );
        return;
      }

      if (res?.code === "TERMS_REQUIRED") {
        highlightTermsBox(res.message);
        return;
      }

      if (
        res?.code === "NICKNAME_REQUIRED" ||
        res?.code === "NICKNAME_INVALID" ||
        res?.code === "NICKNAME_RESERVED" ||
        res?.code === "NICKNAME_TAKEN"
      ) {
        highlightNicknameField(res.message);
        return;
      }

      applyVerifyCooldownFromResult(res);
      triggerHaptic([25, 45]);
      setError(
        res?.message || "Invalid or expired OTP code. Please try again."
      );
    } catch (err) {
      applyVerifyCooldownFromResult(err);
      triggerHaptic([25, 45]);
      setError(
        err?.message || "Verification failed. Please check the code."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Determine whether Google button should be intercepted to highlight missing fields in-place
  // Returning users on Sign In are not blocked by a repeated checkbox; brand-new Google users still complete Terms in pendingGoogle.
  const isGoogleGuardActive =
    mode === "register" &&
    (!is18PlusAccepted ||
      !validateNicknameClient(nickname).valid ||
      isCheckingNickname ||
      (nicknameStatus !== null && nicknameStatus.available === false));

  const handleGoogleGuardClick = () => {
    if (mode === "register") {
      if (!validateRegisterNicknameBeforeSubmit()) {
        return;
      }
      if (!is18PlusAccepted) {
        highlightTermsBox();
      }
    }
  };

  // Keep latest Google credential callback without re-initializing the global GSI client
  const handleGoogleCredentialRef = useRef(null);
  handleGoogleCredentialRef.current = async (response) => {
    if (!response?.credential) {
      setError("Google Sign-In did not return a credential.");
      return;
    }

    const currentMode = modeRef.current;

    if (currentMode === "register" && !is18PlusRef.current) {
      highlightTermsBox();
      return;
    }

    if (typeof loginWithGoogle !== "function") {
      setError("Google Sign-In service is unavailable.");
      return;
    }

    const trimmedNick = nicknameRef.current.trim();

    setError("");
    setSuccessMsg("");
    setTermsError(false);
    setNicknameFieldError("");
    setIsGoogleLoading(true);
    triggerHaptic(15);

    try {
      const res = await loginWithGoogle({
        credential: response.credential,
        nickname: currentMode === "register" && trimmedNick ? trimmedNick : undefined,
        is18PlusVerified: currentMode === "register" ? Boolean(is18PlusRef.current) : false,
        termsAccepted: currentMode === "register" ? Boolean(is18PlusRef.current) : false,
        mode: currentMode,
      });

      if (res?.success === true) {
        triggerHaptic([20, 50]);
        playConnectedSound();
        navigate(redirectPath, { replace: true });
        return;
      }

      // Brand-new Google user needs nickname and/or Terms -> stay in card with 15-min pendingToken!
      if (res?.requiresProfileSetup && res?.pendingToken) {
        setMode("register");
        if (location.pathname !== "/register") {
          navigate("/register", { replace: true, state: location.state });
        }
        setPendingGoogle({
          pendingToken: res.pendingToken,
          maskedEmail: res.maskedEmail || "",
          expiresInSeconds: Number(res.expiresInSeconds) || 900,
        });
        setSuccessMsg(
          res.message ||
            "Google account verified! Choose your nickname and confirm Terms & Conditions to complete registration."
        );
        if (res.needsTerms && !is18PlusRef.current) {
          setTermsError(true);
        }
        setTimeout(() => nicknameInputRef.current?.focus(), 140);
        return;
      }

      if (res?.code === "ACCOUNT_ALREADY_EXISTS") {
        syncModeAndUrl("login", { keepEmail: true, resetStep: true });
        if (res.email) setEmail(res.email);
        setError(
          res.message ||
            "An account already exists with this Google email. Switched to Sign In."
        );
        return;
      }

      triggerHaptic([25, 45]);
      setError(
        res?.message || "Google Sign-In failed. Please try again."
      );
    } catch (err) {
      triggerHaptic([25, 45]);
      setError(
        err?.message || "Google Sign-In failed. Please try again."
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  useEffect(() => {
    const dispatchCredential = (response) => {
      handleGoogleCredentialRef.current?.(response);
    };
    activeGsiCredentialHandler = dispatchCredential;
    return () => {
      if (activeGsiCredentialHandler === dispatchCredential) {
        activeGsiCredentialHandler = null;
      }
    };
  }, []);

  // Google Identity Services setup (initializes global GSI once per client_id; renders button on details step)
  useEffect(() => {
    if (!canUseGoogleSignIn || pendingGoogle || step !== "details") return undefined;

    let cancelled = false;
    let pollTimer = null;

    const initializeGoogle = () => {
      if (cancelled || !window.google?.accounts?.id) {
        return false;
      }

      if (initializedGsiClientId !== GOOGLE_CLIENT_ID) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (typeof activeGsiCredentialHandler === "function") {
              activeGsiCredentialHandler(response);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          ux_mode: "popup",
        });
        initializedGsiClientId = GOOGLE_CLIENT_ID;
      }

      if (googleBtnRef.current) {
        googleBtnRef.current.innerHTML = "";

        const width = Math.max(
          240,
          Math.min(372, googleBtnRef.current.offsetWidth || 360)
        );

        window.google.accounts.id.renderButton(googleBtnRef.current, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          width,
        });
      }

      setGoogleScriptReady(true);
      setGoogleScriptFailed(false);
      return true;
    };

    if (!initializeGoogle()) {
      let script = document.querySelector(
        'script[src*="accounts.google.com/gsi/client"]'
      );

      if (!script) {
        script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.defer = true;
        script.onload = () => {
          if (initializeGoogle() && pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };
        script.onerror = () => {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
          if (!cancelled) {
            setGoogleScriptFailed(true);
          }
        };
        document.head.appendChild(script);
      }

      let attempts = 0;
      const MAX_ATTEMPTS = 40;

      pollTimer = setInterval(() => {
        attempts += 1;
        if (initializeGoogle()) {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
          return;
        }

        if (attempts >= MAX_ATTEMPTS) {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
          if (!cancelled) {
            setGoogleScriptFailed(true);
          }
        }
      }, 200);
    }

    return () => {
      cancelled = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      try {
        window.google?.accounts?.id?.cancel();
      } catch {
        // Ignore Google cleanup errors.
      }
    };
  }, [canUseGoogleSignIn, pendingGoogle, step]);

  const handleChangeEmail = () => {
    triggerHaptic(10);
    setStep("details");
    setOtp("");
    setOtpSendCooldown(0);
    setOtpExpirySeconds(0);
    setError("");
    setSuccessMsg("");
    setTimeout(() => emailInputRef.current?.focus(), 100);
  };

  const renderNicknameField = () => (
    <div>
      <div className="flex items-center justify-between mb-2">
        <label
          htmlFor="auth-nickname"
          className="block text-[11px] font-bold uppercase tracking-wider text-[#2dd4bf]"
        >
          NICKNAME <span className="text-rose-400">*</span>
        </label>

        {nickname && (
          <span className="text-[10px]">
            {isCheckingNickname ? (
              <span className="flex items-center gap-1 text-gray-400">
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                Checking...
              </span>
            ) : nicknameStatus?.available === true ? (
              <span className="flex items-center gap-1 font-semibold text-emerald-400">
                <Check className="w-2.5 h-2.5" />
                Available
              </span>
            ) : nicknameStatus?.error ? (
              <span className="font-semibold text-amber-400">
                Check unavailable
              </span>
            ) : nicknameStatus?.available === false ? (
              <span className="font-semibold text-rose-400">
                {nicknameStatus.code === "NICKNAME_RESERVED"
                  ? "Reserved word"
                  : nicknameStatus.code === "NICKNAME_INVALID"
                  ? nickname.length < 3 || nickname.length > 20
                    ? "3–20 chars only"
                    : "Letters, numbers, _ only"
                  : "Already taken"}
              </span>
            ) : null}
          </span>
        )}
      </div>

      <div
        className={`bg-[#0c0c17] border rounded-xl px-4 py-3.5 flex items-center gap-3.5 transition-all ${
          nicknameFieldError || (nicknameStatus?.available === false && !nicknameStatus?.error)
            ? "border-rose-500/80 ring-2 ring-rose-500/20"
            : nicknameStatus?.available === true
            ? "border-emerald-500/60 focus-within:border-emerald-400 focus-within:ring-2 focus-within:ring-emerald-500/20"
            : "border-[#24243b] focus-within:border-teal-500/80 focus-within:ring-2 focus-within:ring-teal-500/20"
        }`}
      >
        <User className="w-5 h-5 text-[#9d5bf0] shrink-0" />

        <input
          ref={nicknameInputRef}
          id="auth-nickname"
          type="text"
          name="nickname"
          value={nickname}
          onChange={(event) => handleNicknameChange(event.target.value)}
          placeholder="e.g. Alex_Spark"
          maxLength={20}
          autoComplete="nickname"
          className="bg-transparent flex-1 text-white placeholder-gray-500 text-sm focus:outline-none"
        />
      </div>

      {(nicknameFieldError || nicknameStatus?.available === false) && (
        <p className="mt-1.5 text-[11px] text-rose-400 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{nicknameFieldError || nicknameStatus?.message}</span>
        </p>
      )}

      <div className="flex items-start gap-2 mt-2 text-gray-300">
        <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
        <p className="text-[11px] leading-relaxed text-gray-300">
          Required (3–20 characters). Hosts only see your nickname &amp; our RoseSparke logo — never your email or email photo.
        </p>
      </div>
    </div>
  );

  const renderTermsCheckbox = () => (
    <div
      ref={termsBoxRef}
      key={`terms-${termsShakeKey}`}
      className={`rounded-2xl p-3 transition-all duration-200 ${
        termsError
          ? "bg-rose-500/12 border-2 border-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.3)] animate-shake-attention"
          : "bg-white/[0.02] border border-white/10"
      }`}
    >
      <label className="flex items-start gap-2.5 cursor-pointer group select-none">
        <div className="relative flex items-center justify-center mt-0.5 shrink-0">
          <input
            type="checkbox"
            checked={is18PlusAccepted}
            onChange={(event) => {
              const checked = event.target.checked;
              setIs18PlusAccepted(checked);
              if (checked) {
                setTermsError(false);
                if (error) setError("");
              }
            }}
            className="sr-only peer"
          />

          <div
            className={`w-[20px] h-[20px] rounded-md border-2 flex items-center justify-center transition-all duration-200 ${
              is18PlusAccepted
                ? "bg-rose-500 border-rose-500 text-white shadow-sm"
                : termsError
                ? "bg-rose-500/20 border-rose-400 ring-2 ring-rose-500/40 animate-pulse"
                : "bg-white/[0.04] border-white/30 group-hover:border-rose-400/70"
            }`}
          >
            <Check
              className={`w-3.5 h-3.5 stroke-[3] transition-opacity ${
                is18PlusAccepted ? "opacity-100" : "opacity-0"
              }`}
            />
          </div>
        </div>

        <span className="text-xs text-gray-300 leading-relaxed font-normal">
          I confirm that I am 18 or older and agree to the{" "}
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsTermsModalOpen(true);
            }}
            className="text-rose-400 hover:text-rose-300 font-semibold underline underline-offset-2 transition-colors cursor-pointer"
          >
            Terms &amp; Community Guidelines
          </button>
          .
        </span>
      </label>

      {termsError && !is18PlusAccepted && (
        <div className="mt-2 pt-2 border-t border-rose-500/25 flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
          <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span>
            {mode === "login"
              ? "Tick the checkbox above to continue signing in."
              : "Tick the checkbox above to continue registering."}
          </span>
        </div>
      )}
    </div>
  );

  const renderLoginConsentNote = () => (
    <p className="text-[11px] text-gray-400 leading-relaxed text-center px-1">
      By signing in, you confirm that you are 18+ and agree to our{" "}
      <button
        type="button"
        onClick={() => setIsTermsModalOpen(true)}
        className="text-rose-400 hover:text-rose-300 font-semibold underline underline-offset-2 cursor-pointer"
      >
        Terms
      </button>
      ,{" "}
      <Link
        to="/privacy"
        className="text-rose-400 hover:text-rose-300 font-semibold underline underline-offset-2"
      >
        Privacy Policy
      </Link>
      , and{" "}
      <Link
        to="/refund-policy"
        className="text-rose-400 hover:text-rose-300 font-semibold underline underline-offset-2"
      >
        Refund Policy
      </Link>
      .
    </p>
  );

  return (
    <div className="min-h-screen w-full bg-[#030308] flex items-center justify-center p-3 sm:p-6 text-white selection:bg-purple-500/30">
      {/* Background */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-blue-600/10 rounded-full blur-[130px]" />
        <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-pink-600/10 rounded-full blur-[130px]" />
      </div>

      {/* Auth Card */}
      <div className="w-full max-w-[420px] rounded-3xl bg-[#090914] border border-white/10 shadow-[0_10px_40px_rgba(0,0,0,0.8)] backdrop-blur-2xl p-6 sm:p-7 relative z-10 flex flex-col transition-all">
        {/* Brand */}
        <div className="flex items-center justify-center mb-5">
          <Link to="/" title="Back to RoseSparke Home">
            <img
              src="/rosesparke.logoText.png"
              alt="RoseSparke"
              className="h-10 sm:h-11 w-auto object-contain drop-shadow-[0_0_20px_rgba(244,63,94,0.35)]"
            />
          </Link>
        </div>

        {/* Suspended User Notice */}
        {authUser?.isBanned === true && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-rose-600/15 border border-rose-500/40 flex flex-col gap-2.5 text-xs text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                Your account has been suspended for violating community guidelines:{" "}
                <strong>{authUser.banReason || "Policy violation"}</strong>.
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Link
                to="/grievance"
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white transition-colors"
              >
                Appeal Suspension
              </Link>
              <button
                type="button"
                onClick={() => logoutUser?.()}
                className="px-3 py-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 border border-rose-500/40 text-[11px] font-semibold text-rose-100 cursor-pointer transition-colors"
              >
                Sign Out
              </button>
            </div>
          </div>
        )}

        {/* Mode Switcher (hidden while completing pending Google setup) */}
        {!pendingGoogle && (
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#0d0d1a] border border-[#232338] mb-5">
            <button
              type="button"
              onClick={() => switchMode("login")}
              className={`py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                mode === "login"
                  ? "bg-gradient-to-r from-[#1d68ff] via-[#2563eb] to-[#7c3aed] text-white shadow-[0_2px_14px_rgba(29,104,255,0.4)]"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Sign In
            </button>

            <button
              type="button"
              onClick={() => switchMode("register")}
              className={`py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                mode === "register"
                  ? "bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] text-white shadow-[0_2px_14px_rgba(255,42,133,0.4)]"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">
              <span>{error}</span>
              {step === "details" && otpSendCooldown > 0 && (
                <span className="block mt-1 font-mono text-[11px] text-rose-200">
                  Please wait {otpSendCooldown}s before requesting another code.
                </span>
              )}
              {step === "otp" && otpVerifyCooldown > 0 && (
                <span className="block mt-1 font-mono text-[11px] text-rose-200">
                  Verification cooldown active: try again in {otpVerifyCooldown}s.
                </span>
              )}
            </div>
          </div>
        )}

        {/* Success Banner */}
        {successMsg && (
          <div
            role="status"
            className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-300"
          >
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="flex-1 leading-relaxed">{successMsg}</span>
          </div>
        )}

        {/* GOOGLE PROFILE COMPLETION VIEW (15-min pendingToken, no second popup) */}
        {pendingGoogle ? (
          <form onSubmit={handleCompletePendingGoogle} noValidate className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-950/50 to-pink-950/40 border border-purple-500/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                  <GoogleIcon />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <span>Complete Your Profile</span>
                  </div>
                  {pendingGoogle.maskedEmail && (
                    <div className="text-[11px] font-mono text-gray-400 truncate">
                      {pendingGoogle.maskedEmail}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setPendingGoogle(null);
                  setError("");
                  setSuccessMsg("");
                }}
                className="text-[11px] font-semibold text-gray-400 hover:text-white underline shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>

            {renderNicknameField()}
            {renderTermsCheckbox()}

            <div className="pt-1">
              <button
                type="submit"
                disabled={isGoogleLoading}
                className={`w-full py-4 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 text-white transition-all cursor-pointer shadow-lg active:scale-[0.99] bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(255,42,133,0.35)] ${
                  isGoogleLoading ? "opacity-75 cursor-not-allowed" : ""
                }`}
              >
                {isGoogleLoading ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>Creating Account...</span>
                  </>
                ) : (
                  <>
                    <span>Complete Registration</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          /* STANDARD 2-STEP EMAIL OTP + GOOGLE AUTH FORM */
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {step === "details" ? (
              <>
                {/* Email */}
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-[11px] font-bold uppercase tracking-wider text-[#b47af7] mb-2"
                  >
                    EMAIL ADDRESS <span className="text-rose-400">*</span>
                  </label>

                  <div className="bg-[#0c0c17] border border-[#24243b] focus-within:border-purple-500/80 focus-within:ring-2 focus-within:ring-purple-500/20 rounded-xl px-4 py-3.5 flex items-center gap-3.5 transition-all">
                    <Mail className="w-5 h-5 text-[#9d5bf0] shrink-0" />

                    <input
                      ref={emailInputRef}
                      id="auth-email"
                      type="email"
                      name="email"
                      autoComplete="username email"
                      autoCapitalize="none"
                      spellCheck="false"
                      inputMode="email"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setOtp("");
                        setError("");
                      }}
                      placeholder="name@example.com"
                      className="bg-transparent flex-1 text-white placeholder-gray-500 text-sm focus:outline-none"
                    />
                  </div>
                </div>

                {/* Mandatory Nickname (Register Mode) */}
                {mode === "register" && renderNicknameField()}

                {/* Terms & Conditions Consent: mandatory checkbox for registration, concise note for returning Sign In */}
                {mode === "register" ? renderTermsCheckbox() : renderLoginConsentNote()}

                {/* Step 1 Submit: Send Verification Code */}
                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={isSendingOtp || isGoogleLoading || otpSendCooldown > 0}
                    className={`w-full py-4 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 text-white transition-all cursor-pointer shadow-lg active:scale-[0.99] ${
                      mode === "login"
                        ? "bg-gradient-to-r from-[#0066ff] via-[#2563eb] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(0,102,255,0.35)]"
                        : "bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(255,42,133,0.35)]"
                    } ${
                      isSendingOtp || isGoogleLoading || otpSendCooldown > 0
                        ? "opacity-75 cursor-not-allowed"
                        : ""
                    }`}
                  >
                    {isSendingOtp ? (
                      <>
                        <RefreshCw className="w-5 h-5 animate-spin" />
                        <span>Sending Code...</span>
                      </>
                    ) : otpSendCooldown > 0 ? (
                      <span>Wait {otpSendCooldown}s to Resend</span>
                    ) : (
                      <>
                        <span>Send Verification Code</span>
                        <ArrowRight className="w-5 h-5" />
                      </>
                    )}
                  </button>
                </div>

                {/* Divider */}
                <div className="relative my-4 flex items-center">
                  <div className="flex-grow border-t border-[#232338]" />
                  <span className="flex-shrink mx-3 text-[11px] font-semibold text-gray-400 uppercase tracking-widest">
                    or continue with
                  </span>
                  <div className="flex-grow border-t border-[#232338]" />
                </div>

                {/* Google Sign-In */}
                {canUseGoogleSignIn ? (
                  <div className="w-full relative">
                    <div
                      ref={googleBtnRef}
                      inert={isGoogleGuardActive ? "" : undefined}
                      className={`w-full min-h-[44px] flex items-center justify-center rounded-xl overflow-hidden bg-[#10101d] border border-[#252538] ${
                        isGoogleLoading ? "opacity-60 pointer-events-none" : ""
                      }`}
                    />

                    {/* In-place validation guard overlay: highlights Nickname / Terms without popup or refresh */}
                    {isGoogleGuardActive && googleScriptReady && !isGoogleLoading && (
                      <button
                        type="button"
                        onClick={handleGoogleGuardClick}
                        aria-label="Complete required fields before continuing with Google"
                        className="absolute inset-0 z-10 w-full h-full rounded-xl bg-transparent cursor-pointer"
                      />
                    )}

                    {!googleScriptReady && !googleScriptFailed && (
                      <div className="mt-2 text-center text-[11px] text-gray-400">
                        Loading Google Sign-In...
                      </div>
                    )}

                    {googleScriptFailed && (
                      <div className="mt-2 text-center text-[11px] text-amber-300/90">
                        Google Sign-In could not load on this network. Please use Email OTP above.
                      </div>
                    )}

                    {isGoogleLoading && (
                      <div className="mt-2 flex items-center justify-center gap-2 text-xs text-purple-300">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Signing in with Google...</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        if (isGoogleConfigured && !isGoogleOriginSupported) {
                          setError(
                            `Google Sign-In blocks raw IP / non-HTTPS origins (${currentOrigin}). Open via localhost or HTTPS, or continue with Email OTP above.`
                          );
                        } else {
                          setError(
                            "Google Sign-In is not configured. Please continue with Email OTP."
                          );
                          emailInputRef.current?.focus();
                        }
                      }}
                      className="w-full bg-[#10101d] hover:bg-[#151528] active:bg-[#1a1a33] border border-[#252538] hover:border-white/20 rounded-xl py-3.5 px-4 flex items-center justify-center gap-3 text-white font-medium text-sm transition-all shadow-md cursor-pointer"
                    >
                      <GoogleIcon />
                      <span>Continue with Google</span>
                    </button>

                    {isGoogleConfigured && !isGoogleOriginSupported && (
                      <p className="mt-2 text-[11px] leading-relaxed text-amber-300/90 text-center">
                        Google Sign-In requires <span className="font-mono">localhost</span> or{" "}
                        <span className="font-mono">HTTPS</span>. On a LAN IP ({currentOrigin}), please use Email OTP above.
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* STEP 2: OTP VERIFICATION VIEW */
              <div className="space-y-4">
                {/* Locked Email Summary + Change Email button */}
                <div className="p-3 rounded-2xl bg-[#0c0c17] border border-[#24243b] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Mail className="w-4 h-4 text-[#9d5bf0] shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[10px] uppercase tracking-wider text-gray-400">
                        Verification Code Sent To
                      </span>
                      <span className="block text-xs font-mono font-semibold text-white truncate">
                        {email.trim().toLowerCase()}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleChangeEmail}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-purple-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Change</span>
                  </button>
                </div>

                {/* Plaintext 6-Digit Numeric OTP Input (Mobile autofill optimized) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      htmlFor="auth-otp"
                      className="text-[11px] font-bold uppercase tracking-wider text-[#b47af7]"
                    >
                      ENTER 6-DIGIT OTP CODE
                    </label>

                    <button
                      type="button"
                      onClick={() => handleSendOtp(email)}
                      disabled={isSendingOtp || otpSendCooldown > 0}
                      className="text-[11px] text-purple-400 hover:text-purple-300 font-semibold disabled:text-gray-500 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isSendingOtp
                        ? "Sending..."
                        : otpSendCooldown > 0
                        ? `Resend in ${otpSendCooldown}s`
                        : "Resend Code"}
                    </button>
                  </div>

                  <div className="bg-[#0c0c17] border border-[#24243b] focus-within:border-purple-500/80 focus-within:ring-2 focus-within:ring-purple-500/20 rounded-xl px-4 py-3.5 flex items-center gap-3.5 transition-all">
                    <Lock className="w-5 h-5 text-[#9d5bf0] shrink-0" />

                    <input
                      ref={otpInputRef}
                      id="auth-otp"
                      type="text"
                      name="otp"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otp}
                      onChange={(event) => {
                        setOtp(event.target.value.replace(/\D/g, "").slice(0, 6));
                        setError("");
                      }}
                      placeholder="123456"
                      className="bg-transparent flex-1 min-w-0 text-white placeholder-gray-600 text-base tracking-[0.35em] focus:outline-none font-mono font-bold"
                    />
                  </div>

                  {/* OTP Expiry Timer & Spam Folder Hint */}
                  <div className="mt-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono font-semibold ${
                          otpExpirySeconds > 60
                            ? "text-cyan-300"
                            : otpExpirySeconds > 0
                            ? "text-amber-300"
                            : "text-rose-400"
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        {otpExpirySeconds > 0
                          ? `Code expires in ${formatCountdown(otpExpirySeconds)}`
                          : "Code expired — click Resend Code above"}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 leading-relaxed">
                      Don&apos;t see the email? Check your Spam, Junk, or Promotions folder.
                    </p>
                  </div>
                </div>

                {/* Keep nickname editable if user wants to tweak before final verify */}
                {mode === "register" && renderNicknameField()}

                {/* Keep Terms visible on Step 2 */}
                {mode === "register" ? renderTermsCheckbox() : renderLoginConsentNote()}

                {/* Step 2 Submit: Verify & Create Account / Sign In */}
                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={isSubmitting || otpVerifyCooldown > 0}
                    className={`w-full py-4 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 text-white transition-all cursor-pointer shadow-lg active:scale-[0.99] ${
                      mode === "login"
                        ? "bg-gradient-to-r from-[#0066ff] via-[#2563eb] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(0,102,255,0.35)]"
                        : "bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(255,42,133,0.35)]"
                    } ${
                      isSubmitting || otpVerifyCooldown > 0
                        ? "opacity-75 cursor-not-allowed"
                        : ""
                    }`}
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-5 h-5 animate-spin" />
                        <span>Verifying OTP...</span>
                      </>
                    ) : otpVerifyCooldown > 0 ? (
                      <span>Try again in {otpVerifyCooldown}s</span>
                    ) : (
                      <>
                        <span>
                          {mode === "login"
                            ? "Sign In to RoseSparke"
                            : "Verify & Create Account"}
                        </span>
                        <ArrowRight className="w-5 h-5" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}

        {/* Privacy Assurance & Legal / Host Navigation Footer */}
        <div className="mt-5 pt-4 border-t border-white/5 space-y-3 text-center">
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-400 shrink-0" />
            <span>
              Private by design: Your email &amp; email photo are never shared with hosts.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px] text-gray-400">
            <Link to="/terms" className="hover:text-white transition-colors">
              Terms
            </Link>
            <span className="text-white/15">•</span>
            <Link to="/privacy" className="hover:text-white transition-colors">
              Privacy
            </Link>
            <span className="text-white/15">•</span>
            <Link to="/refund-policy" className="hover:text-white transition-colors">
              Refund Policy
            </Link>
            <span className="text-white/15">•</span>
            <Link to="/contact" className="hover:text-white transition-colors">
              Contact
            </Link>
            <span className="text-white/15">•</span>
            <Link to="/grievance" className="hover:text-rose-300 transition-colors">
              Grievance
            </Link>
          </div>

          <div className="pt-1 text-[11px] text-gray-400">
            <span>Are you a registered host? </span>
            <Link
              to="/host/login"
              className="text-purple-300 hover:text-purple-200 font-semibold underline underline-offset-2"
            >
              Host Login &rarr;
            </Link>
          </div>
        </div>
      </div>

      {/* Terms Modal (clicking "I Understand & Agree" ticks the consent box!) */}
      <TermsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
        onAccept={() => {
          setIs18PlusAccepted(true);
          setTermsError(false);
          if (error) setError("");
        }}
      />
    </div>
  );
}
