/**
 * Client copy of the server-authoritative weapon table
 * (technical-test-fps-server/src/weapons.ts). Gameplay numbers MUST match the
 * server; the extra "feel" fields (recoil, spread, zoom) are client-only.
 */
import type { WeaponConfig, WeaponInventory } from "@/game/types";

export interface WeaponProfile {
  key: string;
  name: string;
  slot: "primary" | "secondary" | "melee";
  damage: number;
  fireRate: number;
  magazineSize: number;
  reloadMs: number;
  range: number;
  headshotMultiplier: number;
  pellets: number;
  automatic: boolean;
  // feel
  hipSpread: number; // radians
  adsSpread: number;
  moveSpreadBonus: number;
  pelletSpread: number;
  recoilPitch: number; // camera kick in radians
  recoilYaw: number;
  adsFov: number; // degrees
  viewKick: number; // weapon model kick
  shake: number;
}

export const WEAPON_PROFILES: Record<string, WeaponProfile> = {
  rifle: {
    key: "rifle",
    name: "Assault Rifle",
    slot: "primary",
    damage: 20,
    fireRate: 750,
    magazineSize: 30,
    reloadMs: 1600,
    range: 90,
    headshotMultiplier: 1.8,
    pellets: 1,
    automatic: true,
    hipSpread: 0.022,
    adsSpread: 0.004,
    moveSpreadBonus: 0.02,
    pelletSpread: 0,
    recoilPitch: 0.011,
    recoilYaw: 0.006,
    adsFov: 52,
    viewKick: 0.045,
    shake: 0.05,
  },
  sniper: {
    key: "sniper",
    name: "Sniper Rifle",
    slot: "primary",
    damage: 90,
    fireRate: 60,
    magazineSize: 5,
    reloadMs: 2200,
    range: 150,
    headshotMultiplier: 2.5,
    pellets: 1,
    automatic: false,
    hipSpread: 0.06,
    adsSpread: 0.0,
    moveSpreadBonus: 0.05,
    pelletSpread: 0,
    recoilPitch: 0.06,
    recoilYaw: 0.01,
    adsFov: 24,
    viewKick: 0.14,
    shake: 0.25,
  },
  pistol: {
    key: "pistol",
    name: "Combat Pistol",
    slot: "secondary",
    damage: 25,
    fireRate: 400,
    magazineSize: 12,
    reloadMs: 1200,
    range: 60,
    headshotMultiplier: 2,
    pellets: 1,
    automatic: false,
    hipSpread: 0.014,
    adsSpread: 0.004,
    moveSpreadBonus: 0.012,
    pelletSpread: 0,
    recoilPitch: 0.022,
    recoilYaw: 0.006,
    adsFov: 60,
    viewKick: 0.06,
    shake: 0.08,
  },
  knife: {
    key: "knife",
    name: "Shotgun",
    slot: "melee",
    damage: 96,
    fireRate: 75,
    magazineSize: 6,
    reloadMs: 2000,
    range: 28,
    headshotMultiplier: 1.5,
    pellets: 8,
    automatic: false,
    hipSpread: 0.01,
    adsSpread: 0.0,
    moveSpreadBonus: 0.01,
    pelletSpread: 0.075,
    recoilPitch: 0.05,
    recoilYaw: 0.012,
    adsFov: 64,
    viewKick: 0.16,
    shake: 0.22,
  },
};

export function getWeaponProfile(key: string | undefined): WeaponProfile {
  return (key && WEAPON_PROFILES[key]) || WEAPON_PROFILES.rifle;
}

/** Normalise whatever /api/loadout/inventory returned into trusted profiles. */
export function inventoryToProfiles(inv?: Partial<WeaponInventory> | null): WeaponProfile[] {
  const pick = (w: WeaponConfig | undefined, fallback: string, slot: WeaponProfile["slot"]) => {
    const p = w?.key ? WEAPON_PROFILES[w.key] : undefined;
    return p && p.slot === slot ? p : WEAPON_PROFILES[fallback];
  };
  return [
    pick(inv?.primary, "rifle", "primary"),
    pick(inv?.secondary, "pistol", "secondary"),
    pick(inv?.melee, "knife", "melee"),
  ];
}

export const WEAPON_SHORT: Record<string, string> = {
  rifle: "AR",
  sniper: "SR",
  pistol: "PST",
  knife: "SG",
};
