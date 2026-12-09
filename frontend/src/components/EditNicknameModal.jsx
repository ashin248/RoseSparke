
import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Sparkles,
  User,
  Check,
  RefreshCw,
  AlertCircle,
} from "lucide-react";

import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import {
  sanitizeNicknameInput,
  validateNicknameClient,
} from "../utils/nicknameValidation";

export default function EditNicknameModal({ onClose, onSuccess }) {
  const {
    authUser,
    updateUserNickname,
    checkNicknameAvailability,
  } = useRoseSparkeStore();

  const [nickname, setNickname] = useState(authUser?.nickname || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);

  const debounceRef = useRef(null);
  const requestIdRef = useRef(0);

  const currentNickname = authUser?.nickname || "";
  const isUnchanged =
    nickname.trim().toLowerCase() === currentNickname.trim().toLowerCase();

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }

      requestIdRef.current += 1;
    };
  }, [isSubmitting, onClose]);

  const handleNicknameChange = (value) => {
    const cleanNickname = sanitizeNicknameInput(value);

    setNickname(cleanNickname);
    setError("");
    setStatus(null);

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;

    const currentNickname = authUser?.nickname || "";

    if (cleanNickname.toLowerCase() === currentNickname.toLowerCase()) {
      setIsChecking(false);
      setStatus({
        available: true,
        message: "Your current nickname",
      });
      return;
    }

    const localCheck = validateNicknameClient(cleanNickname);
    if (!localCheck.valid) {
      setIsChecking(false);
      if (cleanNickname.length > 0) {
        setStatus({
          available: false,
          message: localCheck.message,
        });
      }
      return;
    }

    setIsChecking(true);

    debounceRef.current = setTimeout(async () => {
      try {
        const result = await checkNicknameAvailability(cleanNickname);

        if (requestIdRef.current !== currentRequestId) return;

        setStatus(result);
      } catch {
        if (requestIdRef.current !== currentRequestId) return;

        setStatus({
          available: false,
          message: "Unable to check nickname availability.",
        });
      } finally {
        if (requestIdRef.current === currentRequestId) {
          setIsChecking(false);
        }
      }
    }, 350);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    const localCheck = validateNicknameClient(nickname);
    if (!localCheck.valid) {
      setError(localCheck.message);
      return;
    }

    if (isChecking) {
      setError("Please wait while we check nickname availability.");
      return;
    }

    if (isUnchanged) {
      onClose?.();
      return;
    }

    if (status && !status.available && !status.error) {
      setError("Please pick an available nickname.");
      return;
    }

    setIsSubmitting(true);
    triggerHaptic(10);

    try {
      const result = await updateUserNickname(nickname);

      if (result?.success) {
        triggerHaptic([15, 30]);

        onSuccess?.(result.user?.nickname || nickname);
        onClose?.();
      } else {
        triggerHaptic([25, 40]);
        setError(result?.message || "Failed to update nickname.");
      }
    } catch {
      triggerHaptic([25, 40]);
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit Your Nickname"
        className="relative flex w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0F0F22] p-6 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-20 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-black/60 text-white/80 transition-colors hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-pink-500/30 bg-pink-500/10 text-pink-400">
            <Sparkles className="h-5 w-5" />
          </div>

          <div>
            <h3 className="text-base font-bold text-white">
              Edit Your Nickname
            </h3>
            <p className="text-xs text-gray-400">
              Choose your public display name
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-gray-300">
                Nickname
              </label>

              {nickname && (
                <span className="text-[10px]">
                  {isChecking ? (
                    <span className="flex items-center gap-1 text-gray-400">
                      <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                      Checking...
                    </span>
                  ) : status?.available ? (
                    <span className="flex items-center gap-1 font-semibold text-emerald-400">
                      <Check className="h-2.5 w-2.5" />
                      {status.message || "Available"}
                    </span>
                  ) : status?.error ? (
                    <span className="font-semibold text-amber-400">
                      Check unavailable
                    </span>
                  ) : status ? (
                    <span className="font-semibold text-rose-400">
                      {status.message}
                    </span>
                  ) : null}
                </span>
              )}
            </div>

            <div className="relative">
              <User className="absolute left-3.5 top-3 h-4 w-4 text-gray-400" />

              <input
                type="text"
                required
                value={nickname}
                onChange={(event) =>
                  handleNicknameChange(event.target.value)
                }
                placeholder="e.g. Alex_123"
                maxLength={20}
                autoComplete="off"
                className="w-full rounded-2xl border border-white/10 bg-[#121226] py-2.5 pl-10 pr-4 text-xs text-white placeholder-gray-500 transition-all focus:border-pink-400 focus:outline-none focus:ring-1 focus:ring-pink-400/50"
              />
            </div>

            <p className="mt-1 text-[10px] text-gray-500">
              3-20 characters: alphanumeric and underscores only.
            </p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 cursor-pointer rounded-2xl bg-white/5 py-2.5 text-xs font-semibold text-gray-300 transition-all hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={
                isSubmitting ||
                isChecking ||
                isUnchanged ||
                nickname.length < 3 ||
                (status !== null && !status.available && !status.error)
              }
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-pink-500 to-purple-600 py-2.5 text-xs font-bold text-white shadow-lg shadow-pink-500/25 transition-all hover:from-pink-400 hover:to-purple-500 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span>Save Changes</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
