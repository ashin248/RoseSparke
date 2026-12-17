import { useState, useEffect, useCallback } from "react";
import hostApi, { hostTokenStorage } from "../../services/host/hostApi";
import adminApi, { adminTokenStorage } from "../../services/adminApi";
import socketService from "../../services/socketService";
import { clearIceConfigCache } from "../../services/webrtcService";
import { isCrossOriginApi } from "../../utils/apiClient";
import { resolveAvatarSrc } from "../../utils/imageUpload";
import {
  normalizeHostData,
  normalizeServicePreference,
  servicePreferenceToType,
} from "./storeDefaults";

function stripHostSecrets(record) {
  if (!record || typeof record !== "object") return record;
  const sanitized = { ...record };
  delete sanitized.pin;
  delete sanitized.password;
  return sanitized;
}

function isOnAdminRoute() {
  return (
    typeof window !== "undefined" &&
    String(window.location?.pathname || "").toLowerCase().startsWith("/admin")
  );
}

/**
 * Custom hook for Host Presence, Management, and Authentication actions.
 */
export function useHostActions({
  hosts,
  setHosts,
  setCurrentHost,
  isAdminAuthenticated = false,
}) {
  const [isHostAuthLoading, setIsHostAuthLoading] = useState(true);

  // Real-time synchronization of Host Presence & Service Preference via Socket.io
  useEffect(() => {
    const pathname =
      typeof window !== "undefined"
        ? window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/"
        : "";
    const isAuthOrLegalOnly = [
      "/auth",
      "/login",
      "/register",
      "/host/login",
      "/host/join",
      "/admin/login",
      "/about",
      "/contact",
      "/refund-policy",
      "/faq",
      "/help",
      "/terms",
      "/privacy",
    ].includes(pathname);

    if (!isAuthOrLegalOnly) {
      socketService.connect();
    }

    const handleHostStatusChanged = (data) => {
      const hid = String(data?.hostId || data?.userId || "");
      if (!hid) return;
      const hasOnlineField = data.online !== undefined || data.isOnline !== undefined;
      const isOnline =
        data.online !== undefined
          ? Boolean(data.online)
          : data.isOnline !== undefined
          ? Boolean(data.isOnline)
          : undefined;
      const isBusy = data.isBusy !== undefined ? Boolean(data.isBusy) : undefined;
      const hostStatus = typeof data.status === "string" ? data.status : undefined;
      const servicePref =
        data.servicePreference ||
        (data.serviceType
          ? data.serviceType === "audio"
            ? "Audio Call"
            : data.serviceType === "video"
            ? "Video Call"
            : "Both"
          : undefined);

      setHosts((prev) => {
        const index = prev.findIndex((h) => String(h.id) === hid);
        if (index >= 0) {
          const updated = [...prev];
          const incomingAvatarRaw =
            typeof data.image === "string" && data.image.trim()
              ? data.image.trim()
              : typeof data.avatar === "string" && data.avatar.trim()
              ? data.avatar.trim()
              : "";
          const resolvedIncomingAvatar = incomingAvatarRaw
            ? resolveAvatarSrc(incomingAvatarRaw)
            : null;
          updated[index] = {
            ...updated[index],
            ...(typeof data.name === "string" && data.name.trim() ? { name: data.name.trim() } : {}),
            ...(Number.isFinite(Number(data.age)) ? { age: Number(data.age) } : {}),
            ...(typeof data.bio === "string" ? { bio: data.bio } : {}),
            ...(Array.isArray(data.languages) ? { languages: data.languages } : {}),
            ...(hasOnlineField ? { online: isOnline, isOnline: isOnline } : {}),
            ...(isBusy !== undefined ? { isBusy } : {}),
            ...(hostStatus ? { status: hostStatus } : {}),
            ...(resolvedIncomingAvatar
              ? { image: resolvedIncomingAvatar, avatar: resolvedIncomingAvatar }
              : {}),
            ...(servicePref
              ? { servicePreference: servicePref, serviceType: data.serviceType || "both" }
              : {}),
          };
          return updated;
        }
        if (data.name) {
          const resolvedPhoto = resolveAvatarSrc(data.image || data.avatar);
          const initialOnline = hasOnlineField ? isOnline : false;
          const newHostEntry = {
            id: hid,
            _id: hid,
            name: data.name,
            image: resolvedPhoto,
            avatar: resolvedPhoto,
            languages: Array.isArray(data.languages) ? data.languages : [],
            online: initialOnline,
            isOnline: initialOnline,
            isBusy: isBusy || false,
            servicePreference: servicePref || "Both",
            serviceType: data.serviceType || "both",
            walletBalance: 0,
          };
          return [newHostEntry, ...prev];
        }
        return prev;
      });

      setCurrentHost((prev) => {
        if (prev && String(prev.id) === hid) {
          return {
            ...prev,
            ...(hasOnlineField ? { online: isOnline, isOnline: isOnline } : {}),
            ...(isBusy !== undefined ? { isBusy } : {}),
            ...(servicePref
              ? { servicePreference: servicePref, serviceType: data.serviceType || "both" }
              : {}),
          };
        }
        return prev;
      });
    };

    socketService.on("host:status-changed", handleHostStatusChanged, {
      autoConnect: !isAuthOrLegalOnly,
    });
    return () => {
      socketService.off("host:status-changed", handleHostStatusChanged);
    };
  }, [setHosts, setCurrentHost]);

  // Initial hosts sync & authenticated host session restoration from MongoDB backend
  useEffect(() => {
    let isMounted = true;
    async function syncBackendData() {
      const pathname =
        typeof window !== "undefined" ? window.location.pathname.toLowerCase() : "";
      const hasHostToken = Boolean(hostTokenStorage.get());
      const isProtectedHostRoute =
        pathname.startsWith("/host") &&
        !["/host/login", "/host/join"].includes(pathname);
      const hasHostSession =
        typeof window !== "undefined" &&
        !isOnAdminRoute() &&
        (hasHostToken || (!isCrossOriginApi() && isProtectedHostRoute));

      const restoreHostSession = async () => {
        if (!hasHostSession) {
          if (isMounted) setIsHostAuthLoading(false);
          return null;
        }
        try {
          // Always start in Offline status when opening/reloading the website
          const dashRes = await hostApi.getHostDashboard("", { resetPresence: true });
          if (isMounted && dashRes?.success && dashRes?.host) {
            const restoredHost = normalizeHostData({
              ...dashRes.host,
              ...dashRes.stats,
              online: false,
              isOnline: false,
              isBusy: false,
            });
            setCurrentHost(restoredHost);
            return restoredHost?.id ? String(restoredHost.id) : null;
          } else if (isMounted && dashRes?.status === 401) {
            setCurrentHost(null);
          }
        } catch {
          // Leave currentHost null if backend session invalid
        } finally {
          if (isMounted) setIsHostAuthLoading(false);
        }
        return null;
      };

      const fetchPublicHosts = async () => {
        try {
          const hostRes = await hostApi.getHosts();
          if (isMounted && hostRes && hostRes.success && Array.isArray(hostRes.hosts)) {
            setHosts(hostRes.hosts.map((h) => normalizeHostData(h)).filter(Boolean));
          }
        } catch (err) {
          console.warn("[useHostActions] Failed to fetch hosts:", err?.message);
        }
      };

      if (hasHostSession) {
        await restoreHostSession();
        await fetchPublicHosts();
      } else {
        await Promise.all([restoreHostSession(), fetchPublicHosts()]);
      }
    }
    syncBackendData();
    return () => {
      isMounted = false;
    };
  }, [setHosts, setCurrentHost]);

  // 1. Update Host Status locally (online, isOnline, isBusy, servicePreference, serviceType)
  const updateHostStatus = useCallback(
    (hostId, statusUpdates) => {
      const rawPref =
        statusUpdates.servicePreference !== undefined
          ? statusUpdates.servicePreference
          : statusUpdates.serviceType;

      const normPref = rawPref !== undefined ? normalizeServicePreference(rawPref) : undefined;
      const typePref = normPref !== undefined ? servicePreferenceToType(normPref) : undefined;

      const onlineVal =
        statusUpdates.isOnline !== undefined
          ? Boolean(statusUpdates.isOnline)
          : statusUpdates.online !== undefined
          ? Boolean(statusUpdates.online)
          : undefined;

      const busyVal =
        statusUpdates.isBusy !== undefined ? Boolean(statusUpdates.isBusy) : undefined;

      const updatesToApply = {
        ...(onlineVal !== undefined ? { online: onlineVal, isOnline: onlineVal } : {}),
        ...(busyVal !== undefined ? { isBusy: busyVal } : {}),
        ...(normPref !== undefined ? { servicePreference: normPref, serviceType: typePref } : {}),
      };

      setHosts((prev) =>
        prev.map((h) =>
          String(h.id) === String(hostId) ? { ...h, ...updatesToApply } : h
        )
      );

      setCurrentHost((prev) =>
        prev && String(prev.id) === String(hostId)
          ? { ...prev, ...updatesToApply }
          : prev
      );
    },
    [setHosts, setCurrentHost]
  );

  // 2. Add Host Directly from Admin Panel (strictly via POST /api/hosts)
  const addHostDirectly = useCallback(
    async (hostData) => {
      let res = null;
      try {
        res = await adminApi.createHost({
          ...hostData,
          isApproved: true,
          online: false,
          isOnline: false,
        });
      } catch (err) {
        console.warn("[addHostDirectly] Backend error:", err);
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to register host on server.",
        };
      }

      const createdDoc = res?.host || res?.lady;
      const realId = createdDoc?._id || createdDoc?.id;
      if (!res?.success || !realId) {
        return {
          success: false,
          message: res?.message || "Failed to register host on server.",
        };
      }

      const normalized = normalizeHostData({
        ...hostData,
        ...createdDoc,
        id: String(realId),
        _id: String(realId),
        name: (createdDoc?.name || hostData.name || "").trim(),
        phone: (createdDoc?.phone || hostData.phone || "").trim(),
        languages: Array.isArray(createdDoc?.languages)
          ? createdDoc.languages
          : Array.isArray(hostData.languages)
          ? hostData.languages
          : [],
        online: Boolean(createdDoc?.isOnline ?? createdDoc?.online ?? false),
        isOnline: Boolean(createdDoc?.isOnline ?? createdDoc?.online ?? false),
        isBusy: false,
        walletBalance: Number(createdDoc?.walletBalance) || 0,
        isApproved: true,
      });

      const safeHost = stripHostSecrets(normalized);
      setHosts((prev) => [safeHost, ...prev.filter((h) => String(h.id) !== String(realId))]);
      return { success: true, host: safeHost };
    },
    [setHosts]
  );

  // 3. Toggle Host Online / Offline (Admin uses adminApi, Host uses hostApi)
  const toggleHostOnline = useCallback(
    async (hostId) => {
      if (!hostId) {
        return { success: false, message: "Host ID is required." };
      }

      const targetHost = (hosts || []).find((h) => String(h.id) === String(hostId));
      if (!targetHost) {
        return { success: false, message: "Host not found." };
      }

      const prevOnline = Boolean(targetHost.isOnline ?? targetHost.online);
      const nextOnline = !prevOnline;

      setHosts((prev) =>
        prev.map((h) =>
          String(h.id) === String(hostId)
            ? { ...h, online: nextOnline, isOnline: nextOnline }
            : h
        )
      );
      setCurrentHost((prev) =>
        prev && String(prev.id) === String(hostId)
          ? { ...prev, online: nextOnline, isOnline: nextOnline }
          : prev
      );

      const revertState = () => {
        setHosts((prev) =>
          prev.map((h) =>
            String(h.id) === String(hostId)
              ? { ...h, online: prevOnline, isOnline: prevOnline }
              : h
          )
        );
        setCurrentHost((prev) =>
          prev && String(prev.id) === String(hostId)
            ? { ...prev, online: prevOnline, isOnline: prevOnline }
            : prev
        );
      };

      try {
        const useAdminAuth =
          isOnAdminRoute() && (Boolean(adminTokenStorage.get()) || Boolean(isAdminAuthenticated));
        const res = useAdminAuth
          ? await adminApi.updateHostStatus(hostId, { isOnline: nextOnline, online: nextOnline })
          : await hostApi.updateStatus(hostId, { isOnline: nextOnline, online: nextOnline });
        if (!res?.success) {
          revertState();
          return {
            success: false,
            message: res?.message || "Failed to update host availability on server.",
          };
        }

        socketService.updateHostStatus({
          hostId: String(hostId),
          online: nextOnline,
          isOnline: nextOnline,
        });

        return { success: true, isOnline: nextOnline };
      } catch (err) {
        console.warn("[toggleHostOnline] Backend error:", err);
        revertState();
        return {
          success: false,
          message:
            err?.data?.message || err?.message || "Failed to update host availability on server.",
        };
      }
    },
    [hosts, setHosts, setCurrentHost, isAdminAuthenticated]
  );

  // 4. Update Host Profile (strictly routed by active portal)
  const updateHostProfile = useCallback(
    async (hostId, updatedFields) => {
      if (!hostId) {
        return { success: false, message: "Host ID is required." };
      }

      const normalized = { ...updatedFields };
      if (updatedFields.image !== undefined || updatedFields.avatar !== undefined) {
        const resolvedPhoto = resolveAvatarSrc(updatedFields.image ?? updatedFields.avatar);
        normalized.image = resolvedPhoto;
        normalized.avatar = resolvedPhoto;
      }
      if (updatedFields.servicePreference !== undefined || updatedFields.serviceType !== undefined) {
        const rawPref = updatedFields.servicePreference || updatedFields.serviceType;
        const normPref = normalizeServicePreference(rawPref);
        normalized.servicePreference = normPref;
        normalized.serviceType = servicePreferenceToType(normPref);
      }

      try {
        const useAdminAuth =
          isOnAdminRoute() && (Boolean(adminTokenStorage.get()) || Boolean(isAdminAuthenticated));
        const res = useAdminAuth
          ? await adminApi.updateLady(hostId, normalized)
          : await hostApi.updateProfile(hostId, normalized);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to update host profile on server.",
          };
        }

        const safeLocalFields = stripHostSecrets(normalized);
        delete safeLocalFields.unlinkBank;
        delete safeLocalFields.unlinkUpi;
        if (normalized.unlinkBank) {
          safeLocalFields.bankAccount = "";
          safeLocalFields.bankAccountLast4 = "";
          safeLocalFields.bankAccountName = "";
          safeLocalFields.ifsc = "";
        }
        if (normalized.unlinkUpi) {
          safeLocalFields.upiId = "";
          safeLocalFields.gpayNumber = "";
        }
        if (
          typeof safeLocalFields.bankAccount === "string" &&
          safeLocalFields.bankAccount.trim() &&
          !safeLocalFields.bankAccount.includes("•")
        ) {
          const digits = safeLocalFields.bankAccount.trim();
          safeLocalFields.bankAccountLast4 = digits.slice(-4);
          safeLocalFields.bankAccount = `••••${digits.slice(-4)}`;
        }
        const serverHostPatch =
          res?.host && typeof res.host === "object"
            ? stripHostSecrets({
                ...(res.host.name !== undefined ? { name: res.host.name } : {}),
                ...(res.host.age !== undefined ? { age: res.host.age } : {}),
                ...(res.host.bio !== undefined ? { bio: res.host.bio } : {}),
                ...(res.host.email !== undefined ? { email: res.host.email } : {}),
                ...(Array.isArray(res.host.languages) ? { languages: res.host.languages } : {}),
                ...(res.host.bankAccount !== undefined ? { bankAccount: res.host.bankAccount } : {}),
                ...(res.host.bankAccountLast4 !== undefined ? { bankAccountLast4: res.host.bankAccountLast4 } : {}),
                ...(res.host.maskedBankAccount !== undefined ? { maskedBankAccount: res.host.maskedBankAccount } : {}),
                ...(res.host.bankAccountName !== undefined ? { bankAccountName: res.host.bankAccountName } : {}),
                ...(res.host.accountHolderName !== undefined ? { accountHolderName: res.host.accountHolderName } : {}),
                ...(res.host.ifsc !== undefined ? { ifsc: res.host.ifsc } : {}),
                ...(res.host.upiId !== undefined ? { upiId: res.host.upiId } : {}),
                ...(res.host.gpayNumber !== undefined ? { gpayNumber: res.host.gpayNumber } : {}),
                ...(res.host.payoutVerified !== undefined ? { payoutVerified: res.host.payoutVerified } : {}),
                ...(res.host.payoutVerifiedAt !== undefined ? { payoutVerifiedAt: res.host.payoutVerifiedAt } : {}),
                ...(res.host.preferredPayoutMethod !== undefined
                  ? { preferredPayoutMethod: res.host.preferredPayoutMethod }
                  : {}),
                ...(normalized.pin ? { hasPin: true } : {}),
              })
            : normalized.pin
            ? { hasPin: true }
            : {};

        const mergedLocalPatch = { ...safeLocalFields, ...serverHostPatch };
        setHosts((prev) =>
          prev.map((h) =>
            String(h.id) === String(hostId)
              ? stripHostSecrets({ ...h, ...mergedLocalPatch })
              : h
          )
        );
        setCurrentHost((prev) =>
          prev && String(prev.id) === String(hostId)
            ? stripHostSecrets({ ...prev, ...mergedLocalPatch })
            : prev
        );

        return { success: true, host: res?.host };
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to update host profile on server.",
        };
      }
    },
    [setHosts, setCurrentHost, isAdminAuthenticated]
  );

  // 5. Remove Host (Admin — surgical rollback on failure)
  const removeHost = useCallback(
    async (hostId) => {
      if (!hostId) throw new Error("Host ID is required.");
      const idStr = String(hostId);
      const removedHost = (hosts || []).find((h) => String(h.id) === idStr) || null;
      setHosts((prev) => prev.filter((h) => String(h.id) !== idStr));

      try {
        const res = await adminApi.deleteLady(idStr);
        if (!res?.success) {
          if (removedHost) {
            setHosts((prev) =>
              prev.some((h) => String(h.id) === idStr) ? prev : [removedHost, ...prev]
            );
          }
          throw new Error(res?.message || "Failed to remove host on server.");
        }
        return { success: true };
      } catch (err) {
        if (removedHost) {
          setHosts((prev) =>
            prev.some((h) => String(h.id) === idStr) ? prev : [removedHost, ...prev]
          );
        }
        throw err;
      }
    },
    [hosts, setHosts]
  );

  // 6. Host Authentication
  const loginHost = useCallback(
    async (phone, pin) => {
      const cleanInputPhone = String(phone || "").replace(/\D/g, "");
      if (!cleanInputPhone) {
        return { success: false, message: "Please enter your phone number" };
      }

      const enteredPin = String(pin || "").trim();
      if (!enteredPin) {
        return { success: false, message: "Please enter your security PIN / Password" };
      }

      try {
        const res = await hostApi.login(cleanInputPhone, enteredPin);
        if (res && res.success && res.host) {
          const hostData = stripHostSecrets(normalizeHostData(res.host));
          setCurrentHost(hostData);
          if (hostData?.id) {
            setHosts((prev) =>
              prev.map((h) =>
                String(h.id) === String(hostData.id)
                  ? {
                      ...h,
                      online: hostData.online,
                      isOnline: hostData.isOnline,
                      isBusy: false,
                    }
                  : h
              )
            );
          }
          return { success: true, host: hostData };
        }
        if (res && res.success === false) {
          return {
            success: false,
            status: res.status,
            code: res.code,
            retryAfterSeconds: res.retryAfterSeconds,
            message: res.message || "Invalid phone number or security PIN.",
          };
        }
      } catch (err) {
        const status = err?.status ?? err?.response?.status;
        return {
          success: false,
          status,
          code: err?.data?.code || err?.code,
          retryAfterSeconds: err?.retryAfterSeconds || err?.data?.retryAfterSeconds,
          message:
            err?.data?.message ||
            err?.message ||
            "Unable to verify host credentials with server. Please check connection.",
        };
      }

      return {
        success: false,
        message: "Unable to authenticate host account with server.",
      };
    },
    [setCurrentHost, setHosts]
  );

  const logoutHost = useCallback(() => {
    setCurrentHost(null);
    socketService.resetSession();
    clearIceConfigCache();
    hostApi.logout?.().catch(() => {});
  }, [setCurrentHost]);

  return {
    isHostAuthLoading,
    updateHostStatus,
    addHostDirectly,
    toggleHostOnline,
    updateHostProfile,
    removeHost,
    loginHost,
    logoutHost,
  };
}

export default useHostActions;
