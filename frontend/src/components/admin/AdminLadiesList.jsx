
import React, { useState, useMemo, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Users,
  Search,
  UserPlus,
  Edit3,
  Trash2,
  Power,
  CheckCircle2,
  X,
  Clock,
  PhoneCall,
  Calendar,
  Video,
  Lock,
  Eye,
  EyeOff,
  Upload,
  RotateCcw,
  AlertCircle,
  Ban,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";
import {
  IFSC_REGEX,
  BANK_ACCOUNT_REGEX,
  UPI_VPA_REGEX,
} from "../../utils/payoutValidation";
import {
  playAdminSuccessSound,
  playAdminStepSound,
  playAdminErrorSound,
  triggerAdminHaptic,
} from "../../utils/adminAuth";
import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
  compressImageFileToDataUrl,
} from "../../utils/imageUpload";

const EMPTY_ARRAY = [];

const LANGUAGES = [
  "Malayalam",
  "English",
  "Hindi",
  "Tamil",
  "Kannada",
  "Marathi",
  "Telugu",
  "Bengali",
  "Gujarati",
  "Punjabi",
  "Urdu",
];

const formatIndianPhone = (phone) => {
  const raw = String(phone || "").trim();
  if (!raw) return "No phone";
  if (raw.startsWith("+")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2)}`;
  }
  return `+91 ${raw}`;
};

const generateSecureHostPin = () => {
  if (!globalThis.crypto?.getRandomValues) return null;
  const range = 900000;
  const maxUnbiased = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);
  let value;
  do {
    globalThis.crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= maxUnbiased);
  return String(100000 + (value % range));
};

const formatServiceType = (serviceType) => {
  const normalized = String(serviceType || "both").trim().toLowerCase();
  if (normalized === "video") return "Video";
  if (normalized === "audio") return "Audio";
  return "Audio & Video";
};

const formatCurrency = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getAvatarFallback = (event) => {
  const image = event.currentTarget;

  if (image.dataset.fallbackApplied === "true") return;

  image.dataset.fallbackApplied = "true";
  image.src = DEFAULT_APP_AVATAR;
};

const isHostOnline = (host) => Boolean(host?.isOnline ?? host?.online);

const getHostStatus = (host) => {
  if (String(host?.status || "").toLowerCase() === "suspended") return "suspended";
  if (!isHostOnline(host)) return "offline";
  return host.isBusy ? "busy" : "available";
};

const getHostTotalEarned = (host) => {
  if (!host) return 0;

  const rawTotal = host.earningsTotal ?? host.totalEarned;
  const storedTotal = Number(rawTotal);
  const validStoredTotal =
    Number.isFinite(storedTotal) && storedTotal >= 0 ? storedTotal : 0;
  const walletBalance = Number(host.walletBalance) || 0;

  return Math.max(validStoredTotal, walletBalance, 0);
};

const getShiftDurationMinutes = (duration) => {
  if (typeof duration !== "string") return 0;

  const hours = duration.match(/(\d+)\s*hr/i);
  const minutes = duration.match(/(\d+)\s*min/i);

  return (
    (hours ? Number(hours[1]) * 60 : 0) +
    (minutes ? Number(minutes[1]) : 0)
  );
};

export default function AdminLadiesList() {
  const {
    hosts = EMPTY_ARRAY,
    toggleHostOnline,
    updateHostProfile,
    removeHost,
    syncAdminData,
  } = useRoseSparkeStore();

  const safeHosts = Array.isArray(hosts) ? hosts : EMPTY_ARRAY;

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [notice, setNotice] = useState(null);
  const [isLoadingHosts, setIsLoadingHosts] = useState(true);
  const [isRefreshingHosts, setIsRefreshingHosts] = useState(false);

  const searchInputRef = useRef(null);
  const noticeTimerRef = useRef(null);

  const [selectedHistoryHostId, setSelectedHistoryHostId] = useState(null);
  const [confirmOfflineHost, setConfirmOfflineHost] = useState(null);
  const [togglingOnlineId, setTogglingOnlineId] = useState(null);

  const [editingHost, setEditingHost] = useState(null);
  const [editName, setEditName] = useState("");
  const [editAge, setEditAge] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editRatePerMinute, setEditRatePerMinute] = useState("");
  const [editUpiId, setEditUpiId] = useState("");
  const [editBankAccountName, setEditBankAccountName] = useState("");
  const [editBankAccount, setEditBankAccount] = useState("");
  const [editIfsc, setEditIfsc] = useState("");
  const [editPin, setEditPin] = useState("");
  const [showEditPin, setShowEditPin] = useState(false);
  const [editServiceType, setEditServiceType] = useState("both");
  const [editLanguages, setEditLanguages] = useState([]);
  const [editImage, setEditImage] = useState(DEFAULT_APP_AVATAR);
  const [isEditUploading, setIsEditUploading] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [suspendingHost, setSuspendingHost] = useState(null);
  const [isUpdatingSuspend, setIsUpdatingSuspend] = useState(false);

  const [deletingHost, setDeletingHost] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (typeof syncAdminData !== "function") {
        if (active) setIsLoadingHosts(false);
        return;
      }
      setIsLoadingHosts(true);
      try {
        await syncAdminData();
      } finally {
        if (active) setIsLoadingHosts(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [syncAdminData]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(
    () => () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    },
    []
  );

  const showNotice = (message, type = "success") => {
    setNotice({ message, type });

    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }

    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  };

  const selectedHistoryHost = useMemo(
    () =>
      safeHosts.find((h) => String(h?.id) === String(selectedHistoryHostId)) ||
      null,
    [safeHosts, selectedHistoryHostId]
  );

  const getTotalEarned = (host) => getHostTotalEarned(host);

  const handleOpenEdit = (host) => {
    if (!host) return;

    triggerHaptic(10);
    playAdminStepSound();

    setEditingHost(host);
    setEditName(host.name || "");
    setEditAge(
      host.age === null || host.age === undefined
        ? ""
        : String(host.age)
    );
    setEditPhone(host.phone || "");
    setEditBio(host.bio || "");
    setEditRatePerMinute(
      host.ratePerMinute !== undefined && host.ratePerMinute !== null
        ? String(host.ratePerMinute)
        : ""
    );
    setEditUpiId(host.upiId || host.gpayNumber || "");
    setEditBankAccountName(
      host.bankDetails?.accountName || host.bankAccountName || ""
    );
    setEditBankAccount("");
    setEditIfsc(host.bankDetails?.ifsc || host.ifsc || "");

    // Never read or display an existing stored PIN in the admin UI.
    // An empty value means "leave the current PIN unchanged".
    setEditPin("");
    setShowEditPin(false);

    setEditServiceType(host.serviceType || "both");
    setEditLanguages(
      Array.isArray(host.languages) ? [...host.languages] : []
    );
    setEditImage(resolveAvatarSrc(host.image || host.avatar));
  };

  const closeEditModal = () => {
    if (isSavingEdit || isEditUploading) return;

    setEditingHost(null);
    setEditPin("");
    setShowEditPin(false);
  };

  const handleSaveEdit = async (event) => {
    event.preventDefault();

    if (!editingHost || isSavingEdit || isEditUploading) return;

    const cleanName = editName.trim();
    const cleanPhone = editPhone.trim();
    const parsedAge = Number(editAge);
    const cleanPin = editPin.trim();

    if (!cleanName) {
      showNotice("Please enter a name.", "error");
      return;
    }

    if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 99) {
      showNotice("Age must be a whole number between 18 and 99.", "error");
      return;
    }

    const phoneDigits = cleanPhone.replace(/\D/g, "");
    const normalizedCore =
      phoneDigits.length === 12 && phoneDigits.startsWith("91")
        ? phoneDigits.slice(2)
        : phoneDigits;
    if (!/^[6-9]\d{9}$/.test(normalizedCore)) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice("Please enter a valid 10-digit Indian mobile number.", "error");
      return;
    }

    if (!Array.isArray(editLanguages) || editLanguages.length === 0) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice("Please select at least one spoken language.", "error");
      return;
    }

    if (editPin.length > 0 && (!cleanPin || cleanPin.length < 4 || cleanPin.length > 12)) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice("New PIN must be 4–12 non-empty characters.", "error");
      return;
    }

    const cleanUpi = editUpiId.trim();
    const cleanBankAcc = editBankAccount.trim();
    const cleanIfsc = editIfsc.trim().toUpperCase();
    const cleanBankHolder = editBankAccountName.trim();
    const cleanBio = editBio.trim();
    const rawRate = editRatePerMinute.trim();

    if (rawRate !== "") {
      const parsedRate = Number(rawRate);
      if (!Number.isFinite(parsedRate) || parsedRate < 1 || parsedRate > 1000) {
        showNotice("Custom rate must be between 1 and 1000 coins/min.", "error");
        return;
      }
    }
    if (cleanUpi && !UPI_VPA_REGEX.test(cleanUpi)) {
      showNotice("Please enter a valid UPI ID (e.g., name@okaxis) or leave it blank.", "error");
      return;
    }
    if (cleanBankAcc && !BANK_ACCOUNT_REGEX.test(cleanBankAcc)) {
      showNotice("Bank account number must be 9 to 18 digits.", "error");
      return;
    }
    if (cleanIfsc && !IFSC_REGEX.test(cleanIfsc)) {
      showNotice("Invalid bank IFSC code (e.g., SBIN0001234).", "error");
      return;
    }
    if (cleanBankAcc && !cleanIfsc) {
      showNotice("Please provide the 11-character IFSC code alongside the Bank Account Number.", "error");
      return;
    }

    const resolvedPhoto = resolveAvatarSrc(editImage);

    const updatedProfile = {
      name: cleanName,
      age: parsedAge,
      phone: cleanPhone,
      bio: cleanBio,
      image: resolvedPhoto,
      avatar: resolvedPhoto,
      serviceType: editServiceType,
      languages: editLanguages,
      upiId: cleanUpi,
      ...(rawRate !== "" ? { ratePerMinute: Number(rawRate) } : {}),
      ...(cleanBankAcc ? { bankAccount: cleanBankAcc } : {}),
      ...(cleanIfsc ? { ifsc: cleanIfsc } : {}),
      ...(cleanBankHolder !== "" ? { bankAccountName: cleanBankHolder } : {}),
      ...(cleanPin ? { pin: cleanPin } : {}),
    };

    setIsSavingEdit(true);

    try {
      if (typeof updateHostProfile !== "function") {
        throw new Error("Profile update is currently unavailable.");
      }

      const res = await updateHostProfile(editingHost.id, updatedProfile);
      if (res?.success === false) {
        throw new Error(
          res?.message || res?.error || "Unable to update host profile."
        );
      }

      playAdminSuccessSound();
      triggerAdminHaptic("success");
      showNotice(`Updated profile for ${cleanName}`, "success");

      setEditingHost(null);
      setEditPin("");
      setShowEditPin(false);
    } catch (error) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice(error?.message || "Unable to update host profile.", "error");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingHost || isDeleting || typeof removeHost !== "function") return;

    const hostToRemove = deletingHost;
    setIsDeleting(true);

    try {
      const res = await removeHost(hostToRemove.id);
      if (res?.success === false) {
        throw new Error(
          res?.message || res?.error || "Unable to remove this host."
        );
      }

      playAdminSuccessSound();
      triggerAdminHaptic("success");
      showNotice(`Removed host ${hostToRemove.name} from directory.`, "success");
      setDeletingHost(null);
    } catch (error) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice(error?.message || "Unable to remove this host.", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmSuspendToggle = async () => {
    if (!suspendingHost || isUpdatingSuspend || typeof updateHostProfile !== "function") return;

    const target = suspendingHost;
    const isCurrentlySuspended = getHostStatus(target) === "suspended";
    const nextStatus = isCurrentlySuspended ? "active" : "suspended";
    setIsUpdatingSuspend(true);

    try {
      const res = await updateHostProfile(target.id, { status: nextStatus });
      if (res?.success === false) {
        throw new Error(
          res?.message || res?.error || "Unable to update host suspension status."
        );
      }

      playAdminSuccessSound();
      triggerAdminHaptic("success");
      showNotice(
        isCurrentlySuspended
          ? `Unsuspended ${target.name}. Host account is now active.`
          : `Suspended ${target.name}. Host forced offline and sessions revoked.`,
        "success"
      );
      setSuspendingHost(null);
    } catch (error) {
      playAdminErrorSound();
      triggerAdminHaptic("error");
      showNotice(error?.message || "Unable to update host suspension status.", "error");
    } finally {
      setIsUpdatingSuspend(false);
    }
  };

  const executeToggleOnline = async (host) => {
    if (!host || togglingOnlineId === host.id || typeof toggleHostOnline !== "function") return;

    const nextStatus = !isHostOnline(host);
    setTogglingOnlineId(host.id);

    triggerHaptic(12);
    playAdminStepSound();

    try {
      const res = await toggleHostOnline(host.id);
      if (res?.success === false) {
        throw new Error(
          res?.message || res?.error || "Unable to change host availability."
        );
      }

      showNotice(
        `${host.name || "Host"} is now ${
          nextStatus ? "Available Online" : "Offline"
        }`,
        "success"
      );
    } catch (error) {
      playAdminErrorSound();
      showNotice(error?.message || "Unable to change host availability.", "error");
    } finally {
      setTogglingOnlineId(null);
    }
  };

  const handleToggleOnline = (host) => {
    if (!host || togglingOnlineId === host.id) return;

    if (getHostStatus(host) === "suspended") {
      showNotice("Suspended hosts cannot be set online.", "error");
      return;
    }

    if (getHostStatus(host) === "busy") {
      triggerHaptic(15);
      setConfirmOfflineHost(host);
      return;
    }

    executeToggleOnline(host);
  };

  const filteredHosts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return safeHosts.filter((host) => {
      if (!host) return false;

      const name = String(host.name || "").toLowerCase();
      const phone = String(host.phone || "").toLowerCase();
      const languages = Array.isArray(host.languages)
        ? host.languages
        : [];

      const matchesSearch =
        !query ||
        name.includes(query) ||
        phone.includes(query) ||
        languages.some((language) =>
          String(language).toLowerCase().includes(query)
        );

      if (!matchesSearch) return false;

      const status = getHostStatus(host);

      return statusFilter === "all" || status === statusFilter;
    });
  }, [safeHosts, searchTerm, statusFilter]);

  const availableCount = safeHosts.filter(
    (host) => getHostStatus(host) === "available"
  ).length;

  const busyCount = safeHosts.filter(
    (host) => getHostStatus(host) === "busy"
  ).length;

  const offlineCount = safeHosts.filter(
    (host) => getHostStatus(host) === "offline"
  ).length;

  const suspendedCount = safeHosts.filter(
    (host) => getHostStatus(host) === "suspended"
  ).length;

  const filteredWalletTotal = useMemo(
    () =>
      filteredHosts.reduce(
        (sum, host) => sum + (Number(host?.walletBalance) || 0),
        0
      ),
    [filteredHosts]
  );

  const filteredEarnedTotal = useMemo(
    () =>
      filteredHosts.reduce(
        (sum, host) => sum + getHostTotalEarned(host),
        0
      ),
    [filteredHosts]
  );

  const handleRefreshHosts = async () => {
    if (isRefreshingHosts || typeof syncAdminData !== "function") return;
    triggerHaptic(10);
    setIsRefreshingHosts(true);
    try {
      await syncAdminData();
    } finally {
      setIsRefreshingHosts(false);
    }
  };

  const dateWiseShifts = useMemo(() => {
    if (!selectedHistoryHost) return [];

    const shifts = Array.isArray(selectedHistoryHost.shifts)
      ? selectedHistoryHost.shifts
      : [];

    const groups = {};

    shifts.forEach((shift) => {
      const date = shift?.date || "Date not recorded";

      if (!groups[date]) groups[date] = [];
      groups[date].push(shift);
    });

    return Object.entries(groups).map(([date, shiftList]) => ({
      date,
      shifts: shiftList,
    }));
  }, [selectedHistoryHost]);

  const historyModalMetrics = useMemo(() => {
    if (!selectedHistoryHost) {
      return {
        totalEarned: 0,
        walletBalance: 0,
        totalCallsAttended: 0,
        totalOnlineHoursStr: "0 mins",
      };
    }

    const host = selectedHistoryHost;
    const shifts = Array.isArray(host.shifts) ? host.shifts : [];

    let totalCalls = 0;
    let totalMinutes = 0;

    shifts.forEach((shift) => {
      totalMinutes += getShiftDurationMinutes(shift?.duration);

      if (Array.isArray(shift?.calls)) {
        totalCalls += shift.calls.filter(
          (call) => call?.status === "completed" || !call?.status
        ).length;
      }
    });

    const aggregatedTalkMinutes =
      Number(host.totalTalkSeconds) > 0
        ? Math.round(Number(host.totalTalkSeconds) / 60)
        : 0;
    const effectiveTotalMinutes = Math.max(totalMinutes, aggregatedTalkMinutes);
    const totalHours = Math.floor(effectiveTotalMinutes / 60);
    const remainingMinutes = effectiveTotalMinutes % 60;
    const minUnit = remainingMinutes === 1 ? "min" : "mins";

    const totalOnlineHoursStr =
      totalHours > 0
        ? `${totalHours} hr${totalHours > 1 ? "s" : ""}${
            remainingMinutes ? ` ${remainingMinutes} ${minUnit}` : ""
          }`
        : `${remainingMinutes} ${minUnit}`;

    const reportedTotalCalls = Number(host.totalCalls) || 0;

    return {
      totalEarned: getTotalEarned(host),
      walletBalance: Number(host.walletBalance) || 0,
      totalCallsAttended: Math.max(totalCalls, reportedTotalCalls),
      totalOnlineHoursStr,
    };
  }, [selectedHistoryHost]);

  const toggleLanguage = (language) => {
    setEditLanguages((current) =>
      current.includes(language)
        ? current.filter((item) => item !== language)
        : [...current, language]
    );
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    setIsEditUploading(true);

    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setEditImage(dataUrl);
    } catch (error) {
      showNotice(error?.message || "Failed to load image.", "error");
    } finally {
      setIsEditUploading(false);
    }
  };

  const renderStatus = (host) => {
    const status = getHostStatus(host);

    const statusStyles = {
      available:
        "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
      busy: "bg-amber-500/10 text-amber-300 border-amber-500/25",
      suspended: "bg-rose-500/10 text-rose-300 border-rose-500/30",
      offline: "bg-white/[0.04] text-gray-400 border-white/10",
    };

    const statusLabels = {
      available: "Available",
      busy: "Line Busy",
      suspended: "Suspended",
      offline: "Offline",
    };

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap ${statusStyles[status]}`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            status === "available"
              ? "bg-emerald-400"
              : status === "busy"
              ? "bg-amber-400"
              : status === "suspended"
              ? "bg-rose-400"
              : "bg-gray-500"
          }`}
        />
        {statusLabels[status]}
      </span>
    );
  };

  const hasActiveFilter = Boolean(searchTerm.trim() || statusFilter !== "all");

  return (
    <div className="min-h-screen w-full bg-[#05060d] text-white flex flex-col justify-start selection:bg-purple-500 selection:text-white relative overflow-x-hidden font-sans px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-7xl w-full mx-auto relative z-10 space-y-5">
        {/* Clean Page Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/admin/dashboard"
              aria-label="Back to Dashboard"
              title="Back to Dashboard"
              className="w-9 h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] flex items-center justify-center text-gray-300 hover:text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">
                  Hosts Directory
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.08] text-[11px] font-mono text-gray-300">
                  {safeHosts.length}
                </span>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                {availableCount + busyCount} online now · {availableCount} available · {suspendedCount} suspended
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={handleRefreshHosts}
              disabled={isRefreshingHosts || isLoadingHosts}
              className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-gray-300 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh host directory"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingHosts ? "animate-spin text-purple-300" : ""}`}
              />
              <span>Refresh</span>
            </button>

            <Link
              to="/admin/register-lady"
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors shadow-sm shadow-purple-950/50 active:scale-[0.98]"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Register Host</span>
            </Link>
          </div>
        </header>

        {/* Feedback Notice */}
        {notice?.message && (
          <div
            role={notice.type === "error" ? "alert" : "status"}
            aria-live={notice.type === "error" ? "assertive" : "polite"}
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3 border ${
              notice.type === "error"
                ? "bg-rose-950/70 border-rose-500/35 text-rose-200"
                : "bg-emerald-950/60 border-emerald-500/35 text-emerald-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === "error" ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                if (noticeTimerRef.current) {
                  clearTimeout(noticeTimerRef.current);
                  noticeTimerRef.current = null;
                }
              }}
              aria-label="Dismiss notification"
              className="text-white/70 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Unified Table Directory Card */}
        <section className="rounded-2xl bg-[#0a0b16] border border-white/[0.08] overflow-hidden shadow-2xl shadow-black/40">
          {/* Toolbar: Search + Status Filter Tabs */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] bg-white/[0.015] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search by name, phone, or language..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                aria-label="Search hosts"
                className="w-full bg-[#060710] border border-white/[0.09] focus:border-purple-500/70 rounded-xl pl-9 pr-14 py-2 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none transition-colors"
              />
              {searchTerm ? (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono text-gray-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                  Ctrl K
                </kbd>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
              {[
                {
                  value: "all",
                  label: "All",
                  count: safeHosts.length,
                  active: "bg-white/10 border-white/20 text-white",
                  dot: "bg-purple-400",
                },
                {
                  value: "available",
                  label: "Available",
                  count: availableCount,
                  active: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
                  dot: "bg-emerald-400",
                },
                {
                  value: "busy",
                  label: "Busy",
                  count: busyCount,
                  active: "bg-amber-500/15 border-amber-500/35 text-amber-300",
                  dot: "bg-amber-400",
                },
                {
                  value: "offline",
                  label: "Offline",
                  count: offlineCount,
                  active: "bg-white/10 border-white/20 text-gray-200",
                  dot: "bg-gray-500",
                },
                {
                  value: "suspended",
                  label: "Suspended",
                  count: suspendedCount,
                  active: "bg-rose-500/15 border-rose-500/35 text-rose-300",
                  dot: "bg-rose-400",
                },
              ].map((filter) => {
                const isActive = statusFilter === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setStatusFilter(filter.value);
                    }}
                    aria-pressed={isActive}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors shrink-0 cursor-pointer ${
                      isActive
                        ? filter.active
                        : "bg-transparent border-transparent text-gray-400 hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${filter.dot}`} />
                    <span>{filter.label}</span>
                    <span className="text-[11px] font-mono opacity-75">
                      {filter.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Table Content / Loading / Empty State */}
          {isLoadingHosts && safeHosts.length === 0 ? (
            <div className="py-16 px-6 text-center text-gray-400 space-y-3">
              <div className="w-7 h-7 mx-auto border-2 border-purple-500/25 border-t-purple-400 rounded-full animate-spin" />
              <div className="text-xs sm:text-sm font-medium text-gray-300">
                Loading host directory...
              </div>
            </div>
          ) : filteredHosts.length === 0 ? (
            <div className="py-16 px-6 text-center text-gray-400 space-y-3">
              <div className="w-11 h-11 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-gray-500">
                <Users className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-white">
                  No hosts found
                </div>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  {searchTerm.trim()
                    ? `No hosts matched "${searchTerm.trim()}" with the current filter.`
                    : statusFilter !== "all"
                    ? "No hosts are currently in this status."
                    : "No hosts have been registered yet."}
                </p>
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setStatusFilter("all");
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-purple-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-[#0d0e1c] border-b border-white/[0.07] text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    <th className="py-3 px-4 sm:px-5">Host</th>
                    <th className="py-3 px-4">Languages</th>
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Wallet</th>
                    <th className="py-3 px-4 text-right">Total Earned</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filteredHosts.map((host) => {
                    const status = getHostStatus(host);
                    const isSuspended = status === "suspended";
                    const languages = Array.isArray(host.languages)
                      ? host.languages
                      : [];
                    const visibleLanguages = languages.slice(0, 3);
                    const extraLanguageCount = Math.max(0, languages.length - 3);

                    return (
                      <tr
                        key={host.id}
                        className={`transition-colors hover:bg-white/[0.025] ${
                          isSuspended ? "bg-rose-950/[0.08]" : ""
                        }`}
                      >
                        {/* Host Identity */}
                        <td className="py-3.5 px-4 sm:px-5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              <img
                                src={resolveAvatarSrc(host.image || host.avatar)}
                                onError={getAvatarFallback}
                                alt={host.name || "Host"}
                                className={`w-9 h-9 rounded-full object-cover border border-white/10 ${
                                  isSuspended ? "opacity-60 grayscale-[35%]" : ""
                                }`}
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#0a0b16] ${
                                  status === "available"
                                    ? "bg-emerald-400"
                                    : status === "busy"
                                    ? "bg-amber-400"
                                    : status === "suspended"
                                    ? "bg-rose-500"
                                    : "bg-gray-500"
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`font-semibold text-sm truncate ${
                                    isSuspended ? "text-gray-300" : "text-white"
                                  }`}
                                >
                                  {host.name || "Unnamed Host"}
                                </span>
                                {host.age != null && (
                                  <span className="text-[11px] text-gray-500 font-medium shrink-0">
                                    · {host.age}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-400 font-mono mt-0.5">
                                {formatIndianPhone(host.phone)}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Languages */}
                        <td className="py-3.5 px-4">
                          <div
                            className="flex flex-wrap items-center gap-1 max-w-[200px]"
                            title={languages.length ? languages.join(", ") : undefined}
                          >
                            {visibleLanguages.length > 0 ? (
                              <>
                                {visibleLanguages.map((language, index) => (
                                  <span
                                    key={`${language}-${index}`}
                                    className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] text-[11px] text-gray-300"
                                  >
                                    {language}
                                  </span>
                                ))}
                                {extraLanguageCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-white/[0.06] text-[10px] font-mono text-gray-400">
                                    +{extraLanguageCount}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-gray-500">—</span>
                            )}
                          </div>
                        </td>

                        {/* Service Type */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-purple-500/10 border border-purple-500/20 text-[11px] font-medium text-purple-200">
                            {formatServiceType(host.serviceType)}
                          </span>
                        </td>

                        {/* Live Status */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {renderStatus(host)}
                        </td>

                        {/* Wallet Balance */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums font-semibold text-[13px] text-emerald-400">
                          {formatCurrency(host.walletBalance)}
                        </td>

                        {/* Total Earned */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums font-medium text-[13px] text-gray-200">
                          {formatCurrency(getTotalEarned(host))}
                        </td>

                        {/* Quick Actions */}
                        <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={togglingOnlineId === host.id || isSuspended}
                              onClick={() => handleToggleOnline(host)}
                              className={`p-1.5 rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                                isHostOnline(host)
                                  ? "bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/25"
                                  : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/25"
                              }`}
                              title={isHostOnline(host) ? "Set Offline" : "Set Online"}
                              aria-label={`Set ${host.name || "host"} ${
                                isHostOnline(host) ? "offline" : "online"
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(10);
                                playAdminStepSound();
                                setSelectedHistoryHostId(host.id);
                              }}
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-gray-300 hover:text-white border border-white/[0.08] transition-colors cursor-pointer"
                              title="Shift & Call History"
                              aria-label={`View ${host.name || "host"} history`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenEdit(host)}
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-gray-300 hover:text-white border border-white/[0.08] transition-colors cursor-pointer"
                              title="Edit Host"
                              aria-label={`Edit ${host.name || "host"}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <span
                              className="w-px h-4 bg-white/10 mx-1"
                              aria-hidden="true"
                            />

                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(12);
                                setSuspendingHost(host);
                              }}
                              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                isSuspended
                                  ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                  : "bg-orange-500/10 hover:bg-orange-500/20 text-orange-300 border-orange-500/25"
                              }`}
                              title={
                                isSuspended ? "Unsuspend Host" : "Suspend Host"
                              }
                              aria-label={`${
                                isSuspended ? "Unsuspend" : "Suspend"
                              } ${host.name || "host"}`}
                            >
                              {isSuspended ? (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Ban className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(15);
                                setDeletingHost(host);
                              }}
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 hover:border-rose-500/30 text-gray-400 hover:text-rose-300 border border-white/[0.08] transition-colors cursor-pointer"
                              title="Delete Host"
                              aria-label={`Delete ${host.name || "host"}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Clean Footer Summary Bar */}
          {!isLoadingHosts && filteredHosts.length > 0 && (
            <div className="px-4 sm:px-5 py-3 border-t border-white/[0.07] bg-white/[0.015] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-gray-400">
              <div className="flex items-center gap-3">
                <span>
                  Showing{" "}
                  <span className="font-mono font-semibold text-white">
                    {filteredHosts.length}
                  </span>{" "}
                  of{" "}
                  <span className="font-mono font-semibold text-gray-200">
                    {safeHosts.length}
                  </span>{" "}
                  hosts
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm("");
                      setStatusFilter("all");
                    }}
                    className="text-purple-300 hover:text-purple-200 font-medium underline underline-offset-2 cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                <span>
                  Wallet:{" "}
                  <span className="text-emerald-400 font-semibold">
                    {formatCurrency(filteredWalletTotal)}
                  </span>
                </span>
                <span>
                  Earned:{" "}
                  <span className="text-gray-200 font-semibold">
                    {formatCurrency(filteredEarnedTotal)}
                  </span>
                </span>
              </div>
            </div>
          )}
        </section>
      </div>

      {selectedHistoryHost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedHistoryHostId(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="host-history-title"
            className="w-full max-w-4xl max-h-[90vh] bg-[#0c0c1e] border border-purple-500/30 rounded-3xl p-6 sm:p-8 flex flex-col justify-between overflow-hidden shadow-2xl relative"
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/10 gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={resolveAvatarSrc(
                    selectedHistoryHost.image || selectedHistoryHost.avatar
                  )}
                  onError={getAvatarFallback}
                  alt={selectedHistoryHost.name || "Host"}
                  className="w-12 h-12 rounded-full object-cover border-2 border-purple-500/40"
                />
                <div className="min-w-0">
                  <h2
                    id="host-history-title"
                    className="text-lg font-bold text-white flex items-center gap-2 flex-wrap"
                  >
                    <span>
                      {selectedHistoryHost.name || "Host"}'s Shift & Call
                      History
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                      Host ID #{selectedHistoryHost.id}
                    </span>
                  </h2>
                  <p className="text-xs text-gray-400 mt-0.5 font-mono">
                    {formatIndianPhone(selectedHistoryHost.phone)} •{" "}
                    {Array.isArray(selectedHistoryHost.languages) && selectedHistoryHost.languages.length > 0
                      ? selectedHistoryHost.languages.join(", ")
                      : "Languages not specified"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedHistoryHostId(null)}
                aria-label="Close history"
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Wallet Balance
                </span>
                <span className="text-base font-bold font-mono text-emerald-400 mt-0.5 block">
                  {formatCurrency(historyModalMetrics.walletBalance)}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Lifetime Earned
                </span>
                <span className="text-base font-bold font-mono text-purple-400 mt-0.5 block">
                  {formatCurrency(historyModalMetrics.totalEarned)}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Calls Attended
                </span>
                <span className="text-base font-bold font-mono text-white mt-0.5 block">
                  {historyModalMetrics.totalCallsAttended}{" "}
                  {historyModalMetrics.totalCallsAttended === 1 ? "Call" : "Calls"}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[#121228] border border-white/5">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider block">
                  Total Talk Time
                </span>
                <span className="text-base font-bold font-mono text-cyan-300 mt-0.5 block">
                  {historyModalMetrics.totalOnlineHoursStr}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1 my-2">
              {dateWiseShifts.length === 0 ? (
                <div className="py-12 text-center text-gray-400 text-xs">
                  No shifts recorded yet for this provider.
                </div>
              ) : (
                dateWiseShifts.map(({ date, shifts }) => (
                  <div key={date} className="space-y-3">
                    <div className="text-xs font-bold text-purple-300 uppercase tracking-wider flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-purple-400" />
                      <span>{date}</span>
                    </div>

                    <div className="space-y-2">
                      {shifts.map((shift, shiftIndex) => (
                        <div
                          key={shift.id || `${date}-${shiftIndex}`}
                          className="p-4 rounded-2xl bg-[#090918] border border-white/10 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-3 flex-wrap text-xs">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="w-2 h-2 rounded-full bg-emerald-400" />
                              <span className="font-bold text-white">
                                {shift.startTime || "—"} –{" "}
                                {shift.endTime || "—"}
                              </span>
                              <span className="text-gray-400 font-mono">
                                ({shift.duration || "Duration unavailable"})
                              </span>
                            </div>
                            <span className="font-mono font-bold text-emerald-400">
                              Earned: {formatCurrency(shift.shiftEarnings)}
                            </span>
                          </div>

                          {Array.isArray(shift.calls) &&
                            shift.calls.length > 0 && (
                              <div className="divide-y divide-white/5 border-t border-white/5 pt-2">
                                {shift.calls.map((call, callIndex) => (
                                  <div
                                    key={call.id || `${shiftIndex}-${callIndex}`}
                                    className="py-1.5 flex items-center justify-between gap-3 text-[11px] text-gray-300 flex-wrap"
                                  >
                                    <div className="flex items-center gap-2 flex-wrap">
                                      {call.callType === "video" ? (
                                        <Video className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                                      ) : (
                                        <PhoneCall className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                                      )}
                                      <span className="font-semibold text-white">
                                        {call.clientName || "Unknown client"}
                                      </span>
                                      <span className="text-gray-500">
                                        at {call.time || "—"}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-3 font-mono">
                                      <span className="text-gray-400">
                                        {call.duration || "—"}
                                      </span>
                                      <span className="text-emerald-400 font-bold">
                                        +{formatCurrency(
                                          call.hostEarningsRupees
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-white/10 text-right">
              <button
                type="button"
                onClick={() => setSelectedHistoryHostId(null)}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer"
              >
                Close History
              </button>
            </div>
          </div>
        </div>
      )}

      {editingHost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeEditModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-host-title"
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-[#0c0c1e] border border-purple-500/30 p-6 shadow-2xl relative text-left"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <h3
                id="edit-host-title"
                className="text-base font-bold text-white flex items-center gap-2"
              >
                <Edit3 className="w-4 h-4 text-purple-400" />
                <span>Edit Host Profile ({editingHost.name})</span>
              </h3>
              <button
                type="button"
                onClick={closeEditModal}
                disabled={isSavingEdit || isEditUploading}
                aria-label="Close edit profile"
                className="p-1 rounded-lg text-gray-400 hover:text-white disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="p-3 rounded-2xl bg-[#030308] border border-white/10 flex items-center gap-3">
                <img
                  src={resolveAvatarSrc(editImage)}
                  onError={getAvatarFallback}
                  alt={editName || "Host preview"}
                  className="w-12 h-12 rounded-full object-cover border border-white/15 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    Profile Photo
                  </p>
                  <p className="text-[10px] text-gray-400">
                    Defaults to app icon if none uploaded
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <label
                    className={`px-2.5 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 text-[11px] font-bold flex items-center gap-1 ${
                      isEditUploading
                        ? "opacity-50 pointer-events-none"
                        : "cursor-pointer"
                    }`}
                  >
                    <Upload className="w-3 h-3" />
                    <span>{isEditUploading ? "Uploading..." : "Upload"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={isEditUploading || isSavingEdit}
                      onChange={handleImageUpload}
                    />
                  </label>

                  {editImage !== DEFAULT_APP_AVATAR && (
                    <button
                      type="button"
                      onClick={() => setEditImage(DEFAULT_APP_AVATAR)}
                      disabled={isEditUploading || isSavingEdit}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 disabled:opacity-50"
                      title="Use App Icon"
                      aria-label="Reset profile photo"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-host-name"
                  className="block text-xs font-semibold text-gray-300 mb-1"
                >
                  Nickname
                </label>
                <input
                  id="edit-host-name"
                  type="text"
                  required
                  maxLength={80}
                  value={editName}
                  onChange={(event) => setEditName(event.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#030308] border border-white/10 text-sm text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-host-age"
                    className="block text-xs font-semibold text-gray-300 mb-1"
                  >
                    Age
                  </label>
                  <input
                    id="edit-host-age"
                    type="number"
                    min={18}
                    max={99}
                    step={1}
                    required
                    value={editAge}
                    onChange={(event) => setEditAge(event.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#030308] border border-white/10 text-sm text-white focus:outline-none focus:border-purple-500 font-mono"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-host-service"
                    className="block text-xs font-semibold text-gray-300 mb-1"
                  >
                    Service Type
                  </label>
                  <select
                    id="edit-host-service"
                    value={editServiceType}
                    onChange={(event) =>
                      setEditServiceType(event.target.value)
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#030308] border border-white/10 text-sm text-white focus:outline-none focus:border-purple-500 cursor-pointer"
                  >
                    <option value="both">Both (Audio & Video)</option>
                    <option value="video">Video Only</option>
                    <option value="audio">Audio Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-host-phone"
                  className="block text-xs font-semibold text-gray-300 mb-1"
                >
                  Mobile Number
                </label>
                <input
                  id="edit-host-phone"
                  type="tel"
                  required
                  maxLength={20}
                  value={editPhone}
                  onChange={(event) => setEditPhone(event.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#030308] border border-white/10 text-sm text-white focus:outline-none focus:border-purple-500 font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-host-rate"
                    className="block text-xs font-semibold text-gray-300 mb-1"
                  >
                    Custom Rate (Coins/Min)
                  </label>
                  <input
                    id="edit-host-rate"
                    type="number"
                    min={1}
                    max={1000}
                    placeholder="Default platform rate"
                    value={editRatePerMinute}
                    onChange={(event) => setEditRatePerMinute(event.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#030308] border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-host-upi"
                    className="block text-xs font-semibold text-gray-300 mb-1"
                  >
                    UPI ID (GPay / PhonePe)
                  </label>
                  <input
                    id="edit-host-upi"
                    type="text"
                    placeholder="e.g., host@okaxis"
                    value={editUpiId}
                    onChange={(event) => setEditUpiId(event.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#030308] border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-host-bio"
                  className="block text-xs font-semibold text-gray-300 mb-1"
                >
                  Bio / Tagline
                </label>
                <textarea
                  id="edit-host-bio"
                  rows={2}
                  maxLength={500}
                  placeholder="Short introduction shown to callers"
                  value={editBio}
                  onChange={(event) => setEditBio(event.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#030308] border border-white/10 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 resize-none"
                />
              </div>

              <div className="p-3 rounded-2xl bg-[#060612] border border-white/10 space-y-2.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-purple-300 block">
                  Bank Payout Account (Optional)
                </span>
                <div>
                  <label
                    htmlFor="edit-host-bank-name"
                    className="block text-[11px] font-semibold text-gray-300 mb-1"
                  >
                    Account Holder Legal Name
                  </label>
                  <input
                    id="edit-host-bank-name"
                    type="text"
                    maxLength={120}
                    placeholder="Full name as on bank passbook"
                    value={editBankAccountName}
                    onChange={(event) => setEditBankAccountName(event.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#030308] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="edit-host-bank-acc"
                      className="block text-[11px] font-semibold text-gray-300 mb-1"
                    >
                      Bank Account No.
                    </label>
                    <input
                      id="edit-host-bank-acc"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={
                        editingHost?.bankDetails?.accountNumber
                          ? `Keep (${editingHost.bankDetails.accountNumber})`
                          : "9-18 digit account no."
                      }
                      value={editBankAccount}
                      onChange={(event) => setEditBankAccount(event.target.value.replace(/\D/g, "").slice(0, 18))}
                      className="w-full px-3 py-2 rounded-xl bg-[#030308] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-host-ifsc"
                      className="block text-[11px] font-semibold text-gray-300 mb-1"
                    >
                      IFSC Code
                    </label>
                    <input
                      id="edit-host-ifsc"
                      type="text"
                      maxLength={11}
                      placeholder="SBIN0001234"
                      value={editIfsc}
                      onChange={(event) => setEditIfsc(event.target.value.toUpperCase())}
                      className="w-full px-3 py-2 rounded-xl bg-[#030308] border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 font-mono uppercase"
                    />
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="edit-host-pin"
                    className="block text-xs font-semibold text-gray-300"
                  >
                    Change Security PIN / Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const randomPin = generateSecureHostPin();
                      if (!randomPin) {
                        showNotice("Unable to generate a secure PIN. Please enter one manually.", "error");
                        return;
                      }
                      setEditPin(randomPin);
                      setShowEditPin(true);
                    }}
                    className="text-[10px] text-amber-300 font-bold bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded cursor-pointer"
                  >
                    Generate 6-Digit PIN
                  </button>
                </div>

                <div className="relative flex items-center bg-[#030308] border border-white/10 rounded-xl px-3.5 py-2.5 focus-within:border-amber-400">
                  <Lock className="w-4 h-4 text-gray-400 shrink-0 mr-2" />
                  <input
                    id="edit-host-pin"
                    type={showEditPin ? "text" : "password"}
                    minLength={4}
                    maxLength={12}
                    autoComplete="new-password"
                    placeholder="Leave blank to keep current PIN"
                    value={editPin}
                    onChange={(event) => setEditPin(event.target.value)}
                    className="w-full bg-transparent text-sm text-white focus:outline-none font-mono pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPin((visible) => !visible)}
                    className="text-gray-400 hover:text-white cursor-pointer ml-1"
                    aria-label={
                      showEditPin ? "Hide new PIN" : "Show new PIN"
                    }
                  >
                    {showEditPin ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <p className="text-[10px] text-gray-400 mt-1">
                  Leave blank to keep the existing PIN unchanged. The current
                  PIN is never displayed here.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Languages Spoken
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {LANGUAGES.map((language) => {
                    const isSelected = editLanguages.includes(language);

                    return (
                      <button
                        key={language}
                        type="button"
                        onClick={() => toggleLanguage(language)}
                        aria-pressed={isSelected}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                          isSelected
                            ? "bg-purple-600 text-white"
                            : "bg-white/5 border border-white/10 text-gray-400"
                        }`}
                      >
                        {language}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeEditModal}
                  disabled={isSavingEdit || isEditUploading}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-bold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit || isEditUploading}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold text-xs shadow-lg shadow-purple-950/40 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSavingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {suspendingHost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (!isUpdatingSuspend && event.target === event.currentTarget) {
              setSuspendingHost(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="suspend-host-title"
            className="w-full max-w-sm rounded-3xl bg-[#0c0c1e] border border-orange-500/40 p-6 shadow-2xl text-center space-y-4"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400">
              {getHostStatus(suspendingHost) === "suspended" ? (
                <ShieldCheck className="w-6 h-6 text-emerald-400" />
              ) : (
                <Ban className="w-6 h-6 text-orange-400" />
              )}
            </div>

            <div>
              <h3 id="suspend-host-title" className="text-base font-bold text-white">
                {getHostStatus(suspendingHost) === "suspended"
                  ? "Unsuspend Host?"
                  : "Suspend Host?"}
              </h3>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                {getHostStatus(suspendingHost) === "suspended" ? (
                  <>
                    Reactivate <span className="font-bold text-white">{suspendingHost.name}</span>{" "}
                    so they can log back into the Host Workstation and accept calls?
                  </>
                ) : (
                  <>
                    Suspend <span className="font-bold text-white">{suspendingHost.name}</span>?
                    They will immediately be forced offline, disconnected from active sockets, and blocked from logging in or withdrawing until unsuspended.
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                disabled={isUpdatingSuspend}
                onClick={() => setSuspendingHost(null)}
                className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUpdatingSuspend}
                onClick={handleConfirmSuspendToggle}
                className={`py-2.5 px-4 rounded-xl text-white font-bold text-xs disabled:opacity-50 cursor-pointer ${
                  getHostStatus(suspendingHost) === "suspended"
                    ? "bg-emerald-600 hover:bg-emerald-500"
                    : "bg-orange-600 hover:bg-orange-500"
                }`}
              >
                {isUpdatingSuspend
                  ? "Updating..."
                  : getHostStatus(suspendingHost) === "suspended"
                  ? "Yes, Unsuspend"
                  : "Yes, Suspend"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingHost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (!isDeleting && event.target === event.currentTarget) {
              setDeletingHost(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-host-title"
            aria-describedby="delete-host-description"
            className="w-full max-w-sm rounded-3xl bg-[#0c0c1e] border border-rose-500/30 p-6 shadow-2xl text-center space-y-4"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <Trash2 className="w-6 h-6" />
            </div>

            <div>
              <h3
                id="delete-host-title"
                className="text-base font-bold text-white"
              >
                Remove Host?
              </h3>
              <p
                id="delete-host-description"
                className="text-xs text-gray-400 mt-1"
              >
                Are you sure you want to remove{" "}
                <span className="font-bold text-white">
                  {deletingHost.name}
                </span>{" "}
                from the active host directory?
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  if (!isDeleting) setDeletingHost(null);
                }}
                className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-950/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isDeleting ? "Removing..." : "Yes, Remove"}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmOfflineHost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setConfirmOfflineHost(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="force-offline-title"
            className="w-full max-w-sm rounded-3xl bg-[#0c0c1e] border border-amber-500/40 p-6 shadow-2xl text-center space-y-4"
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <AlertCircle className="w-6 h-6" />
            </div>

            <div>
              <h3 id="force-offline-title" className="text-base font-bold text-white">
                Host Is Currently In a Call
              </h3>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                <span className="font-bold text-white">{confirmOfflineHost.name}</span> is
                currently <span className="text-amber-300 font-semibold">Line Busy</span>.
                Forcing them offline may disrupt active availability state. Continue?
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOfflineHost(null)}
                className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmOfflineHost;
                  setConfirmOfflineHost(null);
                  executeToggleOnline(target);
                }}
                className="py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs cursor-pointer"
              >
                Force Offline
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
