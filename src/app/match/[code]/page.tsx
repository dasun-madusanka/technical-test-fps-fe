"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { MultiplayerArena, MultiplayerState } from "@/game/MultiplayerArena";
import { GameSettings, WeaponInventory } from "@/game/ArenaGame";
import { getGameSocket, disconnectGameSocket } from "@/lib/gameSocket";
import { fetchGameToken, getClientGuestToken } from "@/lib/tabSession";

const initialState: MultiplayerState = {
  connectionStatus: "connecting",
  myHealth: 100,
  myAmmo: 30,
  isReloading: false,
  myKills: 0,
  myDeaths: 0,
  opponentUsername: "",
  opponentHealth: 100,
  opponentKills: 0,
  isDead: false,
  respawnCountdown: 0,
  killFeed: [],
  matchOver: false,
  won: false,
  weaponBreakdown: [],
  leaderboard: [],
  arenaWinner: null,
};

export default function MatchPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MultiplayerArena | null>(null);
  const [state, setState] = useState<MultiplayerState>(initialState);
  const [error, setError] = useState("");
  const [inventory, setInventory] = useState<WeaponInventory | null>(null);
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [reportStatus, setReportStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const hasReported = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function setup() {
      const [tokenRes, invRes, setRes] = await Promise.all([
        fetchGameToken(),
        fetch("/api/loadout/inventory"),
        fetch("/api/settings"),
      ]);

      if (!tokenRes.ok) {
        setError("Failed to acquire session token.");
        return;
      }
      const { token, userId } = await tokenRes.json();
      const loadedInv = invRes.ok ? await invRes.json() : null;
      const loadedSet = setRes.ok ? await setRes.json() : null;

      if (cancelled || !canvasRef.current) return;

      setInventory(loadedInv);
      setSettings(loadedSet);

      const socket = getGameSocket(token);
      const game = new MultiplayerArena(
        canvasRef.current,
        socket,
        setState,
        params.code,
        loadedInv ?? undefined,
        loadedSet ?? undefined
      );
      game.setMyUserId(userId);
      gameRef.current = game;
    }

    setup();

    return () => {
      cancelled = true;
      gameRef.current?.dispose();
      gameRef.current = null;
    };
  }, [params.code]);

  useEffect(() => {
    if (state.matchOver && !hasReported.current) {
      hasReported.current = true;
      setReportStatus("saving");

      const guestToken = getClientGuestToken();
      fetch("/api/matches/report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(guestToken ? { "x-guest-token": guestToken } : {}),
        },
        body: JSON.stringify({
          won: state.won,
          kills: state.myKills,
          deaths: state.myDeaths,
          weapons: state.weaponBreakdown,
        }),
      })
        .then((res) => {
          if (!res.ok) throw new Error("failed");
          setReportStatus("saved");
        })
        .catch(() => setReportStatus("error"));
    }
  }, [state.matchOver, state.won, state.myKills, state.myDeaths, state.weaponBreakdown]);

  return (
   <main className="fixed inset-0 overflow-hidden bg-black">
      <canvas ref={canvasRef} className="block" style={{ width: "100%", height: "100%" }} />

      {state.connectionStatus === "matched" && !state.matchOver && (
        <>
          <div className="crosshair" />
          <div className="absolute bottom-6 left-6 z-10 font-mono text-sm text-slate-200 space-y-2 w-56">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-400">HEALTH</span>
                <span>{state.myHealth}</span>
              </div>
              <div className="h-2 bg-slate-800 rounded overflow-hidden">
                <div
                  className="h-full bg-red-500 transition-all"
                  style={{ width: `${state.myHealth}%` }}
                />
              </div>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">AMMO</span>
              <span className={state.isReloading ? "text-yellow-400" : ""}>
                {state.isReloading ? "RELOADING..." : state.myAmmo}
              </span>
            </div>
          </div>

          <div className="absolute top-4 right-4 z-10 font-mono text-sm bg-black/50 border border-white/30/30 rounded-lg px-4 py-2 text-slate-200">
            <div className="flex justify-between gap-6">
              <span className="text-white">You</span>
              <span>{state.myKills}</span>
            </div>
            <div className="flex justify-between gap-6">
              <span className="text-[#c9c9cf]">{state.opponentUsername || "Opponent"}</span>
              <span>{state.opponentKills}</span>
            </div>
          </div>

          <div className="absolute top-4 left-4 z-10 font-mono text-xs text-slate-300 space-y-1">
            {state.killFeed.map((msg, i) => (
              <div key={i} className="bg-black/40 px-2 py-1 rounded">
                {msg}
              </div>
            ))}
          </div>

          {state.isDead && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/60">
              <div className="text-red-500 text-4xl font-bold mb-3">ELIMINATED</div>
              <div className="text-slate-300 font-mono">
                Respawning in {state.respawnCountdown}...
              </div>
            </div>
          )}
        </>
      )}

      {state.matchOver && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80">
          <div className={`text-5xl font-bold mb-4 ${state.won ? "text-white" : "text-red-500"}`}>
            {state.won ? "VICTORY" : "DEFEAT"}
          </div>
          <div className="text-3xl font-mono text-slate-200 mb-6">
            {state.myKills} - {state.opponentKills}
          </div>

          <div className="text-slate-500 font-mono text-sm mb-6">
            {reportStatus === "saving" && "Saving match result..."}
            {reportStatus === "saved" && "Stats updated."}
            {reportStatus === "error" && "Could not save stats (are you logged in?)"}
          </div>

          <button
            onClick={() => {
              disconnectGameSocket();
              router.push("/");
            }}
            className="px-6 py-2.5 rounded-lg bg-white text-black hover:bg-cyan-400 text-slate-950 font-bold transition"
          >
            RETURN HOME
          </button>
        </div>
      )}

      {(state.connectionStatus === "connecting" || state.connectionStatus === "queued") &&
        !state.matchOver && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 text-center px-6">
            <h1 className="text-2xl font-bold text-white mb-3">
              {state.connectionStatus === "connecting" ? "CONNECTING..." : "WAITING FOR HOST TO START..."}
            </h1>
            <p className="text-slate-500 font-mono text-sm">
              The match will begin once the host clicks Start.
            </p>
          </div>
        )}

      {(error || state.connectionStatus === "error" || state.connectionStatus === "disconnected") && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 text-center px-6">
          <p className="text-red-400 font-mono mb-4">{error || "Connection to game server lost."}</p>
          <Link href="/" className="text-white hover:underline">
            ← Back to home
          </Link>
        </div>
      )}
    </main>
  );
}