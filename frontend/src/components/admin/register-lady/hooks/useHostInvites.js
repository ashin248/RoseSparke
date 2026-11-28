import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import adminApi from "../../../../services/adminApi";
import {
  playAdminSuccessSound,
  playAdminErrorSound,
  playAdminStepSound,
  triggerAdminHaptic,
} from "../../../../utils/adminAuth";
import { buildWhatsAppInviteUrl } from "../../../../utils/inviteCrypto";
import { validateInviteGeneration, sanitizeDigits } from "../utils/hostValidation";
import {
  getSafeAppOrigin,
  copyToClipboardSafe,
} from "../utils/hostFormatters";

function normalizeServerInvite(inv) {
  if (!inv) return null;
  const status = inv.isRevoked
    ? "revoked"
    : inv.isUsed
    ? "used"
    : inv.status || "pending";
  return {
    id: String(inv._id || inv.id),
    token: inv.token,
    phone: inv.phone,
    cleanPhone: String(inv.phone || "").replace(/\D/g, ""),
    nameNote: inv.name || inv.nameNote || "Host Onboarding",
    validity: inv.validity || "24h",
    createdAt: inv.createdAt ? new Date(inv.createdAt).getTime() : Date.now(),
    expiresAt: inv.expiresAt ? new Date(inv.expiresAt).getTime() : null,
    usedAt: inv.usedAt ? new Date(inv.usedAt).getTime() : null,
    status,
  };
}

export function useHostInvites(setToast) {
  const [serverInvites, setServerInvites] = useState([]);

  // Generator form state
  const [invitePhone, setInvitePhone] = useState("");
  const [nameNote, setNameNote] = useState("");
  const [validity, setValidity] = useState("24h");
  const [isGenerating, setIsGenerating] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [generatedInvite, setGeneratedInvite] = useState(null);
  const [hasCopiedMain, setHasCopiedMain] = useState(false);

  // Tracking table state
  const [trackingFilter, setTrackingFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedRowId, setCopiedRowId] = useState(null);
  const [selectedInviteModal, setSelectedInviteModal] = useState(null);
  const [activeMenuId, setActiveMenuId] = useState(null);

  const menuRef = useRef(null);

  const loadServerInvites = useCallback(async () => {
    try {
      const res = await adminApi.getHostInvites();
      if (res?.success && Array.isArray(res.invites)) {
        setServerInvites(res.invites.map(normalizeServerInvite).filter(Boolean));
      }
    } catch {
      // Keep local list fallback if offline
    }
  }, []);

  useEffect(() => {
    loadServerInvites();
  }, [loadServerInvites]);

  // Outside click listener for row dropdown menus
  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setActiveMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Real-time 30s interval for invite expiration
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Generate Server-Signed AES-256 Invite Token
  const handleGenerateInvite = useCallback(
    async (e) => {
      e.preventDefault();
      if (isGenerating) return;
      setInviteError("");

      const validation = validateInviteGeneration({ invitePhone });
      if (!validation.isValid) {
        setInviteError(validation.error);
        triggerAdminHaptic("error");
        playAdminErrorSound();
        return;
      }

      setIsGenerating(true);
      playAdminStepSound();
      triggerAdminHaptic("tap");

      try {
        const rawDigits = sanitizeDigits(invitePhone);
        const formattedPhone = `+91 ${rawDigits}`;
        const cleanPhone = `91${rawDigits}`;
        const now = Date.now();
        const cleanNameNote = nameNote.trim() || "Host Onboarding";

        const apiRes = await adminApi.registerLady({
          phone: formattedPhone,
          name: cleanNameNote,
          validity,
        });

        if (!apiRes?.success || !apiRes?.token || !apiRes?.invite) {
          throw new Error(
            apiRes?.message || "Failed to generate secure invite on server."
          );
        }

        const encryptedToken = apiRes.token;
        const origin = getSafeAppOrigin();
        const inviteUrl = origin
          ? `${origin}/host/join?invite=${encryptedToken}`
          : apiRes.inviteUrl || `/host/join?invite=${encryptedToken}`;

        const serverDoc = apiRes.invite;
        const inviteId = String(serverDoc._id || serverDoc.id);
        const resolvedExpiresAt = serverDoc.expiresAt
          ? new Date(serverDoc.expiresAt).getTime()
          : null;

        setServerInvites((prev) => {
          const normalized = {
            id: inviteId,
            token: encryptedToken,
            phone: formattedPhone,
            cleanPhone,
            nameNote: cleanNameNote,
            validity: serverDoc.validity || validity,
            createdAt: serverDoc.createdAt ? new Date(serverDoc.createdAt).getTime() : now,
            expiresAt: resolvedExpiresAt,
            usedAt: null,
            status: "pending",
          };
          return [normalized, ...(prev || []).filter((item) => item.id !== inviteId)];
        });

        const resultObj = {
          id: inviteId,
          token: encryptedToken,
          url: inviteUrl,
          phone: formattedPhone,
          cleanPhone,
          nameNote: cleanNameNote,
          validity: serverDoc.validity || validity,
          expiresAt: resolvedExpiresAt,
          createdAt: now,
        };

        setGeneratedInvite(resultObj);
        playAdminSuccessSound();
        triggerAdminHaptic("success");
        if (setToast) {
          setToast({
            message: "Secure 256-Bit Encrypted Invite Link Generated!",
            type: "success",
          });
        }
      } catch (err) {
        setInviteError(err?.message || "Failed to generate encrypted token. Please try again.");
        playAdminErrorSound();
        triggerAdminHaptic("error");
      } finally {
        setIsGenerating(false);
      }
    },
    [isGenerating, invitePhone, validity, nameNote, setToast]
  );

  // Copy Main Link to Clipboard
  const handleCopyMainLink = useCallback(async () => {
    if (!generatedInvite?.url) return;
    const copied = await copyToClipboardSafe(generatedInvite.url);
    if (copied) {
      setHasCopiedMain(true);
      triggerAdminHaptic("success");
      playAdminSuccessSound();
      if (setToast) {
        setToast({
          message: "Encrypted invite link copied to clipboard!",
          type: "success",
        });
      }
      setTimeout(() => setHasCopiedMain(false), 3000);
    } else if (setToast) {
      setToast({ message: "Unable to copy to clipboard.", type: "call" });
    }
  }, [generatedInvite, setToast]);

  // Dispatch Main Link via WhatsApp
  const handleDispatchMainWhatsApp = useCallback(() => {
    if (!generatedInvite) return;
    triggerAdminHaptic("tap");
    playAdminStepSound();

    const waUrl = buildWhatsAppInviteUrl({
      phone: generatedInvite.phone,
      cleanPhone: generatedInvite.cleanPhone,
      nameNote: generatedInvite.nameNote,
      inviteUrl: generatedInvite.url,
      validity: generatedInvite.validity,
    });

    window.open(waUrl, "_blank", "noopener,noreferrer");
  }, [generatedInvite]);

  // Copy Table Row Link
  const handleCopyRowLink = useCallback(
    async (invite) => {
      if (!invite?.token) return;
      const origin = getSafeAppOrigin();
      const fullUrl = origin
        ? `${origin}/host/join?invite=${invite.token}`
        : `/host/join?invite=${invite.token}`;

      const copied = await copyToClipboardSafe(fullUrl);
      if (copied) {
        setCopiedRowId(invite.id);
        triggerAdminHaptic("success");
        playAdminSuccessSound();
        if (setToast) {
          setToast({
            message: `Copied invite link for ${invite.phone}!`,
            type: "success",
          });
        }
        setTimeout(() => setCopiedRowId(null), 2500);
      } else if (setToast) {
        setToast({ message: "Failed to copy link.", type: "call" });
      }
    },
    [setToast]
  );

  // Dispatch Table Row via WhatsApp
  const handleDispatchRowWhatsApp = useCallback((invite) => {
    if (!invite) return;
    triggerAdminHaptic("tap");
    playAdminStepSound();

    const origin = getSafeAppOrigin();
    const fullUrl = origin
      ? `${origin}/host/join?invite=${invite.token}`
      : `/host/join?invite=${invite.token}`;

    const waUrl = buildWhatsAppInviteUrl({
      phone: invite.phone,
      cleanPhone: invite.cleanPhone,
      nameNote: invite.nameNote,
      inviteUrl: fullUrl,
      validity: invite.validity,
    });

    window.open(waUrl, "_blank", "noopener,noreferrer");
  }, []);

  // Revoke an invite
  const handleRevokeInvite = useCallback(
    async (inviteId) => {
      try {
        const apiRes = await adminApi.revokeHostInvite(inviteId);
        if (apiRes?.success === false) {
          throw new Error(apiRes?.message || "Failed to revoke invite token on server.");
        }
        setServerInvites((prev) =>
          Array.isArray(prev)
            ? prev.map((inv) =>
                inv.id === inviteId ? { ...inv, status: "revoked" } : inv
              )
            : prev
        );
        triggerAdminHaptic("error");
        playAdminErrorSound();
        if (setToast) {
          setToast({ message: "Invite token revoked and invalidated.", type: "call" });
        }
      } catch (err) {
        triggerAdminHaptic("error");
        playAdminErrorSound();
        if (setToast) {
          setToast({
            message: err?.message || "Failed to revoke invite token.",
            type: "warning",
          });
        }
      } finally {
        setActiveMenuId(null);
      }
    },
    [setToast]
  );

  // Delete an invite
  const handleDeleteInvite = useCallback(
    async (inviteId) => {
      try {
        const apiRes = await adminApi.deleteHostInvite(inviteId);
        if (apiRes?.success === false) {
          throw new Error(apiRes?.message || "Failed to delete invite record on server.");
        }
        setServerInvites((prev) =>
          Array.isArray(prev) ? prev.filter((inv) => inv.id !== inviteId) : prev
        );
        triggerAdminHaptic("tap");
        playAdminStepSound();
        if (setToast) {
          setToast({ message: "Invite removed from audit history.", type: "success" });
        }
      } catch (err) {
        triggerAdminHaptic("error");
        playAdminErrorSound();
        if (setToast) {
          setToast({
            message: err?.message || "Failed to delete invite record.",
            type: "warning",
          });
        }
      } finally {
        setActiveMenuId(null);
      }
    },
    [setToast]
  );

  // Dynamic status computation
  const processedInvites = useMemo(() => {
    const sourceInvites = Array.isArray(serverInvites) ? serverInvites : [];
    return sourceInvites.map((inv) => {
      let computedStatus = inv.status || "pending";
      if (computedStatus === "pending" && inv.expiresAt != null) {
        const expiryMs =
          typeof inv.expiresAt === "number"
            ? inv.expiresAt
            : new Date(inv.expiresAt).getTime();
        if (Number.isFinite(expiryMs) && currentTime > expiryMs) {
          computedStatus = "expired";
        }
      }
      return {
        ...inv,
        computedStatus,
      };
    });
  }, [serverInvites, currentTime]);

  // Filtered Invites
  const filteredInvites = useMemo(() => {
    return processedInvites.filter((inv) => {
      if (trackingFilter !== "all" && inv.computedStatus !== trackingFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesPhone = String(inv.phone || "").toLowerCase().includes(q);
        const matchesName = String(inv.nameNote || "").toLowerCase().includes(q);
        return matchesPhone || matchesName;
      }
      return true;
    });
  }, [processedInvites, trackingFilter, searchQuery]);

  return {
    invitePhone,
    setInvitePhone,
    nameNote,
    setNameNote,
    validity,
    setValidity,
    isGenerating,
    inviteError,
    generatedInvite,
    hasCopiedMain,
    trackingFilter,
    setTrackingFilter,
    searchQuery,
    setSearchQuery,
    copiedRowId,
    selectedInviteModal,
    setSelectedInviteModal,
    activeMenuId,
    setActiveMenuId,
    menuRef,
    processedInvites,
    filteredInvites,
    handleGenerateInvite,
    handleCopyMainLink,
    handleDispatchMainWhatsApp,
    handleCopyRowLink,
    handleDispatchRowWhatsApp,
    handleRevokeInvite,
    handleDeleteInvite,
  };
}
