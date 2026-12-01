"use client";

import { useEffect, useSyncExternalStore } from "react";
import { guestHeaders } from "@/lib/tabSession";

export interface Viewer {
  id: string;
  username: string;
  isGuest: boolean;
  level: number;
  xp: number;
  levelPct: number;
  xpIntoLevel: number;
  xpForNext: number;
  rating: number;
  rank: { name: string; color: string };
  kills: number;
  deaths: number;
  wins: number;
  losses: number;
  createdAt: string;
}

type ViewerState = { loading: boolean; viewer: Viewer | null };

let state: ViewerState = { loading: true, viewer: null };
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const SERVER_STATE: ViewerState = { loading: true, viewer: null };

function set(next: ViewerState) {
  state = next;
  listeners.forEach((l) => l());
}

/** Re-fetch who the player is (call after login / logout / a match). */
export function refreshViewer(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  inflight = fetch("/api/me", { headers: guestHeaders(), cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { viewer: null }))
    .then((d) => set({ loading: false, viewer: d.viewer ?? null }))
    .catch(() => set({ loading: false, viewer: null }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Shared, cached viewer (one request for the whole app). */
export function useViewer(): ViewerState & { refresh: () => Promise<void> } {
  const snap = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => SERVER_STATE,
  );
  useEffect(() => {
    if (state.loading && !inflight) refreshViewer();
  }, []);
  return { ...snap, refresh: refreshViewer };
}
