// AUTO-COPIED from technical-test-fps-server/src/types.ts — offline Bot Training runs
// the real server rules in the browser. Keep in sync when the server changes.
import type { WeaponProfile } from "./weapons";

export interface PositionSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface PlayerState {
  id: string;
  socketId: string;
  username: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  health: number;
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  alive: boolean;
  connected: boolean;
  lastShotTime: number;
  lastMoveTime: number;
  lastDamageTime: number;
  spawnProtectedUntil: number;
  respawnAt: number;
  inventory: WeaponProfile[]; // [primary, secondary, melee]
  ammoPerWeapon: number[];
  currentSlot: number;
  reloadingSlot: number; // -1 when not reloading
  reloadEndsAt: number;
  weaponKills: number[];
  streak: number;
  bestStreak: number;
  multiKillCount: number;
  lastKillTime: number;
  rttMs: number;
  history: PositionSample[];
}

export type ColliderShape =
  | {
      type: "circle";
      x: number;
      z: number;
      radius: number;
      height?: number;
    }
  | {
      type: "box";
      x: number;
      z: number;
      halfWidth: number;
      halfDepth: number;
      rotationY: number;
      height?: number;
    };

export type Obstacle = ColliderShape;
