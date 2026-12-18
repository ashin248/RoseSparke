import React, { useEffect, useState } from "react";
import {
  Zap,
  CheckCircle2,
  AlertTriangle,
  X,
  Unlock,
  ShieldCheck,
} from "lucide-react";
import adminApi from "../../services/adminApi";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";

const PRESET_MIN_AMOUNTS = [50, 100, 200, 300, 500, 1000];

export function HostMinPayoutControlCard({
  initialEnabled = false,
  initialAmount = null,
  onSaved = null,
}) {
  const { reloadConfig } = useRoseSparkeStore();

  const [enabled, setEnabled] = useState(Boolean(initialEnabled));
  const [amountInput, setAmountInput] = useState(
    initialAmount && Number(initialAmount) >= 1 ? String(Math.floor(Number(initialAmount))) : "300"
  );
  const [savedState, setSavedState] = useState({
    enabled: Boolean(initialEnabled),
    amount:
      initialEnabled && Number(initialAmount) >= 1 ? Math.floor(Number(initialAmount)) : null,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    const nextEnabled = Boolean(initialEnabled);
    const nextAmt =
      initialAmount !== null &&
      initialAmount !== undefined &&
      Number.isFinite(Number(initialAmount)) &&
      Number(initialAmount) >= 1
        ? Math.floor(Number(initialAmount))
        : null;

    setEnabled(nextEnabled);
    if (nextAmt !== null) {
      setAmountInput(String(nextAmt));
    }
    setSavedState({
      enabled: nextEnabled,
      amount: nextEnabled ? nextAmt : null,
    });
  }, [initialEnabled, initialAmount]);

  const parsedAmount = Math.floor(Number(String(amountInput || "").trim()));
  const isAmountValid =
    Number.isFinite(parsedAmount) && parsedAmount >= 1 && parsedAmount <= 50000;

  const submitUpdate = async ({ nextEnabled, nextAmount }) => {
    if (isSaving) return;
    setFeedback(null);

    if (nextEnabled) {
      if (!Number.isInteger(nextAmount) || nextAmount < 1 || nextAmount > 50000) {
        setFeedback({
          type: "error",
          text: "Enter a whole rupee amount between ₹1 and ₹50,000.",
        });
        return;
      }
    }

    setIsSaving(true);
    triggerHaptic(12);
    try {
      const payload = nextEnabled
        ? { payoutMinEnabled: true, payoutMinAmount: nextAmount }
        : { payoutMinEnabled: false, payoutMinAmount: null };

      const res = await adminApi.updatePlatformSettings(payload);
      if (res?.success) {
        const appliedEnabled = Boolean(res.settings?.payoutMinEnabled);
        const appliedAmount = appliedEnabled
          ? Number(res.settings?.payoutMinAmount) || nextAmount
          : null;

        setEnabled(appliedEnabled);
        if (appliedAmount) {
          setAmountInput(String(appliedAmount));
        }
        setSavedState({
          enabled: appliedEnabled,
          amount: appliedAmount,
        });
        setFeedback({
          type: "success",
          text: appliedEnabled
            ? `Host minimum withdrawal limit set to ₹${appliedAmount}. Applied live immediately.`
            : "Minimum withdrawal limit removed. Hosts can now withdraw any earned balance (₹1+) instantly.",
        });
        reloadConfig?.();
        onSaved?.(res);
      } else {
        setFeedback({
          type: "error",
          text: res?.message || "Failed to update Host minimum withdrawal setting.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err?.message || "Network error updating Host minimum withdrawal setting.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveClick = (e) => {
    e.preventDefault();
    submitUpdate({
      nextEnabled: enabled,
      nextAmount: enabled ? parsedAmount : null,
    });
  };

  const handleClearLimit = () => {
    setEnabled(false);
    submitUpdate({ nextEnabled: false, nextAmount: null });
  };

  return (
    <section className="rounded-2xl bg-[#070e17] border border-amber-500/35 p-4 sm:p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
            <Zap className="w-5 h-5 fill-amber-400/30" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-white">
              Host Instant Transfer — Min Cash Control
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Optional minimum cash limit for Host withdrawals. When OFF (not set), Hosts can withdraw any earned balance directly to their bank/UPI account.
            </p>
          </div>
        </div>

        {/* Live Status Badge */}
        <span
          className={`self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border shrink-0 ${
            savedState.enabled && savedState.amount
              ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
              : "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
          }`}
        >
          {savedState.enabled && savedState.amount ? (
            <>
              <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
              <span>Limit Active: Min ₹{savedState.amount.toLocaleString("en-IN")}</span>
            </>
          ) : (
            <>
              <Unlock className="w-3.5 h-3.5 text-emerald-400" />
              <span>No Minimum Limit · Any Earned Amount</span>
            </>
          )}
        </span>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === "error"
              ? "bg-rose-950/70 border-rose-500/40 text-rose-200"
              : "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "error" ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-white/70 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Control Body */}
      <form onSubmit={handleSaveClick} className="space-y-4">
        {/* Toggle Switch Row */}
        <label className="p-3.5 rounded-xl bg-[#040911] border border-white/10 flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <span className="text-xs sm:text-sm font-bold text-white block">
              Enforce Minimum Cash Limit for Host Instant Transfer
            </span>
            <span className="text-[11px] text-gray-400 block mt-0.5">
              {enabled
                ? "ON — Hosts must reach the minimum ₹ amount below before withdrawing."
                : "OFF — No minimum limit set. Hosts can transfer whatever amount they earn (₹1+) anytime."}
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            disabled={isSaving}
            onClick={() => {
              triggerHaptic(10);
              setFeedback(null);
              setEnabled((prev) => !prev);
            }}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
              enabled
                ? "bg-amber-500 border-amber-400"
                : "bg-white/10 border-white/20"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                enabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </label>

        {/* Minimum Amount Input + Presets (Only shown when enabled) */}
        {enabled && (
          <div className="p-3.5 rounded-xl bg-[#040911] border border-amber-500/25 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-gray-300 mb-1.5">
                  Minimum Cash Required for Instant Transfer (₹ INR)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-300 font-bold text-sm">
                    ₹
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={50000}
                    step={1}
                    required
                    disabled={isSaving}
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      setFeedback(null);
                    }}
                    placeholder="e.g. 300"
                    className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-[#070e17] border border-white/15 focus:border-amber-400 text-sm text-white font-mono outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {PRESET_MIN_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={isSaving}
                    onClick={() => {
                      triggerHaptic(8);
                      setAmountInput(String(preset));
                      setFeedback(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer ${
                      parsedAmount === preset
                        ? "bg-amber-500/25 border-amber-400 text-amber-200"
                        : "bg-white/5 hover:bg-white/10 border-white/10 text-gray-300"
                    }`}
                  >
                    ₹{preset}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="text-[11px] text-gray-400">
            {enabled && isAmountValid
              ? `Preview on Host card: "Min ₹${parsedAmount.toLocaleString("en-IN")} · Instant Transfer"`
              : 'Preview on Host card: "Instant Transfer · 0% Fee" (No minimum block)'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {savedState.enabled && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleClearLimit}
                className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
              >
                Remove Limit (Allow Any Amount)
              </button>
            )}

            <button
              type="submit"
              disabled={isSaving || (enabled && !isAmountValid)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-105 text-slate-950 font-black text-xs shadow-lg transition-all active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {isSaving
                ? "Saving..."
                : enabled
                ? `Save Min ₹${isAmountValid ? parsedAmount.toLocaleString("en-IN") : ""}`
                : "Save (No Minimum Limit)"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

export default HostMinPayoutControlCard;
