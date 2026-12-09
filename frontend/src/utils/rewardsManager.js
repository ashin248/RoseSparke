/**
 * Pure formatting and filtering helpers for server-backed Scratch Card rewards.
 * Rewards are created and claimed strictly on the backend — never generated or stored locally.
 */

export function normalizeReward(reward) {
  if (!reward || typeof reward !== "object") return null;
  const id = String(reward.id || reward._id || "");
  const createdAt = reward.createdAt ? new Date(reward.createdAt) : null;
  const scratchedAt = reward.scratchedAt ? new Date(reward.scratchedAt) : null;

  let displayTime = reward.displayTime || "Recently";
  if (!reward.displayTime) {
    const refDate = scratchedAt || createdAt;
    if (refDate && !Number.isNaN(refDate.getTime())) {
      displayTime = refDate.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  }

  const coinsWon = Number(reward.coinsWon) || 0;
  const isScratched = Boolean(reward.isScratched);
  return {
    ...reward,
    id,
    coinsWon,
    isBetterLuck: isScratched ? Boolean(reward.isBetterLuck || coinsWon <= 0) : Boolean(reward.isBetterLuck),
    isScratched,
    displayTime,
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
