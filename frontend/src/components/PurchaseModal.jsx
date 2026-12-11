import React, { useEffect, useRef, useState } from "react";
import {
  X,
  CheckCircle,
  ShieldCheck,
  ArrowRight,
  Sparkles,
  AlertCircle,
  CreditCard,
  RefreshCw,
  Phone,
  Video,
} from "lucide-react";

import { playCoinPurchaseSound } from "../utils/soundEffects";
import { triggerHaptic } from "../utils/haptics";

import {
  createPaymentOrder,
  verifyPayment,
  checkOrderStatus,
  loadCashfreeCheckoutScript,
} from "../services/paymentApi";

export default function PurchaseModal({
  pack,
  currentBalance = 0,
  onClose,
  onConfirmPurchase,
}) {
  const [processingStage, setProcessingStage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [verifiedBalance, setVerifiedBalance] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [showStatusCheck, setShowStatusCheck] = useState(false);

  const [serverOrder, setServerOrder] = useState(null);
  const [isPollingStatus, setIsPollingStatus] = useState(false);

  const successRef = useRef(false);
  const successTimeoutRef = useRef(null);
  const activeOrderRef = useRef(null);

  const isProcessing = Boolean(processingStage);

  const packId = pack?.id;
  const packCoins = Number(pack?.coins);
  const packPrice = Number(pack?.price ?? pack?.priceINR);

  const isValidPack =
    Boolean(packId) &&
    Number.isFinite(packCoins) &&
    packCoins > 0 &&
    Number.isFinite(packPrice) &&
    packPrice > 0;

  useEffect(() => {
    successRef.current = false;
    activeOrderRef.current = null;
    setIsSuccess(false);
    setVerifiedBalance(null);
    setServerOrder(null);
    setShowStatusCheck(false);
    setErrorMessage(isValidPack ? "" : "Invalid coin package.");
    setProcessingStage("");

    loadCashfreeCheckoutScript().catch(() => {
      // Checkout availability is checked again when the user starts payment.
    });

    return () => {
      if (successTimeoutRef.current) {
        clearTimeout(successTimeoutRef.current);
        successTimeoutRef.current = null;
      }
    };
  }, [packId, isValidPack]);

  // Fail-closed server payment verification check
  const isServerConfirmedPaid = (result) => {
    if (!result?.success) return false;
    if (result.isPaid === false || result.verified === false) return false;
    const normalizedStatus = String(
      result?.order?.status || result?.orderStatus || result?.status || ""
    ).toUpperCase();
    return normalizedStatus === "PAID" || result.isPaid === true;
  };

  const handlePaymentSuccess = (result) => {
    if (successRef.current || !result?.success) {
      return;
    }

    successRef.current = true;
    if (typeof result?.newBalance === "number" && Number.isFinite(result.newBalance)) {
      setVerifiedBalance(result.newBalance);
    }

    setProcessingStage("");
    setIsPollingStatus(false);
    setShowStatusCheck(false);
    setIsSuccess(true);

    playCoinPurchaseSound();
    triggerHaptic([20, 80, 30]);

    const confirmedResult = { ...result, success: true, isPaid: true };
    successTimeoutRef.current = setTimeout(() => {
      onConfirmPurchase?.(pack, confirmedResult);
    }, 1500);
  };

  // Genuine Cashfree Checkout v3 payment flow (creates order on Pay click)
  const handleLaunchPaymentGateway = async () => {
    if (isProcessing || !isValidPack || successRef.current) {
      return;
    }

    triggerHaptic(15);
    setErrorMessage("");
    setProcessingStage("creating");

    let activeOrder = activeOrderRef.current || serverOrder;
    try {
      if (!activeOrder?.orderId) {
        activeOrder = await createPaymentOrder({ packId });

        if (!activeOrder?.orderId) {
          throw new Error("Unable to create a valid payment order.");
        }

        activeOrderRef.current = activeOrder;
        setServerOrder(activeOrder);
      }

      if (!activeOrder.isLiveGateway) {
        throw new Error(
          "Live payment gateway is not enabled. Please contact support."
        );
      }

      if (!activeOrder.paymentSessionId) {
        throw new Error("Invalid Cashfree payment session.");
      }

      const hasSdk = await loadCashfreeCheckoutScript();

      if (!hasSdk || typeof window.Cashfree !== "function") {
        throw new Error(
          "Payment gateway is unavailable. Please try again later."
        );
      }

      setProcessingStage("checkout");
      const cfMode =
        activeOrder.environment === "production" || activeOrder.cfMode === "production"
          ? "production"
          : "sandbox";
      const cashfree = window.Cashfree({ mode: cfMode });
      const checkoutResult = await cashfree.checkout({
        paymentSessionId: activeOrder.paymentSessionId,
        redirectTarget: "_modal",
      });

      if (checkoutResult?.error) {
        setShowStatusCheck(true);
        setErrorMessage(
          checkoutResult.error.message ||
            "Payment window closed before completion. If you already paid, check payment status below."
        );
        setProcessingStage("");
        return;
      }

      setProcessingStage("verifying");
      const verification = await verifyPayment({
        orderId: activeOrder.orderId,
        paymentMethod: "Cashfree Checkout",
      });

      if (isServerConfirmedPaid(verification)) {
        handlePaymentSuccess(verification);
      } else {
        const verifyStatus = String(
          verification?.order?.status || verification?.orderStatus || verification?.status || ""
        ).toUpperCase();
        if (["FAILED", "EXPIRED", "CANCELLED"].includes(verifyStatus)) {
          activeOrderRef.current = null;
          setServerOrder(null);
          setShowStatusCheck(false);
        } else {
          setShowStatusCheck(true);
        }
        throw new Error(
          verification?.message ||
            "Payment was not confirmed by the server yet. Please check payment status."
        );
      }
    } catch (error) {
      setShowStatusCheck(Boolean(activeOrder?.orderId || activeOrderRef.current?.orderId));
      setErrorMessage(
        error?.message || "Payment session error. Please try again."
      );
      setProcessingStage("");
    }
  };

  // Poll server for order status if Cashfree modal closed while payment was pending
  const handleCheckPaymentStatus = async () => {
    const orderId = activeOrderRef.current?.orderId || serverOrder?.orderId;
    if (!orderId || isPollingStatus || successRef.current) {
      return;
    }

    triggerHaptic(10);
    setIsPollingStatus(true);
    setErrorMessage("");

    try {
      const result = await checkOrderStatus(orderId);
      const normalizedStatus = String(
        result?.order?.status || result?.orderStatus || result?.status || ""
      ).toUpperCase();
      const isPaid = Boolean(result?.isPaid || normalizedStatus === "PAID");

      if (isPaid) {
        handlePaymentSuccess({ ...result, success: true, isPaid: true });
      } else if (
        normalizedStatus === "FAILED" ||
        normalizedStatus === "EXPIRED" ||
        normalizedStatus === "CANCELLED"
      ) {
        activeOrderRef.current = null;
        setServerOrder(null);
        setShowStatusCheck(false);
        setErrorMessage(
          "Payment failed or expired. Tap Pay below to start a fresh payment attempt."
        );
      } else {
        setErrorMessage(
          "Payment confirmation is still pending. Please wait a moment and check again."
        );
      }
    } catch (error) {
      setErrorMessage(
        error?.message || "Unable to check payment status."
      );
    } finally {
      setIsPollingStatus(false);
    }
  };

  const formatCoins = (value) => Number(value || 0).toLocaleString();
  const formattedPrice = Number.isFinite(packPrice) ? packPrice.toLocaleString("en-IN") : "0";
  const displayBalance =
    verifiedBalance !== null
      ? verifiedBalance
      : Number(currentBalance);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-xl select-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Purchase Coins"
        className="relative w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#0F0F22] border-t sm:border border-white/10 shadow-2xl p-5 text-white max-h-[92vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-bold text-xs flex items-center gap-1 shadow-sm">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Cashfree</span>
            </div>

            <span className="text-xs text-gray-400 font-medium">
              Cashfree Secure Checkout
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isProcessing || isPollingStatus || isSuccess) return;
              onClose?.();
            }}
            disabled={isProcessing || isPollingStatus || isSuccess}
            aria-label="Close purchase modal"
            className="w-7 h-7 rounded-full flex items-center justify-center text-gray-400 hover:text-white bg-white/5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Screen */}
        {isSuccess ? (
          <div className="py-8 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400 mb-3 animate-bounce">
              <CheckCircle className="w-9 h-9" />
            </div>

            <h3 className="text-xl font-bold text-white">
              Payment Verified!
            </h3>

            <p className="text-2xl font-black text-emerald-400 mt-1">
              ₹{formattedPrice}
            </p>

            <div className="flex items-center gap-1.5 mt-2 px-3 py-1 rounded-full bg-gradient-to-r from-cyan-500/20 to-pink-500/20 border border-cyan-500/30">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />

              <p className="text-xs font-bold text-white">
                +{formatCoins(packCoins)} Coins added to wallet!
              </p>
            </div>

            {verifiedBalance !== null && (
              <p className="text-[11px] text-gray-400 mt-2">
                New Balance: {formatCoins(displayBalance)} coins
              </p>
            )}

            <span className="text-[10px] text-emerald-400/90 mt-1 font-mono">
              Server Verification Successful
            </span>
          </div>
        ) : (
          <div className="pt-3.5 space-y-4">
            {/* Package Summary */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-cyan-950/30 via-indigo-950/30 to-pink-950/30 border border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 p-1 flex items-center justify-center shadow-md shrink-0">
                  <img
                    src="/rosesparke.logoMain.png"
                    alt="RoseSparke"
                    className="w-full h-full object-contain"
                  />
                </div>

                <div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-bold text-white">
                      RoseSparke
                    </span>

                    <ShieldCheck
                      className="w-3.5 h-3.5 text-cyan-400"
                      aria-label="Verified Merchant"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-sm font-black text-cyan-300">
                      {formatCoins(packCoins)} Coins
                    </span>

                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30">
                      ₹{formattedPrice}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right">
                <span className="text-2xl font-black text-emerald-400">
                  ₹{formattedPrice}
                </span>

                <p className="text-[10px] text-gray-400">
                  Payment Amount
                </p>
              </div>
            </div>

            {/* Actual Package Durations */}
            {(pack?.audioTime || pack?.videoTime) && (
              <div className="flex items-center justify-between text-[11px] px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                {pack?.audioTime && (
                  <div className="flex items-center gap-1.5 text-pink-300">
                    <Phone className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                    <span>
                      Audio: <strong className="text-white">{pack.audioTime}</strong>
                    </span>
                  </div>
                )}

                {pack?.videoTime && (
                  <div className="flex items-center gap-1.5 text-cyan-300">
                    <Video className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>
                      Video: <strong className="text-white">{pack.videoTime}</strong>
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Error Message */}
            {errorMessage && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span className="leading-snug">{errorMessage}</span>
              </div>
            )}

            {/* Cashfree Checkout v3 Single Payment Flow */}
            <div className="space-y-3.5">
              <div className="p-3 rounded-2xl bg-white/5 border border-white/5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400">
                    Supported Methods:
                  </span>

                  <span className="text-[11px] font-medium text-cyan-300">
                    UPI • UPI QR • GPay • Cards • NetBanking
                  </span>
                </div>

                <p className="text-[11px] text-gray-400 leading-relaxed">
                  Powered by Cashfree Payment Gateway. Coins are credited only after verified server confirmation.
                </p>
              </div>

              <button
                type="button"
                onClick={handleLaunchPaymentGateway}
                disabled={isProcessing || !isValidPack}
                className="w-full py-3.5 rounded-2xl font-bold text-white bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 active:scale-[0.98] shadow-lg shadow-purple-900/40 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-sm"
              >
                {processingStage === "creating" ? (
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Preparing Cashfree Order...</span>
                  </div>
                ) : processingStage === "checkout" ? (
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Completing Payment in Cashfree...</span>
                  </div>
                ) : processingStage === "verifying" ? (
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Verifying Payment with Server...</span>
                  </div>
                ) : (
                  <>
                    <CreditCard className="w-4 h-4" />
                    <span>Pay ₹{formattedPrice} via Cashfree</span>
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </>
                )}
              </button>

              {showStatusCheck && serverOrder?.orderId && (
                <button
                  type="button"
                  onClick={handleCheckPaymentStatus}
                  disabled={isPollingStatus || isProcessing}
                  className="w-full py-3 rounded-2xl font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 active:scale-[0.98] shadow-lg shadow-emerald-950/40 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-xs"
                >
                  {isPollingStatus ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Checking Payment Status...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4" />
                      <span>Check Payment Status</span>
                    </>
                  )}
                </button>
              )}

              <div className="flex items-center justify-center gap-1.5 text-[10px] text-gray-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>100% Server-Authoritative Payment Verification</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
