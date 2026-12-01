// AUTO-COPIED from technical-test-fps-server/src/weapons.ts — offline Bot Training runs
// the real server rules in the browser. Keep in sync when the server changes.
/**
 * Canonical, server-authoritative weapon stats.
 *
 * The client only tells the server WHICH weapon keys it has equipped; damage,
 * fire-rate and magazine values always come from this table so a modified
 * client cannot send itself a 9999-damage rifle.
 *
 * Keep in sync with technical-test-fps-fe/src/game/weapons.ts.
 */
export interface WeaponProfile {
  key: string;
  slot: "primary" | "secondary" | "melee";
  damage: number; // per bullet (per pellet total for shotguns, see pellets)
  fireRate: number; // rounds per minute
  magazineSize: number;
  reloadMs: number;
  range: number; // metres
  headshotMultiplier: number;
  pellets: number; // >1 = shotgun; damage is split between pellets
  falloffStart: number; // metres where damage starts dropping
  minDamageScale: number; // damage scale at max range
}

export const WEAPON_PROFILES: Record<string, WeaponProfile> = {
  rifle: {
    key: "rifle",
    slot: "primary",
    damage: 20,
    fireRate: 750,
    magazineSize: 30,
    reloadMs: 1600,
    range: 90,
    headshotMultiplier: 1.8,
    pellets: 1,
    falloffStart: 30,
    minDamageScale: 0.7,
  },
  sniper: {
    key: "sniper",
    slot: "primary",
    damage: 90,
    fireRate: 60,
    magazineSize: 5,
    reloadMs: 2200,
    range: 150,
    headshotMultiplier: 2.5,
    pellets: 1,
    falloffStart: 150,
    minDamageScale: 1,
  },
  pistol: {
    key: "pistol",
    slot: "secondary",
    damage: 25,
    fireRate: 400,
    magazineSize: 12,
    reloadMs: 1200,
    range: 60,
    headshotMultiplier: 2,
    pellets: 1,
    falloffStart: 20,
    minDamageScale: 0.6,
  },
  // Stored as "knife" in the DB but it is the blocky shotgun model ("Shotgun").
  knife: {
    key: "knife",
    slot: "melee",
    damage: 96, // 8 pellets x 12
    fireRate: 75,
    magazineSize: 6,
    reloadMs: 2000,
    range: 28,
    headshotMultiplier: 1.5,
    pellets: 8,
    falloffStart: 7,
    minDamageScale: 0.25,
  },
};

export const DEFAULT_LOADOUT = ["rifle", "pistol", "knife"];

/** Resolve a client-sent loadout (keys only) into trusted profiles. */
export function resolveLoadout(input: unknown): WeaponProfile[] {
  const keys: string[] = [];
  if (Array.isArray(input)) {
    for (const item of input.slice(0, 3)) {
      const key =
        typeof item === "string"
          ? item
          : item && typeof item === "object" && typeof (item as { key?: unknown }).key === "string"
            ? (item as { key: string }).key
            : null;
      keys.push(key && WEAPON_PROFILES[key] ? key : "");
    }
  }
  return DEFAULT_LOADOUT.map((fallback, i) => {
    const key = keys[i];
    const profile = key ? WEAPON_PROFILES[key] : undefined;
    // Make sure each slot holds a weapon of the right category.
    if (profile && profile.slot === WEAPON_PROFILES[fallback].slot) return profile;
    return WEAPON_PROFILES[fallback];
  });
}

export function damageAtDistance(w: WeaponProfile, distance: number): number {
  const perPellet = w.damage / w.pellets;
  if (distance <= w.falloffStart) return perPellet;
  const t = Math.min(1, (distance - w.falloffStart) / Math.max(1, w.range - w.falloffStart));
  return perPellet * (1 - t * (1 - w.minDamageScale));
}
