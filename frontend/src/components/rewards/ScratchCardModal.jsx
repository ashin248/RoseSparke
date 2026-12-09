import React, { useRef, useEffect, useState, useCallback } from "react";
import { X, CheckCircle2, ArrowRight, RefreshCw, AlertCircle } from "lucide-react";
import { triggerHaptic } from "../../utils/haptics";
import { playCoinPurchaseSound } from "../../utils/soundEffects";
import { PurpleGiftBox3D, BetterLuckIcon } from "./RewardGraphics";

export default function ScratchCardModal({
  reward,
  isOpen,
  onClose,
  onRewardClaimed,
}) {
  const canvasRef = useRef(null);
  const hasCelebratedRef = useRef(false);
  const lastCheckMsRef = useRef(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [isScratching, setIsScratching] = useState(false);
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [claimedReward, setClaimedReward] = useState(null);

  const activeReward = claimedReward || reward;
  const rewardId = activeReward?.id || activeReward?._id;
  const displayedCoins = Number(activeReward?.coinsWon) || 0;
  const isBetterLuck = isRevealed && Boolean(activeReward?.isBetterLuck || displayedCoins <= 0);

  // Initialize canvas with silver-gray scratch foil matching the reference style
  const initCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    ctx.globalCompositeOperation = "source-over";

    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#c2c7d8");
    gradient.addColorStop(0.3, "#a6abbd");
    gradient.addColorStop(0.7, "#8e94a8");
    gradient.addColorStop(1, "#7b8196");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    for (let i = 0; i < width; i += 6) {
      ctx.fillRect(i, 0, 1.5, height);
    }
    ctx.fillStyle = "rgba(0, 0, 0, 0.04)";
    for (let j = 0; j < height; j += 8) {
      ctx.fillRect(0, j, width, 1.5);
    }

    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, width - 20, height - 20);

    ctx.fillStyle = "#3b1264";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", width / 2, height / 2 - 16);

    ctx.font = "900 18px sans-serif";
    ctx.fillStyle = "#3b1264";
    ctx.fillText("Scratch Me", width / 2, height / 2 + 18);

    ctx.font = "11px sans-serif";
    ctx.fillStyle = "rgba(59, 18, 100, 0.8)";
    ctx.fillText("RoseSparke Coin Reward", width / 2, height / 2 + 38);
  }, []);

  useEffect(() => {
    if (!isOpen || !reward) return undefined;

    setClaimedReward(null);
    setClaimError("");
    setIsClaiming(false);
    lastCheckMsRef.current = 0;

    if (reward.isScratched) {
      hasCelebratedRef.current = true;
      setIsRevealed(true);
      return undefined;
    }

    hasCelebratedRef.current = false;
    setIsRevealed(false);
    setIsScratching(false);

    const timer = setTimeout(() => {
      initCanvas();
    }, 50);

    return () => {
      clearTimeout(timer);
    };
  }, [isOpen, reward, initCanvas]);

  const celebrateReward = useCallback(async () => {
    if (hasCelebratedRef.current || isClaiming || !rewardId) return;
    hasCelebratedRef.current = true;
    setIsClaiming(true);
    setClaimError("");

    try {
      let serverResult = null;
      if (onRewardClaimed) {
        serverResult = await onRewardClaimed(rewardId);
      }

      if (serverResult && serverResult.success === false) {
        throw new Error(serverResult.message || "Unable to claim reward right now.");
      }

      const resolvedReward = serverResult?.reward || reward;
      const wonCoins = Number(
        serverResult?.coinsAdded ?? resolvedReward?.coinsWon ?? 0
      );
      const betterLuckOutcome = Boolean(
        resolvedReward?.isBetterLuck || wonCoins <= 0
      );

      setClaimedReward(resolvedReward);
      setIsRevealed(true);
      triggerHaptic([20, 50, 80]);
      if (!betterLuckOutcome && wonCoins > 0) {
        playCoinPurchaseSound();
      }
    } catch (err) {
      hasCelebratedRef.current = false;
      setClaimError(
        err?.message || "Failed to verify reward with server. Please try again."
      );
    } finally {
      setIsClaiming(false);
    }
  }, [isClaiming, onRewardClaimed, reward, rewardId]);

  const checkScratchPercentage = useCallback(() => {
    const now = Date.now();
    if (now - lastCheckMsRef.current < 120) return;
    lastCheckMsRef.current = now;

    const canvas = canvasRef.current;
    if (!canvas || isRevealed || hasCelebratedRef.current || isClaiming) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    try {
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const pixels = imageData.data;
      let transparentCount = 0;
      const totalSampled = pixels.length / 16;

      for (let i = 3; i < pixels.length; i += 16) {
        if (pixels[i] === 0) {
          transparentCount++;
        }
      }

      const percent = Math.round((transparentCount / totalSampled) * 100);
      if (percent > 36 && !isRevealed && !hasCelebratedRef.current) {
        celebrateReward();
      }
    } catch (e) {
      console.warn("Scratch calculation error", e);
    }
  }, [celebrateReward, isClaiming, isRevealed]);

  const scratchAt = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas || isRevealed || hasCelebratedRef.current || isClaiming) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;

    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();

    checkScratchPercentage();
  };

  const handleMouseDown = (e) => {
    setIsScratching(true);
    scratchAt(e.clientX, e.clientY);
  };

  const handleMouseMove = (e) => {
    if (!isScratching) return;
    scratchAt(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    setIsScratching(false);
  };

  const handleTouchStart = (e) => {
    setIsScratching(true);
    if (e.touches[0]) {
      scratchAt(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchMove = (e) => {
    if (!isScratching) return;
    if (e.touches[0]) {
      scratchAt(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchEnd = () => {
    setIsScratching(false);
  };

  if (!isOpen || !reward) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isClaiming) onClose();
      }}
      className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md select-none"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scratch and Win Reward"
        className="relative w-full max-w-[325px] rounded-[30px] bg-[#0c0522] border-2 border-purple-500/40 shadow-[0_25px_70px_rgba(0,0,0,0.95),0_0_50px_rgba(168,85,247,0.25)] p-5 text-center text-white overflow-hidden"
      >

        {/* Close Button */}
        <button
          type="button"
          aria-label="Close scratch card"
          disabled={isClaiming}
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer z-30 disabled:opacity-40"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="mb-3">
          <span className="px-3 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider inline-block mb-1 shadow-sm">
            ✦ Scratch Card
          </span>
          <h3 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
            Scratch & Win
          </h3>
          <p className="text-[11px] text-purple-200/80 mt-0.5">
            {activeReward.subtitle || `Bonus coin reward for calling ${activeReward.hostName || "Host"}`}
          </p>
        </div>

        {/* Scratch Card Canvas Container */}
        <div className="relative mx-auto w-[240px] h-[240px] rounded-2xl overflow-hidden shadow-2xl border-2 border-amber-400/90 select-none">
          {/* UNDERNEATH: Mystery layer until server confirms reveal (prevents spoiler/DOM leak) */}
          <div className="absolute inset-0 bg-gradient-to-br from-[#240e4e] via-[#1a093b] to-[#12052b] flex flex-col items-center justify-center p-3 text-center">
            <div className="absolute inset-0 bg-radial from-purple-400/20 via-transparent to-transparent pointer-events-none" />

            {!isRevealed ? (
              <>
                <div className="mb-2 transform scale-105">
                  <PurpleGiftBox3D className="w-16 h-16" />
                </div>
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-200">
                  {isClaiming ? "Verifying Reward..." : "Mystery Coin Reward"}
                </span>
                <p className="text-xs text-purple-200/80 mt-1 px-2">
                  {isClaiming
                    ? "Confirming prize with server..."
                    : "Keep scratching to reveal your prize"}
                </p>
              </>
            ) : isBetterLuck ? (
              <>
                <div className="mb-2 transform scale-105">
                  <BetterLuckIcon className="w-16 h-16" />
                </div>
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-cyan-300">
                  Almost Had It!
                </span>
                <div className="text-2xl font-black tracking-tight mt-0.5 mb-1 text-transparent bg-clip-text bg-gradient-to-r from-sky-200 via-cyan-300 to-indigo-200 drop-shadow-md">
                  Better Luck Next Time!
                </div>
                <div className="inline-flex items-center gap-1 text-[10px] text-cyan-300 font-bold bg-cyan-500/15 border border-cyan-500/30 px-2.5 py-0.5 rounded-full mt-1">
                  <span>Keep calling to win coin rewards</span>
                </div>
              </>
            ) : (
              <>
                <div className="mb-2 transform scale-105">
                  <PurpleGiftBox3D className="w-16 h-16" />
                </div>
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300">
                  You Have Won!
                </span>
                <div className="text-3xl font-black tracking-tight mt-0.5 mb-1 text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-yellow-300 to-amber-400 drop-shadow-md">
                  +{displayedCoins.toLocaleString("en-IN")} {displayedCoins === 1 ? "Coin" : "Coins"}
                </div>
                <div className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-bold bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 rounded-full mt-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>Verified & Added to Balance</span>
                </div>
              </>
            )}
          </div>

          {/* OVERLAY: Interactive Scratch Surface Canvas */}
          <canvas
            ref={canvasRef}
            width={240}
            height={240}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`absolute inset-0 w-full h-full cursor-pointer touch-none transition-opacity duration-500 z-10 ${
              isRevealed ? "opacity-0 pointer-events-none" : "opacity-100"
            }`}
          />
        </div>

        {/* Error banner */}
        {claimError && (
          <div
            role="alert"
            className="mt-3 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] flex items-center justify-center gap-1.5"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
            <span>{claimError}</span>
          </div>
        )}

        {/* Scratch Progress or Status */}
        <div className="mt-3.5">
          {!isRevealed ? (
            <div className="space-y-1.5">
              <p className="text-[11px] text-purple-200/90 font-medium">
                {isClaiming
                  ? "Verifying your reward with the server..."
                  : "Rub with your finger or cursor to reveal your prize!"}
              </p>
              <button
                type="button"
                disabled={isClaiming}
                onClick={celebrateReward}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 underline cursor-pointer py-0.5 disabled:opacity-50"
              >
                {isClaiming ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Claiming Reward...</span>
                  </>
                ) : (
                  <span>{claimError ? "Retry Claim Reward" : "Tap here to Instant Reveal"}</span>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {isBetterLuck ? (
                <p className="text-xs font-bold text-cyan-300">
                  🍀 Keep connecting! Every call gives another chance to win.
                </p>
              ) : (
                <p className="text-xs font-bold text-emerald-400">
                  🎉 Congratulations! +{displayedCoins.toLocaleString("en-IN")} {displayedCoins === 1 ? "Coin" : "Coins"} credited to your wallet!
                </p>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:opacity-95 active:scale-98 text-black font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-950/40 cursor-pointer"
              >
                <span>Awesome! Done</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
