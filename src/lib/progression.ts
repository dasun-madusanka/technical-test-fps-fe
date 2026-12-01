/** XP / level curve shared by the API and the UI. */
export function levelForXp(xp: number): number {
  return 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 120));
}

export function xpForLevel(level: number): number {
  return 120 * (level - 1) ** 2;
}

export function levelProgress(xp: number) {
  const level = levelForXp(xp);
  const floor = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { level, current: xp - floor, needed: next - floor, pct: (xp - floor) / Math.max(1, next - floor) };
}

export function rankTitle(rating: number): { name: string; color: string } {
  if (rating >= 1600) return { name: "LEGEND", color: "#ff4df0" };
  if (rating >= 1400) return { name: "DIAMOND", color: "#5fd4ff" };
  if (rating >= 1250) return { name: "PLATINUM", color: "#9fe8d0" };
  if (rating >= 1120) return { name: "GOLD", color: "#ffc02e" };
  if (rating >= 1000) return { name: "SILVER", color: "#cfd6de" };
  return { name: "BRONZE", color: "#d08a4e" };
}
