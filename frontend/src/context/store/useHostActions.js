import { useState, useEffect, useCallback, useRef } from "react";
import hostApi from "../../services/hostApi";
import adminApi, { adminTokenStorage } from "../../services/adminApi";
import socketService from "../../services/socketService";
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

/**
 * Custom hook for Host Presence, Management, and Authentication actions.
 */
export function useHostActions({
  hosts,
  setHosts,
  setCurrentHost,
  pendingHosts,
  setPendingHosts: _setPendingHosts,
  setHostInvites,
}) {
  const [isHostAuthLoading, setIsHostAuthLoading] = useState(true);
  const pendingHostsRef = useRef(Array.isArray(pendingHosts) ? pendingHosts : []);
  useEffect(() => {
    if (Array.isArray(pendingHosts)) {
      pendingHostsRef.current = pendingHosts;
    }
  }, [pendingHosts]);
  // Real-time synchronization of Host Presence & Service Preference via Socket.io
  useEffect(() => {
    socketService.connect();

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
          updated[index] = {
            ...updated[index],
            ...(hasOnlineField ? { online: isOnline, isOnline: isOnline } : {}),
            ...(isBusy !== undefined ? { isBusy } : {}),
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
            name: data.name,
            image: resolvedPhoto,
            avatar: resolvedPhoto,
            languages: ["Malayalam", "Tamil", "English"],
            online: initialOnline,
            isOnline: initialOnline,
            isBusy: isBusy || false,
            servicePreference: servicePref || "Both",
            serviceType: data.serviceType || "both",
            walletBalance: 0,
            rating: 5.0,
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

    socketService.on("host:status-changed", handleHostStatusChanged);
    return () => {
      socketService.off("host:status-changed", handleHostStatusChanged);
    };
  }, [setHosts, setCurrentHost]);

  // Initial hosts sync & authenticated host session restoration from MongoDB backend
  useEffect(() => {
    let isMounted = true;
    async function syncBackendData() {
      const pathname =
        typeof window !== "undefined" ? window.location.pathname : "";
      const hasHostToken = (() => {
        try {
          return Boolean(localStorage.getItem("rosesparke_host_token"));
        } catch {
          return false;
        }
      })();
      const isProtectedHostRoute =
        pathname.startsWith("/host") &&
        !["/host/login", "/host/join"].includes(pathname);
      const hasHostSession =
        typeof window !== "undefined" &&
        !adminTokenStorage.get() &&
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
            setHosts(
              hostRes.hosts.map((h) => {
                const resolvedPhoto = resolveAvatarSrc(h.image || h.avatar);
                return { ...h, image: resolvedPhoto, avatar: resolvedPhoto };
              })
            );
          }
        } catch (err) {
          console.warn("[useHostActions] Failed to fetch hosts:", err?.message);
        }
      };

      if (hasHostSession) {
        // Reset host presence to offline on server first so public hosts list reflects it immediately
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

  // 1-3. Legacy local-only registration/approval actions disabled (enforced on backend /api/hosts & /api/admin)
  const registerHost = useCallback(
    () => ({
      success: false,
      message: "Host registration must be completed through the backend invite or admin registration endpoint.",
    }),
    []
  );

  const approveHost = useCallback(
    () => ({
      success: false,
      message: "Host approval must be performed via the Administrator backend API.",
    }),
    []
  );

  const rejectHost = useCallback(
    () => ({
      success: false,
      message: "Host rejection must be performed via the Administrator backend API.",
    }),
    []
  );

  // 4. Update Host Status (online, isOnline, isBusy, servicePreference, serviceType)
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
        prev.map((h) => {
          if (String(h.id) === String(hostId)) {
            return {
              ...h,
              ...updatesToApply,
            };
          }
          return h;
        })
      );

      setCurrentHost((prev) => {
        if (prev && String(prev.id) === String(hostId)) {
          return {
            ...prev,
            ...updatesToApply,
          };
        }
        return prev;
      });
    },
    [setHosts, setCurrentHost]
  );

  // 5. Add Host Directly from Admin Panel (Instant Activation)
  const addHostDirectly = useCallback(
    async (hostData) => {
      let res = null;
      try {
        res = await hostApi.registerHost({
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

      const createdDoc = res?.host;
      const realId = createdDoc?._id || createdDoc?.id;
      if (!res?.success || !realId) {
        return {
          success: false,
          message: res?.message || "Failed to register host on server.",
        };
      }

      const resolvedPhoto = resolveAvatarSrc(hostData.image || hostData.avatar);
      const rawPref = hostData.servicePreference || hostData.serviceType || "Both";
      const normPref = normalizeServicePreference(rawPref);

      const newHost = {
        id: String(realId),
        _id: String(realId),
        name: (hostData.name || "").trim(),
        age: Number(hostData.age) || 22,
        phone: (hostData.phone || "").trim(),
        image: resolvedPhoto,
        avatar: resolvedPhoto,
        languages:
          Array.isArray(hostData.languages) && hostData.languages.length > 0
            ? hostData.languages
            : ["Hindi", "English"],
        online: Boolean(createdDoc?.isOnline ?? createdDoc?.online ?? false),
        isOnline: Boolean(createdDoc?.isOnline ?? createdDoc?.online ?? false),
        isBusy: false,
        servicePreference: normPref,
        serviceType: servicePreferenceToType(normPref),
        gpayNumber: (hostData.gpayNumber || hostData.phone || "").trim(),
        bankAccount: (hostData.bankAccount || "").trim(),
        ifsc: (hostData.ifsc || "").toUpperCase().trim(),
        walletBalance: 0,
        isApproved: true,
        rating: 5.0,
        appliedAt: "Added by Admin",
        bio: hostData.bio || "Verified creator activated directly by administrator.",
        shifts: Array.isArray(hostData.shifts) ? hostData.shifts : [],
      };

      setHosts((prev) => [newHost, ...prev.filter((h) => String(h.id) !== String(realId))]);
      return { success: true, host: newHost };
    },
    [setHosts]
  );

  // 6. Toggle Host Online / Offline (Admin & Host presence)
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
        const res = await hostApi.updateStatus(hostId, {
          isOnline: nextOnline,
          online: nextOnline,
        });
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
          message: err?.data?.message || err?.message || "Failed to update host availability on server.",
        };
      }
    },
    [hosts, setHosts, setCurrentHost]
  );

  // 7. Update Host Profile (Admin and Host settings)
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
        const res = adminTokenStorage.get()
          ? await adminApi.updateLady(hostId, normalized)
          : await hostApi.updateProfile(hostId, normalized);
        if (!res?.success) {
          return {
            success: false,
            message: res?.message || "Failed to update host profile on server.",
          };
        }

        const safeLocalFields = stripHostSecrets(normalized);
        setHosts((prev) =>
          prev.map((h) =>
            String(h.id) === String(hostId)
              ? stripHostSecrets({ ...h, ...safeLocalFields })
              : h
          )
        );
        setCurrentHost((prev) =>
          prev && String(prev.id) === String(hostId)
            ? stripHostSecrets({ ...prev, ...safeLocalFields })
            : prev
        );

        return { success: true };
      } catch (err) {
        return {
          success: false,
          message: err?.data?.message || err?.message || "Failed to update host profile on server.",
        };
      }
    },
    [setHosts, setCurrentHost]
  );

  // 8. Remove Host
  const removeHost = useCallback(
    async (hostId) => {
      if (!hostId) throw new Error("Host ID is required.");
      let prevHosts = null;
      setHosts((prev) => {
        prevHosts = prev;
        return prev.filter((h) => String(h.id) !== String(hostId));
      });
      try {
        const res = await adminApi.deleteLady(hostId);
        if (!res?.success) {
          if (prevHosts) setHosts(prevHosts);
          throw new Error(res?.message || "Failed to remove host on server.");
        }
        return { success: true };
      } catch (err) {
        if (prevHosts) setHosts(prevHosts);
        throw err;
      }
    },
    [setHosts]
  );

  // 9. Update Host Security PIN (100% Backend-Authoritative)
  const updateHostPin = useCallback(
    async (hostId, newPin) => {
      const cleanPin = String(newPin || "").trim();
      if (!cleanPin || cleanPin.length < 4) {
        return { success: false, message: "Security PIN must be at least 4 characters." };
      }
      if (!hostId) {
        return { success: false, message: "Host ID is required." };
      }
      return updateHostProfile(hostId, { pin: cleanPin });
    },
    [updateHostProfile]
  );

  // 10. Host Invite Management for Admin
  const createHostInvite = useCallback(
    (inviteData) => {
      const fallbackId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `inv_${crypto.randomUUID()}`
          : `inv_${Date.now()}`;
      const newInvite = {
        id: inviteData.id || fallbackId,
        token: inviteData.token,
        phone: inviteData.phone,
        cleanPhone:
          inviteData.cleanPhone ||
          String(inviteData.phone || "").replace(/\D/g, ""),
        nameNote: (inviteData.nameNote || "").trim(),
        validity: inviteData.validity || "24h",
        createdAt: Number(inviteData.createdAt) || Date.now(),
        expiresAt:
          Number(inviteData.expiresAt) || Date.now() + 24 * 60 * 60 * 1000,
        status: inviteData.status || "pending",
        usedAt: inviteData.usedAt || null,
        role: "host",
      };
      setHostInvites((prev) => [newInvite, ...(prev || [])]);
      return newInvite;
    },
    [setHostInvites]
  );

  const revokeHostInvite = useCallback(
    (inviteId) => {
      setHostInvites((prev) =>
        (prev || []).map((inv) =>
          inv.id === inviteId ? { ...inv, status: "revoked" } : inv
        )
      );
      return { success: true };
    },
    [setHostInvites]
  );

  const deleteHostInvite = useCallback(
    (inviteId) => {
      setHostInvites((prev) =>
        (prev || []).filter((inv) => inv.id !== inviteId)
      );
      return { success: true };
    },
    [setHostInvites]
  );

  const markHostInviteUsed = useCallback(
    (tokenOrId) => {
      setHostInvites((prev) =>
        (prev || []).map((inv) =>
          inv.id === tokenOrId || inv.token === tokenOrId
            ? { ...inv, status: "used", usedAt: Date.now() }
            : inv
        )
      );
      return { success: true };
    },
    [setHostInvites]
  );

  // 11. Host Authentication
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

      // Try backend API directly with user-supplied credentials
      try {
        const res = await hostApi.login(cleanInputPhone, enteredPin);
        if (res && res.success && res.host) {
          const resolvedOnline =
            res.host.isOnline !== undefined
              ? Boolean(res.host.isOnline)
              : res.host.online !== undefined
              ? Boolean(res.host.online)
              : false;
          const hostData = stripHostSecrets({
            ...res.host,
            online: resolvedOnline,
            isOnline: resolvedOnline,
          });
          setCurrentHost(hostData);
          if (hostData.id) {
            setHosts((prev) =>
              prev.map((h) =>
                String(h.id) === String(hostData.id)
                  ? { ...h, online: resolvedOnline, isOnline: resolvedOnline, isBusy: false }
                  : h
              )
            );
          }
          if (res.token) {
            try {
              localStorage.setItem("rosesparke_host_token", res.token);
            } catch {}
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
    [setCurrentHost]
  );

  const logoutHost = useCallback(() => {
    setCurrentHost(null);
    socketService.resetSession();
    hostApi.logout?.().catch(() => {});
  }, [setCurrentHost]);

  return {
    isHostAuthLoading,
    registerHost,
    approveHost,
    rejectHost,
    updateHostStatus,
    addHostDirectly,
    toggleHostOnline,
    updateHostProfile,
    removeHost,
    updateHostPin,
    createHostInvite,
    revokeHostInvite,
    deleteHostInvite,
    markHostInviteUsed,
    loginHost,
    logoutHost,
  };
}

export default useHostActions;
