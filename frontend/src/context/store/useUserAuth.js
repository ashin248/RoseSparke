import { useState, useEffect, useCallback } from "react";
import authApi, { tokenStorage } from "../../services/authApi";
import socketService from "../../services/socketService";
import { clearIceConfigCache } from "../../services/webrtcService";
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
export function useUserAuth({ setUserBalance }) {
  const [authUser, setAuthUser] = useState(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // Initial session restoration on mount (supports both Bearer token and same-origin HTTP-only cookies)
  useEffect(() => {
    let isMounted = true;
    async function checkSession() {
      const hasStoredToken = Boolean(tokenStorage.get());
      const pathname =
        typeof window !== "undefined"
          ? window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/"
          : "";
      const isPublicOrOtherPortalRoute =
        pathname.startsWith("/host") ||
        pathname.startsWith("/admin") ||
        [
          "/auth",
          "/login",
          "/register",
          "/welcome",
          "/about",
          "/contact",
          "/refund-policy",
          "/faq",
          "/help",
          "/terms",
          "/privacy",
          "/grievance",
          "/report-abuse",
        ].includes(pathname);

      // Avoid firing guaranteed-401 /api/auth/me requests on cross-origin or other portals when no token exists
      if (!hasStoredToken && (isCrossOriginApi() || isPublicOrOtherPortalRoute)) {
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
            needsTerms: Boolean(err?.data?.needsTerms),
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
      socketService.resetSession();
      clearIceConfigCache();
      setAuthUser(null);
      setUserBalance(0);
    }
  }, [setUserBalance]);

  const updateUserProfile = useCallback(async ({ nickname, avatar, phone }) => {
    try {
      const payload = {};
      if (nickname !== undefined) payload.nickname = nickname;
      if (avatar !== undefined) payload.avatar = resolveAvatarSrc(avatar);
      if (phone !== undefined) payload.phone = phone;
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
        error: true,
        status: err?.status,
        code: err?.data?.code || err?.code || "NETWORK_ERROR",
        message: err.data?.message || "Unable to verify nickname right now.",
      };
    }
  }, []);

  const blockHost = useCallback(async (hostId) => {
    try {
      const res = await authApi.blockHost(hostId);
      if (res?.success) {
        const nextBlocked = Array.isArray(res.blockedHostIds) ? res.blockedHostIds : null;
        setAuthUser((prev) =>
          prev
            ? {
                ...prev,
                blockedHostIds: nextBlocked || [
                  ...new Set([...(prev.blockedHostIds || []), String(hostId)]),
                ],
              }
            : prev
        );
      }
      return res;
    } catch (err) {
      return {
        success: false,
        message: err?.data?.message || err?.message || "Failed to block host.",
      };
    }
  }, []);

  const unblockHost = useCallback(async (hostId) => {
    try {
      const res = await authApi.unblockHost(hostId);
      if (res?.success) {
        const nextBlocked = Array.isArray(res.blockedHostIds) ? res.blockedHostIds : null;
        setAuthUser((prev) =>
          prev
            ? {
                ...prev,
                blockedHostIds:
                  nextBlocked ||
                  (prev.blockedHostIds || []).filter((id) => String(id) !== String(hostId)),
              }
            : prev
        );
      }
      return res;
    } catch (err) {
      return {
        success: false,
        message: err?.data?.message || err?.message || "Failed to unblock host.",
      };
    }
  }, []);

  const deleteUserAccount = useCallback(
    async ({ confirmText = "DELETE" } = {}) => {
      try {
        const res = await authApi.deleteAccount({ confirmText });
        if (res?.success) {
          socketService.resetSession();
          clearIceConfigCache();
          setAuthUser(null);
          setUserBalance(0);
        }
        return res;
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to delete account.",
        };
      }
    },
    [setUserBalance]
  );

  return {
    authUser,
    setAuthUser,
    isAuthLoading,
    sendUserOtp,
    verifyUserOtp,
    loginWithGoogle,
    logoutUser,
    updateUserProfile,
    updateUserNickname,
    checkNicknameAvailability,
    blockHost,
    unblockHost,
    deleteUserAccount,
  };
}

export default useUserAuth;
