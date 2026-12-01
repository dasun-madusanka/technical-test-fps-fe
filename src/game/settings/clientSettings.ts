"use client";

/**
 * Per-device player preferences (audio, graphics, HUD, aim feel).
 * Stored in localStorage so they work for guests too and apply instantly,
 * including while a match is running (subscribers are notified live).
 *
 * Key bindings + sensitivities live in the DB (/api/settings) for logged-in
 * users; guests fall back to the copy kept here.
 */

export type GraphicsQuality = "low" | "medium" | "high" | "ultra";
export type CrosshairStyle = "cross" | "dot" | "circle" | "tee";

export interface ClientSettings {
  // audio (0..1)
  masterVolume: number;
  weaponVolume: number;
  playerVolume: number; // footsteps, hits, jumps
  uiVolume: number; // announcer, hit markers, menus
  muteWhenUnfocused: boolean;

  // video
  fov: number;
  quality: GraphicsQuality;
  renderScale: number; // 0.5 .. 1.25
  shadows: boolean;
  showFps: boolean;
  showPing: boolean;
  screenShake: number; // 0..1
  viewBob: boolean;

  // aim
  adsMode: "hold" | "toggle";
  invertY: boolean;
  wheelSwitch: boolean; // mouse wheel / touchpad scroll switches weapons

  // crosshair
  crosshairStyle: CrosshairStyle;
  crosshairColor: string;
  crosshairSize: number; // px
  crosshairDynamic: boolean;
  hitMarkers: boolean;
  damageNumbers: boolean;

  // guest fallback for DB-backed settings
  mouseSens?: number;
  aimSens?: number;
  keyForward?: string;
  keyBackward?: string;
  keyLeft?: string;
  keyRight?: string;
  keyJump?: string;
  keyReload?: string;
}

export const DEFAULT_CLIENT_SETTINGS: ClientSettings = {
  masterVolume: 0.8,
  weaponVolume: 0.9,
  playerVolume: 0.85,
  uiVolume: 0.9,
  muteWhenUnfocused: true,

  fov: 80,
  quality: "high",
  renderScale: 1,
  shadows: true,
  showFps: false,
  showPing: true,
  screenShake: 0.7,
  viewBob: true,

  adsMode: "hold",
  invertY: false,
  wheelSwitch: true,

  crosshairStyle: "cross",
  crosshairColor: "#ffffff",
  crosshairSize: 22,
  crosshairDynamic: true,
  hitMarkers: true,
  damageNumbers: true,
};

const STORAGE_KEY = "arena.clientSettings.v1";
type Listener = (s: ClientSettings) => void;

let current: ClientSettings | null = null;
const listeners = new Set<Listener>();

function load(): ClientSettings {
  if (typeof window === "undefined") return { ...DEFAULT_CLIENT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_CLIENT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    /* private mode / corrupted value — fall back to defaults */
  }
  return { ...DEFAULT_CLIENT_SETTINGS };
}

export function getClientSettings(): ClientSettings {
  if (!current) current = load();
  return current;
}

export function updateClientSettings(patch: Partial<ClientSettings>) {
  current = { ...getClientSettings(), ...patch };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* ignore quota / private mode */
  }
  for (const l of listeners) l(current);
}

export function resetClientSettings(keys?: (keyof ClientSettings)[]) {
  if (!keys) {
    const { mouseSens, aimSens, keyForward, keyBackward, keyLeft, keyRight, keyJump, keyReload } =
      getClientSettings();
    updateClientSettings({
      ...DEFAULT_CLIENT_SETTINGS,
      mouseSens,
      aimSens,
      keyForward,
      keyBackward,
      keyLeft,
      keyRight,
      keyJump,
      keyReload,
    });
    return;
  }
  const patch: Partial<ClientSettings> = {};
  for (const k of keys) (patch as Record<string, unknown>)[k] = DEFAULT_CLIENT_SETTINGS[k];
  updateClientSettings(patch);
}

export function subscribeClientSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// keep multiple tabs in sync
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY) return;
    current = load();
    for (const l of listeners) l(current);
  });
}

export const QUALITY_PRESETS: Record<GraphicsQuality, { shadowMap: number; pixelRatioCap: number; antialias: boolean }> = {
  low: { shadowMap: 512, pixelRatioCap: 1, antialias: false },
  medium: { shadowMap: 1024, pixelRatioCap: 1.25, antialias: true },
  high: { shadowMap: 2048, pixelRatioCap: 1.75, antialias: true },
  ultra: { shadowMap: 4096, pixelRatioCap: 2, antialias: true },
};
