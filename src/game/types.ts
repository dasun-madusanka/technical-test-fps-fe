/** Shared gameplay config types (formerly in the retired ArenaGame.ts). */
export interface WeaponConfig {
  key: string;
  name: string;
  damage: number;
  fireRate: number; // rounds per minute
  magazineSize: number;
}

export interface WeaponInventory {
  primary: WeaponConfig;
  secondary: WeaponConfig;
  melee: WeaponConfig;
}

export interface GameSettings {
  mouseSens: number;
  keyForward: string;
  keyBackward: string;
  keyLeft: string;
  keyRight: string;
  keyJump: string;
  keyReload: string;
}

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSens: 0.7,
  keyForward: "KeyW",
  keyBackward: "KeyS",
  keyLeft: "KeyA",
  keyRight: "KeyD",
  keyJump: "Space",
  keyReload: "KeyR",
};
