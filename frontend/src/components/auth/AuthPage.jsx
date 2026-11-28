
import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  Mail,
  Lock,
  User,
  Info,
  Eye,
  EyeOff,
  ArrowRight,
  Check,
  CheckCircle,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";
import { playConnectedSound } from "../../utils/soundEffects";
import TermsModal from "../common/TermsModal";

const GOOGLE_CLIENT_ID = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID || ""
).trim();

const isGoogleConfigured = Boolean(
  GOOGLE_CLIENT_ID &&
  !GOOGLE_CLIENT_ID.includes("your_google_client_id")
);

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
  } = useRoseSparkeStore();

  const { supported: isGoogleOriginSupported, origin: currentOrigin } =
    getGoogleOriginSupport();
  const canUseGoogleSignIn = isGoogleConfigured && isGoogleOriginSupported;

  const initialMode = location.pathname.includes("register")
    ? "register"
    : "login";

  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [nickname, setNickname] = useState("");
  const [showOtp, setShowOtp] = useState(false);

  // Consent must be explicitly selected by the user.
  const [is18PlusAccepted, setIs18PlusAccepted] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  const [resendCountdown, setResendCountdown] = useState(0);
  const [rateLimitCountdown, setRateLimitCountdown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleScriptReady, setGoogleScriptReady] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const otpInputRef = useRef(null);
  const emailInputRef = useRef(null);
  const googleBtnRef = useRef(null);
  const is18PlusRef = useRef(is18PlusAccepted);
  const nicknameRef = useRef(nickname);
  const modeRef = useRef(mode);

  useEffect(() => {
    is18PlusRef.current = is18PlusAccepted;
    nicknameRef.current = nickname;
    modeRef.current = mode;
  }, [is18PlusAccepted, nickname, mode]);

  useEffect(() => {
    setMode(location.pathname.includes("register") ? "register" : "login");
  }, [location.pathname]);

  // Remove legacy saved-email caches.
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

  // Redirect authenticated users.
  useEffect(() => {
    if (!isAuthLoading && authUser && authUser.isBanned !== true) {
      navigate(redirectPath, { replace: true });
    }
  }, [authUser, isAuthLoading, navigate, redirectPath]);

  // OTP resend countdown.
  useEffect(() => {
    if (resendCountdown <= 0) return;

    const timer = setTimeout(() => {
      setResendCountdown((previous) => Math.max(0, previous - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [resendCountdown]);

  // HTTP 429 rate-limit cooldown countdown.
  useEffect(() => {
    if (rateLimitCountdown <= 0) return;

    const timer = setTimeout(() => {
      setRateLimitCountdown((previous) => Math.max(0, previous - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [rateLimitCountdown]);

  const applyCooldownFromResult = (result, { syncResend = false } = {}) => {
    if (!result || result.code === "OTP_MAX_ATTEMPTS") {
      return;
    }
    const retrySecs =
      Number(result.retryAfterSeconds) > 0
        ? Math.ceil(Number(result.retryAfterSeconds))
        : result.status === 429
        ? 60
        : 0;
    if (retrySecs > 0) {
      setRateLimitCountdown(retrySecs);
      if (syncResend) {
        setResendCountdown((previous) => Math.max(previous, retrySecs));
      }
    }
  };

  const switchMode = (newMode) => {
    if (newMode === mode) return;

    triggerHaptic(10);
    setMode(newMode);
    setError("");
    setSuccessMsg("");
    setOtp("");
    setResendCountdown(0);
  };

  const isValidEmail = (value) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());

  const handleSendOtp = async (targetEmail = email) => {
    const cleanEmail = String(targetEmail || "").trim().toLowerCase();

    if (!cleanEmail) {
      setError("Please enter your email address first.");
      triggerHaptic(20);
      return false;
    }

    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address.");
      triggerHaptic(20);
      return false;
    }

    if (typeof sendUserOtp !== "function") {
      setError("OTP service is currently unavailable. Please try again later.");
      return false;
    }

    if (isSendingOtp || resendCountdown > 0 || rateLimitCountdown > 0) {
      return false;
    }

    setError("");
    setSuccessMsg("");
    setIsSendingOtp(true);
    triggerHaptic(10);

    try {
      const res = await sendUserOtp(
        cleanEmail,
        "verification",
        mode
      );

      if (res?.success === true) {
        triggerHaptic([15, 30]);

        // Never expose OTP/debug codes in the frontend.
        setSuccessMsg(
          `Verification code sent to ${cleanEmail}. Please check your inbox.`
        );

        setResendCountdown(
          Number(res.remainingSeconds) > 0
            ? Number(res.remainingSeconds)
            : 60
        );

        setTimeout(() => {
          otpInputRef.current?.focus();
        }, 150);

        return true;
      }

      if (res?.code === "ACCOUNT_NOT_FOUND") {
        setMode("register");
        setOtp("");
        setSuccessMsg("");
        setError(
          `No account found for ${cleanEmail}. Switched to Create Account.`
        );
        return false;
      }

      if (res?.remainingSeconds) {
        setResendCountdown(Number(res.remainingSeconds));
      }
      applyCooldownFromResult(res, { syncResend: true });

      setError(
        res?.message || "Failed to send verification code. Please try again."
      );

      triggerHaptic([25, 40]);
      return false;
    } catch (err) {
      applyCooldownFromResult(err, { syncResend: true });
      setError(
        err?.message || "Failed to send verification code. Please try again."
      );
      return false;
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (isSubmitting || isSendingOtp || rateLimitCountdown > 0) return;

    setError("");
    setSuccessMsg("");

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = String(otp || "").trim();

    if (!cleanEmail) {
      setError("Please enter your email address.");
      triggerHaptic(20);
      return;
    }

    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address.");
      triggerHaptic(20);
      return;
    }

    // First submission sends OTP.
    if (!cleanOtp) {
      await handleSendOtp(cleanEmail);
      return;
    }

    if (!is18PlusAccepted) {
      setError(
        "Please confirm that you are 18 or older and accept the Terms & Conditions."
      );
      triggerHaptic(20);
      return;
    }

    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the complete 6-digit OTP code.");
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
        nickname:
          mode === "register" && nickname.trim()
            ? nickname.trim()
            : undefined,
        is18PlusVerified: true,
        termsAccepted: true,
        mode,
      });

      if (res?.success === true) {
        triggerHaptic([20, 50]);
        playConnectedSound();
        navigate(redirectPath, { replace: true });
        return;
      }

      if (res?.code === "ACCOUNT_NOT_FOUND") {
        setMode("register");
        setSuccessMsg("");
        setError(
          `No account found for ${cleanEmail}. Switched to Create Account.`
        );
        return;
      }

      applyCooldownFromResult(res);
      triggerHaptic([25, 45]);
      setError(
        res?.message || "Invalid or expired OTP code. Please try again."
      );
    } catch (err) {
      applyCooldownFromResult(err);
      triggerHaptic([25, 45]);
      setError(
        err?.message || "Verification failed. Please check the code."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Google Identity Services.
  useEffect(() => {
    if (!canUseGoogleSignIn) return;

    let cancelled = false;
    let pollTimer = null;

    const handleCredentialResponse = async (response) => {
      if (!response?.credential) {
        setError("Google Sign-In did not return a credential.");
        return;
      }

      if (!is18PlusRef.current) {
        setError(
          "Please confirm you are 18 or older and accept the Terms & Conditions."
        );
        triggerHaptic(20);
        return;
      }

      if (typeof loginWithGoogle !== "function") {
        setError("Google Sign-In service is unavailable.");
        return;
      }

      setError("");
      setSuccessMsg("");
      setIsGoogleLoading(true);
      triggerHaptic(15);

      try {
        const res = await loginWithGoogle({
          credential: response.credential,
          nickname:
            modeRef.current === "register" &&
            nicknameRef.current.trim()
              ? nicknameRef.current.trim()
              : undefined,
          is18PlusVerified: true,
          termsAccepted: true,
          mode: modeRef.current,
        });

        if (res?.success === true) {
          triggerHaptic([20, 50]);
          playConnectedSound();
          navigate(redirectPath, { replace: true });
          return;
        }

        if (res?.code === "ACCOUNT_NOT_FOUND") {
          setMode("register");

          if (res.email) {
            setEmail(res.email);
          }

          setOtp("");
          setSuccessMsg("");
          setError(
            "No account found. Switched to Create Account. Continue with Google to register."
          );
          return;
        }

        applyCooldownFromResult(res);
        triggerHaptic([25, 45]);
        setError(
          res?.message || "Google Sign-In failed. Please try again."
        );
      } catch (err) {
        applyCooldownFromResult(err);
        triggerHaptic([25, 45]);
        setError(
          err?.message || "Google Sign-In failed. Please try again."
        );
      } finally {
        setIsGoogleLoading(false);
      }
    };

    const initializeGoogle = () => {
      if (cancelled || !window.google?.accounts?.id) {
        return false;
      }

      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: "popup",
      });

      if (googleBtnRef.current) {
        googleBtnRef.current.innerHTML = "";

        const width = Math.max(
          240,
          Math.min(372, googleBtnRef.current.offsetWidth || 360)
        );

        window.google.accounts.id.renderButton(
          googleBtnRef.current,
          {
            type: "standard",
            theme: "filled_black",
            size: "large",
            text: "continue_with",
            shape: "rectangular",
            logo_alignment: "center",
            width,
          }
        );
      }

      setGoogleScriptReady(true);

      try {
        window.google.accounts.id.prompt();
      } catch {
        // Google One Tap is optional.
      }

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
        script.onerror = () => {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };
        document.head.appendChild(script);
      }

      let attempts = 0;
      const MAX_ATTEMPTS = 50;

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
  }, [canUseGoogleSignIn, loginWithGoogle, navigate, redirectPath]);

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
        <div className="flex items-center justify-center mb-6">
          <img
            src="/rosesparke.logoText.png"
            alt="RoseSparke"
            className="h-10 sm:h-11 w-auto object-contain drop-shadow-[0_0_20px_rgba(244,63,94,0.35)]"
          />
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#0d0d1a] border border-[#232338] mb-6">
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

        {/* Error */}
        {error && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300 animate-in fade-in duration-200"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">
              <span>{error}</span>
              {rateLimitCountdown > 0 && (
                <span className="block mt-1 font-mono text-[11px] text-rose-200">
                  Cooldown active: try again in {rateLimitCountdown}s
                </span>
              )}
            </div>
          </div>
        )}

        {/* Success */}
        {successMsg && (
          <div
            role="status"
            className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-300 animate-in fade-in duration-200"
          >
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="flex-1 leading-relaxed">{successMsg}</span>
          </div>
        )}

        {/* Auth Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Email */}
          <div>
            <label
              htmlFor="auth-email"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#b47af7] mb-2"
            >
              EMAIL ADDRESS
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
                  setError("");
                }}
                placeholder="name@example.com"
                required
                className="bg-transparent flex-1 text-white placeholder-gray-500 text-sm focus:outline-none"
              />
            </div>
          </div>

          {/* OTP */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="auth-otp"
                className="text-[11px] font-bold uppercase tracking-wider text-[#b47af7]"
              >
                OTP CODE
              </label>

              {resendCountdown > 0 && (
                <span className="text-[10px] text-gray-400">
                  Resend in {resendCountdown}s
                </span>
              )}
            </div>

            <div className="bg-[#0c0c17] border border-[#24243b] focus-within:border-purple-500/80 focus-within:ring-2 focus-within:ring-purple-500/20 rounded-xl px-4 py-3.5 flex items-center gap-3.5 transition-all">
              <Lock className="w-5 h-5 text-[#9d5bf0] shrink-0" />

              <input
                ref={otpInputRef}
                id="auth-otp"
                type={showOtp ? "text" : "password"}
                name="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(event) => {
                  setOtp(event.target.value.replace(/\D/g, ""));
                  setError("");
                }}
                placeholder="Enter 6-digit OTP"
                className="bg-transparent flex-1 min-w-0 text-white placeholder-gray-500 text-sm tracking-wider focus:outline-none font-mono"
              />

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSendOtp()}
                  disabled={
                    isSendingOtp || resendCountdown > 0 || rateLimitCountdown > 0
                  }
                  className="text-[11px] text-purple-400 hover:text-purple-300 font-semibold disabled:text-gray-500 disabled:cursor-not-allowed"
                  title="Send OTP to email"
                >
                  {isSendingOtp ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : Math.max(resendCountdown, rateLimitCountdown) > 0 ? (
                    `${Math.max(resendCountdown, rateLimitCountdown)}s`
                  ) : (
                    otp ? "Resend" : "Get Code"
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowOtp((previous) => !previous)}
                  aria-label={showOtp ? "Hide OTP" : "Show OTP"}
                  className="text-gray-400 hover:text-white cursor-pointer transition-colors p-0.5"
                >
                  {showOtp ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Nickname */}
          {mode === "register" && (
            <div className="animate-in fade-in duration-200">
              <label
                htmlFor="auth-nickname"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#2dd4bf] mb-2"
              >
                NICKNAME (OPTIONAL)
              </label>

              <div className="bg-[#0c0c17] border border-[#24243b] focus-within:border-teal-500/80 focus-within:ring-2 focus-within:ring-teal-500/20 rounded-xl px-4 py-3.5 flex items-center gap-3.5 transition-all">
                <User className="w-5 h-5 text-[#9d5bf0] shrink-0" />

                <input
                  id="auth-nickname"
                  type="text"
                  name="nickname"
                  value={nickname}
                  onChange={(event) =>
                    setNickname(
                      event.target.value
                        .replace(/[^a-zA-Z0-9_]/g, "")
                        .slice(0, 20)
                    )
                  }
                  placeholder="e.g. Alex_Spark"
                  maxLength={20}
                  autoComplete="nickname"
                  className="bg-transparent flex-1 text-white placeholder-gray-500 text-sm focus:outline-none"
                />
              </div>

              <div className="flex items-start gap-2 mt-2 text-gray-300">
                <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <p className="text-xs leading-relaxed text-gray-300">
                  Your nickname is visible to hosts and callers instead of your private email.
                </p>
              </div>
            </div>
          )}

          {/* Divider */}
          <div className="relative my-5 flex items-center">
            <div className="flex-grow border-t border-[#232338]" />
            <span className="flex-shrink mx-3 text-[11px] font-semibold text-gray-400 uppercase tracking-widest">
              or continue with
            </span>
            <div className="flex-grow border-t border-[#232338]" />
          </div>

          {/* Google Sign-In */}
          {canUseGoogleSignIn ? (
            <div className="w-full">
              <div
                ref={googleBtnRef}
                className={`w-full min-h-[44px] flex items-center justify-center rounded-xl overflow-hidden bg-[#10101d] border border-[#252538] ${
                  isGoogleLoading ? "opacity-60 pointer-events-none" : ""
                }`}
              />

              {!googleScriptReady && (
                <div className="mt-2 text-center text-[11px] text-gray-400">
                  Loading Google Sign-In...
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
                      `Google Sign-In blocks raw IP / non-HTTPS origins (${currentOrigin}) with Error 400: origin_mismatch. Open the app via http://localhost:8956 or an HTTPS URL, or sign in with Email OTP above.`
                    );
                  } else {
                    setError(
                      "Google Sign-In is not configured. Please continue with email OTP."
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

          {/* Age and Terms Consent */}
          <div className="pt-1">
            <label className="flex items-start gap-2.5 cursor-pointer group select-none">
              <div className="relative flex items-center justify-center mt-0.5 shrink-0">
                <input
                  type="checkbox"
                  checked={is18PlusAccepted}
                  onChange={(event) => {
                    setIs18PlusAccepted(event.target.checked);
                    if (error) setError("");
                  }}
                  className="sr-only peer"
                />

                <div
                  className={`w-[18px] h-[18px] rounded-md border flex items-center justify-center transition-all duration-200 ${
                    is18PlusAccepted
                      ? "bg-rose-500 border-rose-500 text-white shadow-sm"
                      : "bg-white/[0.04] border-white/20 group-hover:border-rose-400/50"
                  }`}
                >
                  <Check
                    className={`w-3 h-3 stroke-[3] transition-opacity ${
                      is18PlusAccepted ? "opacity-100" : "opacity-0"
                    }`}
                  />
                </div>
              </div>

              <span className="text-xs text-gray-400 leading-relaxed font-normal">
                I confirm that I am 18 or older and agree to the{" "}
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setIsTermsModalOpen(true);
                  }}
                  className="text-rose-400 hover:text-rose-300 font-medium underline underline-offset-2 transition-colors cursor-pointer"
                >
                  Terms &amp; Community Guidelines
                </button>
                .
              </span>
            </label>
          </div>

          {/* Submit */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={
                isSubmitting ||
                isSendingOtp ||
                isGoogleLoading ||
                rateLimitCountdown > 0
              }
              className={`w-full py-4 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 text-white transition-all cursor-pointer shadow-lg active:scale-[0.99] ${
                mode === "login"
                  ? "bg-gradient-to-r from-[#0066ff] via-[#2563eb] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(0,102,255,0.35)]"
                  : "bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] hover:opacity-95 shadow-[0_4px_20px_rgba(255,42,133,0.35)]"
              } ${
                isSubmitting ||
                isSendingOtp ||
                isGoogleLoading ||
                rateLimitCountdown > 0
                  ? "opacity-75 cursor-not-allowed"
                  : ""
              }`}
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>Verifying OTP...</span>
                </>
              ) : isSendingOtp ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>Sending Code...</span>
                </>
              ) : rateLimitCountdown > 0 ? (
                <span>Try again in {rateLimitCountdown}s</span>
              ) : (
                <>
                  <span>
                    {otp
                      ? mode === "login"
                        ? "Sign In to RoseSparke"
                        : "Verify & Create Account"
                      : "Send Verification Code"}
                  </span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </div>
        </form>

        {/* Footer */}
        <div className="mt-6 text-center text-[11px] text-gray-500">
          <span>
            By continuing, you agree to RoseSparke Community Safety & Guidelines.
          </span>
        </div>
      </div>

      {/* Terms Modal */}
      <TermsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
      />
    </div>
  );
}
