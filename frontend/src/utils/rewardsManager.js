/**
 * Pure formatting and filtering helpers for server-backed Scratch Card rewards.
 * Rewards are created and claimed strictly on the backend — never generated or stored locally.
 */

function formatRewardDateTime(dateObj) {
  if (!dateObj || Number.isNaN(dateObj.getTime())) return "Recently";
  return dateObj.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

export function normalizeReward(reward) {
  if (!reward || typeof reward !== "object") return null;
  const id = String(reward.id || reward._id || "");
  const createdAt = reward.createdAt ? new Date(reward.createdAt) : null;
  const scratchedAt = reward.scratchedAt ? new Date(reward.scratchedAt) : null;

  const refDate = scratchedAt || createdAt;
  const displayTime =
    refDate && !Number.isNaN(refDate.getTime())
      ? formatRewardDateTime(refDate)
      : reward.displayTime || "Recently";
  const createdDisplayTime =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? formatRewardDateTime(createdAt)
      : displayTime;

  const coinsWon = Number(reward.coinsWon) || 0;
  const isScratched = Boolean(reward.isScratched);
  return {
    ...reward,
    id,
    coinsWon,
    isBetterLuck: isScratched ? Boolean(reward.isBetterLuck || coinsWon <= 0) : Boolean(reward.isBetterLuck),
    isScratched,
    displayTime,
    createdDisplayTime,
  };
}

export function getUnscratchedRewards(rewards = []) {
  if (!Array.isArray(rewards)) return [];
  return rewards.filter((r) => r && !r.isScratched);
}

export function getScratchedRewards(rewards = []) {
  if (!Array.isArray(rewards)) return [];
  return rewards.filter((r) => r && r.isScratched);
}

export function getTotalWonCoins(rewards = []) {
  if (!Array.isArray(rewards)) return 0;
  return rewards
    .filter((r) => r && r.isScratched && !r.isBetterLuck)
    .reduce((sum, r) => sum + (Number(r.coinsWon) || 0), 0);
}
