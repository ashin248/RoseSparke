import { useState, useEffect, useCallback } from "react";
import authApi, { tokenStorage } from "../../services/authApi";
import { isCrossOriginApi } from "../../utils/apiClient";
import { resolveAvatarSrc } from "../../utils/imageUpload";

const buildAuthErrorResult = (err, fallbackMessage, extra = {}) => ({
  success: false,
  status: err?.status,
  code: err?.data?.code || err?.code,
  retryAfterSeconds: err?.retryAfterSeconds || err?.data?.retryAfterSeconds,
  message: err?.data?.message || err?.message || fallbackMessage,
  ...extra,
});

/**
 * Custom hook for User Authentication & Profile actions.
 */
export function useUserAuth({ clients: _clients, bannedUsers: _bannedUsers, isUserBanned, setUserBalance }) {
  const [authUser, setAuthUser] = useState(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // Initial session restoration on mount
  useEffect(() => {
    let isMounted = true;
    async function checkSession() {
      const hasStoredToken = Boolean(tokenStorage.get());
      const pathname =
        typeof window !== "undefined" ? window.location.pathname : "";
      const isPublicOrOtherPortalRoute =
        pathname.startsWith("/host") ||
        pathname.startsWith("/admin") ||
        [
          "/auth",
          "/login",
          "/register",
          "/terms",
          "/privacy",
          "/grievance",
          "/report-abuse",
        ].includes(pathname);

      // Avoid firing guaranteed-401 /api/auth/me requests when no client token exists
      if (
        !hasStoredToken &&
        (isCrossOriginApi() ||
          isPublicOrOtherPortalRoute ||
          tokenStorage.isAvailable())
      ) {
        if (isMounted) {
          setAuthUser(null);
          setIsAuthLoading(false);
        }
        return;
      }

      try {
        const res = await authApi.getMe();
        if (isMounted && res.success && res.user) {
          setAuthUser(res.user);
          if (typeof res.user.coinBalance === "number") {
            setUserBalance(res.user.coinBalance);
          }
        }
      } catch {
        if (isMounted) setAuthUser(null);
      } finally {
        if (isMounted) setIsAuthLoading(false);
      }
    }
    checkSession();
    return () => {
      isMounted = false;
    };
  }, [setUserBalance]);

  const loginUser = useCallback(
    async (email, password) => {
      const cleanEmail = (email || "").trim().toLowerCase();

      try {
        const res = await authApi.login({ email: cleanEmail, password });
        if (res.success && res.user) {
          if (res.user.isBanned || isUserBanned(res.user.id)) {
            await authApi.logout().catch(() => {});
            return {
              success: false,
              message:
                "🚫 Access Denied: Your account has been permanently suspended by Admin for violating community guidelines.",
            };
          }
          setAuthUser(res.user);
          if (typeof res.user.coinBalance === "number") {
            setUserBalance(res.user.coinBalance);
          }
        }
        return res;
      } catch (err) {
        return buildAuthErrorResult(err, "Login failed", {
          requiresVerification: Boolean(err?.data?.requiresVerification),
        });
      }
    },
    [isUserBanned, setUserBalance]
  );

  const registerUser = useCallback(
    async ({ email, password, nickname, otp, is18PlusVerified = false, termsAccepted = false }) => {
      try {
        return await authApi.register({ email, password, nickname, otp, is18PlusVerified, termsAccepted });
      } catch (err) {
        return buildAuthErrorResult(err, "Registration failed");
      }
    },
    []
  );

  const sendUserOtp = useCallback(async (email, purpose = "verification", mode) => {
    const cleanEmail = (email || "").trim().toLowerCase();
    try {
      return await authApi.sendOtp({ email: cleanEmail, purpose, mode });
    } catch (err) {
      return buildAuthErrorResult(
        err,
        "Failed to dispatch verification code. Please try again.",
        {
          email: err?.data?.email,
          remainingSeconds: err?.data?.remainingSeconds,
        }
      );
    }
  }, []);

  const verifyUserOtp = useCallback(
    async ({ email, otp, nickname, is18PlusVerified = false, termsAccepted = false, mode }) => {
      const cleanEmail = (email || "").trim().toLowerCase();
      const cleanOtp = String(otp || "").trim();
      try {
        const res = await authApi.verifyOtp({
          email: cleanEmail,
          otp: cleanOtp,
          nickname,
          is18PlusVerified,
          termsAccepted,
          mode,
        });
        if (res.success && res.user) {
          setAuthUser(res.user);
          if (typeof res.user.coinBalance === "number") {
            setUserBalance(res.user.coinBalance);
          }
        }
        return res;
      } catch (err) {
        return buildAuthErrorResult(
          err,
          "Invalid OTP code. Please enter the correct verification code.",
          {
            email: err?.data?.email,
          }
        );
      }
    },
    [setUserBalance]
  );

  const resendUserOtp = useCallback(async (email, purpose = "verification", mode) => {
    try {
      return await authApi.resendOtp({ email, purpose, mode });
    } catch (err) {
      return buildAuthErrorResult(err, "Failed to resend code", {
        email: err?.data?.email,
        remainingSeconds: err?.data?.remainingSeconds,
      });
    }
  }, []);

  const loginWithGoogle = useCallback(
    async ({
      credential,
      pendingToken,
      nickname,
      is18PlusVerified = false,
      termsAccepted = false,
      mode = "register",
    }) => {
      try {
        const res = await authApi.googleLogin({
          credential,
          pendingToken,
          nickname,
          is18PlusVerified,
          termsAccepted,
          mode,
        });
        if (res.success && res.user) {
          setAuthUser(res.user);
          if (typeof res.user.coinBalance === "number") {
            setUserBalance(res.user.coinBalance);
          }
        }
        return res;
      } catch (err) {
        return buildAuthErrorResult(
          err,
          "Google sign-in failed. Please try again.",
          {
            email: err?.data?.email,
            requiresProfileSetup: Boolean(err?.data?.requiresProfileSetup),
            pendingToken: err?.data?.pendingToken,
            expiresInSeconds: err?.data?.expiresInSeconds,
            maskedEmail: err?.data?.maskedEmail,
          }
        );
      }
    },
    [setUserBalance]
  );

  const logoutUser = useCallback(async () => {
    try {
      await authApi.logout();
    } catch (e) {
      console.warn("Logout error:", e);
    } finally {
      setAuthUser(null);
      setUserBalance(0);
    }
  }, [setUserBalance]);

  const updateUserProfile = useCallback(async ({ nickname, avatar }) => {
    try {
      const payload = {};
      if (nickname !== undefined) payload.nickname = nickname;
      if (avatar !== undefined) payload.avatar = resolveAvatarSrc(avatar);
      const res = await authApi.updateProfile(payload);
      if (res.success && res.user) {
        setAuthUser((prev) => (prev ? { ...prev, ...res.user } : res.user));
      }
      return res;
    } catch (err) {
      return {
        success: false,
        message: err.data?.message || err.message || "Failed to update profile",
      };
    }
  }, []);

  const updateUserNickname = useCallback(
    async (newNickname, newAvatar) => {
      return updateUserProfile({
        nickname: newNickname,
        ...(newAvatar !== undefined ? { avatar: newAvatar } : {}),
      });
    },
    [updateUserProfile]
  );

  const checkNicknameAvailability = useCallback(async (nick) => {
    try {
      return await authApi.checkNickname(nick);
    } catch (err) {
      return {
        available: false,
        message: err.data?.message || "Error checking nickname",
      };
    }
  }, []);

  const forgotUserPassword = useCallback(async (email) => {
    try {
      return await authApi.forgotPassword(email);
    } catch (err) {
      return buildAuthErrorResult(err, "Failed to send reset code");
    }
  }, []);

  const resetUserPassword = useCallback(async ({ email, otp, newPassword }) => {
    try {
      return await authApi.resetPassword({ email, otp, newPassword });
    } catch (err) {
      return buildAuthErrorResult(err, "Password reset failed");
    }
  }, []);

  const browserQuickConnectUser = useCallback(
    async ({ email, nickname, is18PlusVerified = false, termsAccepted = false }) => {
      try {
        const res = await authApi.browserQuickConnect({ email, nickname, is18PlusVerified, termsAccepted });
        if (res.success && res.user) {
          setAuthUser(res.user);
          if (typeof res.user.coinBalance === "number") {
            setUserBalance(res.user.coinBalance);
          }
        }
        return res;
      } catch (err) {
        return buildAuthErrorResult(err, "Browser connect failed");
      }
    },
    [setUserBalance]
  );

  const validateUserEmail = useCallback(async (email) => {
    try {
      return await authApi.validateEmail(email);
    } catch (err) {
      return {
        valid: false,
        reason: err.data?.message || "Could not validate email address.",
      };
    }
  }, []);

  return {
    authUser,
    setAuthUser,
    isAuthLoading,
    loginUser,
    registerUser,
    sendUserOtp,
    verifyUserOtp,
    resendUserOtp,
    loginWithGoogle,
    logoutUser,
    updateUserProfile,
    updateUserNickname,
    checkNicknameAvailability,
    forgotUserPassword,
    resetUserPassword,
    browserQuickConnectUser,
    validateUserEmail,
  };
}

export default useUserAuth;
