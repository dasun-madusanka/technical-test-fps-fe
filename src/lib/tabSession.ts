"use client";

/**
 * Returns a unique session tab ID stored in sessionStorage.
 * This guarantees that multiple browser tabs/windows (even in the same browser session)
 * receive distinct player sessions on the game server, preventing position conflicts.
 */
export function getClientTabId(): string {
  if (typeof window === "undefined") return "";
  let tabId = sessionStorage.getItem("xa_tab_id");
  if (!tabId) {
    tabId = "t_" + Math.random().toString(36).substring(2, 9);
    sessionStorage.setItem("xa_tab_id", tabId);
  }
  return tabId;
}

export function getClientGuestToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("xa_guest_token");
}

export function setClientGuestToken(token: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem("xa_guest_token", token);
}

/**
 * Robust fetch wrapper for /api/game-token that passes the per-tab identifier
 * and per-tab guest token, ensuring multiplayer test tabs do not collide or teleport.
 */
export async function fetchGameToken(): Promise<{
  ok: boolean;
  json: () => Promise<{
    token: string;
    userId: string;
    username: string;
    isGuest: boolean;
    guestToken?: string;
  }>;
}> {
  const tabId = getClientTabId();
  const guestToken = getClientGuestToken();

  const params = new URLSearchParams();
  if (tabId) params.set("tabId", tabId);
  if (guestToken) params.set("guestToken", guestToken);
  const queryString = params.toString();
  const url = queryString ? "/api/game-token?" + queryString : "/api/game-token";
  const res = await fetch(url);
  if (!res.ok) {
    return {
      ok: false,
      json: async () => res.json(),
    };
  }

  const data = await res.json();
  if (data.guestToken) {
    setClientGuestToken(data.guestToken);
  }

  return {
    ok: true,
    json: async () => data,
  };
}
