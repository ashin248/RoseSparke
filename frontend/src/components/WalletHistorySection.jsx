import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Receipt,
  Coins,
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check,
  RefreshCw,
  Phone,
  Video,
  HelpCircle,
} from "lucide-react";
import { getPaymentHistory, checkOrderStatus } from "../services/paymentApi";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { GoldCoin } from "./CoinIcon";
import { triggerHaptic } from "../utils/haptics";

function formatIstDateTime(rawDate) {
  if (!rawDate) return "—";
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function formatBilledDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export default function WalletHistorySection({ showToast = null, refreshTrigger = 0 }) {
  const { setUserBalance, userBalance } = useRoseSparkeStore();
  const [subTab, setSubTab] = useState("recharges");
  const [orders, setOrders] = useState([]);
  const [coinSpends, setCoinSpends] = useState([]);
  const [summary, setSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedOrderId, setCopiedOrderId] = useState("");
  const [checkingOrderId, setCheckingOrderId] = useState("");

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await getPaymentHistory();
      if (res?.success) {
        setOrders(Array.isArray(res.orders) ? res.orders : []);
        setCoinSpends(Array.isArray(res.coinSpends) ? res.coinSpends : []);
        setSummary(res.summary || null);
      }
    } catch (err) {
      setError(err?.message || "Unable to load wallet history right now.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, refreshTrigger]);

  const handleCopyOrderId = async (orderId) => {
    if (!orderId) return;
    triggerHaptic(10);
    try {
      await navigator.clipboard?.writeText(orderId);
      setCopiedOrderId(orderId);
      showToast?.("Order ID copied to clipboard.", "info");
      setTimeout(() => setCopiedOrderId(""), 2000);
    } catch {
      showToast?.("Unable to copy Order ID.", "warning");
    }
  };

  const handleRecheckPendingOrder = async (orderId) => {
    if (!orderId || checkingOrderId) return;
    triggerHaptic(10);
    setCheckingOrderId(orderId);
    try {
      const res = await checkOrderStatus(orderId);
      if (typeof res?.newBalance === "number" && Number.isFinite(res.newBalance)) {
        setUserBalance?.(res.newBalance);
      }
      if (res?.isPaid) {
        showToast?.("Payment confirmed! Coins credited to your wallet.", "coins");
      } else {
        showToast?.(
          res?.message || "Order status refreshed from payment gateway.",
          "info"
        );
      }
      await loadHistory();
    } catch (err) {
      showToast?.(err?.message || "Unable to refresh order status right now.", "warning");
    } finally {
      setCheckingOrderId("");
    }
  };

  const currentCoins = Number(summary?.coinBalance ?? userBalance ?? 0);

  return (
    <div className="space-y-3.5">
      {/* Wallet Summary Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-amber-500/25 bg-[#12101d] p-2.5 text-center">
          <span className="block text-[10px] font-medium text-gray-400">Balance</span>
          <div className="mt-1 flex items-center justify-center gap-1">
            <GoldCoin className="h-3.5 w-3.5 shrink-0" />
            <span className="text-xs font-extrabold text-amber-300">
              {currentCoins.toLocaleString("en-IN")}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-[#101622] p-2.5 text-center">
          <span className="block text-[10px] font-medium text-gray-400">Recharged</span>
          <span className="mt-1 block text-xs font-extrabold text-emerald-300">
            ₹{Number(summary?.totalRechargedINR || 0).toLocaleString("en-IN")}
          </span>
        </div>

        <div className="rounded-2xl border border-cyan-500/20 bg-[#101424] p-2.5 text-center">
          <span className="block text-[10px] font-medium text-gray-400">Coins Spent</span>
          <span className="mt-1 block text-xs font-extrabold text-cyan-300">
            {Number(summary?.totalCoinsSpent || 0).toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      {/* Sub-Tabs + Refresh */}
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-2 rounded-2xl border border-white/10 bg-black/50 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setSubTab("recharges");
            }}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all ${
              subTab === "recharges"
                ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md"
                : "text-gray-400 hover:text-white"
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>Recharges ({orders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setSubTab("spends");
            }}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all ${
              subTab === "spends"
                ? "bg-gradient-to-r from-pink-600 to-purple-600 text-white shadow-md"
                : "text-gray-400 hover:text-white"
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            <span>Coin Spend ({coinSpends.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            loadHistory();
          }}
          disabled={isLoading}
          aria-label="Refresh wallet history"
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-gray-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="rounded-2xl border border-white/5 bg-white/[0.02] py-12 text-center text-xs text-gray-400">
          Loading transaction history...
        </div>
      ) : error ? (
        <div className="space-y-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-center text-xs text-rose-300">
          <p>{error}</p>
          <button
            type="button"
            onClick={loadHistory}
            className="cursor-pointer rounded-xl bg-white/10 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
          >
            Retry
          </button>
        </div>
      ) : subTab === "recharges" ? (
        orders.length === 0 ? (
          <div className="space-y-1.5 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-12 text-center">
            <p className="text-sm font-semibold text-gray-200">No recharge receipts yet</p>
            <p className="text-[11px] text-gray-500">
              Your Cashfree coin purchase orders and payment receipts will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {orders.map((ord) => {
              const statusBadge =
                ord.displayStatus === "Paid"
                  ? {
                      cls: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
                      icon: CheckCircle2,
                      label: "Paid",
                    }
                  : ord.displayStatus === "Failed"
                  ? {
                      cls: "border-rose-500/35 bg-rose-500/15 text-rose-300",
                      icon: XCircle,
                      label: "Failed",
                    }
                  : {
                      cls: "border-amber-500/35 bg-amber-500/15 text-amber-300",
                      icon: Clock,
                      label: "Pending",
                    };
              const BadgeIcon = statusBadge.icon;
              const isCopied = copiedOrderId === ord.orderId;
              const isChecking = checkingOrderId === ord.orderId;

              return (
                <div
                  key={ord.orderId}
                  className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0d0e1d] p-3.5 text-xs shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <GoldCoin className="h-4 w-4 shrink-0" />
                        <span className="text-sm font-extrabold text-white">
                          +{ord.coins.toLocaleString("en-IN")} Coins
                        </span>
                        <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-gray-300">
                          {ord.packLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-gray-400">
                        {formatIstDateTime(ord.paidAt || ord.createdAt)}
                      </p>
                    </div>

                    <div className="text-right">
                      <span className="block text-sm font-black text-emerald-400">
                        ₹{Number(ord.amount || 0).toLocaleString("en-IN")}
                      </span>
                      <span
                        className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadge.cls}`}
                      >
                        <BadgeIcon className="h-3 w-3" />
                        <span>{statusBadge.label}</span>
                      </span>
                    </div>
                  </div>

                  {/* Order ID & Method Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/40 px-2.5 py-1.5 text-[10px]">
                    <div className="min-w-0 flex-1">
                      <span className="text-gray-500">Order ID: </span>
                      <span className="font-mono text-gray-200 break-all">{ord.orderId}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyOrderId(ord.orderId)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white/8 px-2 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-white/15"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {(ord.bankReference || ord.paymentGroup || ord.refundStatus) && (
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-gray-400">
                      <span>
                        Method:{" "}
                        <strong className="text-gray-200 uppercase">
                          {ord.paymentGroup || ord.paymentMethod || "Cashfree"}
                        </strong>
                      </span>
                      {ord.bankReference && (
                        <span className="font-mono text-gray-300">
                          UTR: {ord.bankReference}
                        </span>
                      )}
                      {ord.refundStatus && (
                        <span className="font-semibold text-amber-300">
                          Refund: {ord.refundStatus}
                        </span>
                      )}
                    </div>
                  )}

                  {ord.displayStatus === "Pending" && (
                    <button
                      type="button"
                      disabled={isChecking}
                      onClick={() => handleRecheckPendingOrder(ord.orderId)}
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 py-2 text-[11px] font-bold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? "animate-spin" : ""}`} />
                      <span>{isChecking ? "Checking Status..." : "Refresh Payment Status"}</span>
                    </button>
                  )}

                  {ord.displayStatus === "Failed" && ord.errorReason && (
                    <p className="text-[10px] text-rose-300/90 leading-snug">
                      Note: {ord.errorReason}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : coinSpends.length === 0 ? (
        <div className="space-y-1.5 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-12 text-center">
          <p className="text-sm font-semibold text-gray-200">No coin spends yet</p>
          <p className="text-[11px] text-gray-500">
            Completed audio and video call deductions will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {coinSpends.map((tx) => {
            const isVideo = tx.callType === "video";
            return (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0d0e1d] px-3.5 py-3 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      isVideo
                        ? "border-cyan-500/30 bg-cyan-500/15 text-cyan-300"
                        : "border-pink-500/30 bg-pink-500/15 text-pink-300"
                    }`}
                  >
                    {isVideo ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-white">{tx.hostName}</p>
                    <p className="text-[10px] text-gray-400">
                      {isVideo ? "Video" : "Audio"} • {formatBilledDuration(tx.billedSeconds)}
                    </p>
                    <p className="text-[10px] text-gray-500">
                      {formatIstDateTime(tx.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <span className="font-mono text-xs font-extrabold text-rose-300">
                    -{tx.coinsDeducted.toLocaleString("en-IN")}
                  </span>
                  <span className="block text-[10px] text-gray-500">coins</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payment Help / Refund Policy Link */}
      <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5 text-[11px] text-gray-400">
        <span className="flex items-center gap-1.5">
          <HelpCircle className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
          <span>Payment issue or duplicate debit?</span>
        </span>
        <Link
          to="/refund-policy"
          className="font-semibold text-rose-400 underline hover:text-rose-300 shrink-0"
        >
          Refund Policy
        </Link>
      </div>
    </div>
  );
}
