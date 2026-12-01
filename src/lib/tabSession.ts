"use client";

/**
 * Player identity on this device.
 *
 * - The *device guest token* lives in localStorage, so the same browser keeps
 *   the same guest player (and their match history) across tabs and restarts.
 *   It is converted into a real account when the player signs up.
 * - The *tab id* lives in sessionStorage and only keeps two open tabs from
 *   colliding on the game server (each tab is its own socket seat).
 */

const GUEST_KEY = "vf_guest_token";
const LEGACY_GUEST_KEY = "xa_guest_token"; // old per-tab storage
const TAB_KEY = "xa_tab_id";

function safeGet(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(storage: Storage | undefined, key: string, value: string | null) {
  try {
    if (value === null) storage?.removeItem(key);
    else storage?.setItem(key, value);
  } catch {
    /* private mode / storage disabled */
  }
}

export function getClientTabId(): string {
  if (typeof window === "undefined") return "";
  let tabId = safeGet(window.sessionStorage, TAB_KEY);
  if (!tabId) {
    tabId = "t_" + Math.random().toString(36).substring(2, 9);
    safeSet(window.sessionStorage, TAB_KEY, tabId);
  }
  return tabId;
}

export function getClientGuestToken(): string | null {
  if (typeof window === "undefined") return null;
  let token = safeGet(window.localStorage, GUEST_KEY);
  if (!token) {
    // migrate the old per-tab guest so its history isn't lost
    const legacy = safeGet(window.sessionStorage, LEGACY_GUEST_KEY);
    if (legacy) {
      safeSet(window.localStorage, GUEST_KEY, legacy);
      safeSet(window.sessionStorage, LEGACY_GUEST_KEY, null);
      token = legacy;
    }
  }
  return token;
}

export function setClientGuestToken(token: string) {
  if (typeof window === "undefined") return;
  safeSet(window.localStorage, GUEST_KEY, token);
}

/** Forget the device guest (after it was turned into / merged with an account). */
export function clearClientGuestToken() {
  if (typeof window === "undefined") return;
  safeSet(window.localStorage, GUEST_KEY, null);
  safeSet(window.sessionStorage, LEGACY_GUEST_KEY, null);
}

/** Headers that identify this device's guest to API routes. */
export function guestHeaders(): Record<string, string> {
  const token = getClientGuestToken();
  return token ? { "x-guest-token": token } : {};
}

export async function fetchGameToken(): Promise<{
  ok: boolean;
  json: () => Promise<{
    token: string;
    userId: string;
    accountId: string;
    username: string;
    isGuest: boolean;
    guestToken?: string;
  }>;
}> {
  const tabId = getClientTabId();
  const params = new URLSearchParams();
  if (tabId) params.set("tabId", tabId);
  const res = await fetch(`/api/game-token?${params.toString()}`, { headers: guestHeaders(), cache: "no-store" });
  if (!res.ok) return { ok: false, json: async () => res.json() };

  const data = await res.json();
  if (data.guestToken) setClientGuestToken(data.guestToken);
  return { ok: true, json: async () => data };
}
