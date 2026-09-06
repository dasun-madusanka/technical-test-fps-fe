"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MultiplayerArena, MultiplayerState } from "@/game/MultiplayerArena";
import PublicArenaHUD from "@/app/components/PublicArenaHUD";
import { GameSettings, WeaponInventory } from "@/game/ArenaGame";
import { getGameSocket } from "@/lib/gameSocket";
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

export default function ArenaPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MultiplayerArena | null>(null);
  const [state, setState] = useState<MultiplayerState>(initialState);
  const [inventory, setInventory] = useState<WeaponInventory | null>(null);
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function setup() {
      try {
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
          (s) => {
            if (!cancelled) setState(s);
          },
          undefined,
          loadedInv ?? undefined,
          loadedSet ?? undefined,
          true, // isPublicArena = true (auto-joins public 8-player arena)
        );
        game.setMyUserId(userId);
        gameRef.current = game;
      } catch (err) {
        if (!cancelled) setError("Could not connect to multiplayer arena.");
      }
    }

    setup();

    const handlePointerLockChange = () => {
      setIsPlaying(document.pointerLockElement === canvasRef.current);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Digit1") setActiveSlot(0);
      if (e.code === "Digit2") setActiveSlot(1);
      if (e.code === "Digit3") setActiveSlot(2);
    };

    document.addEventListener("pointerlockchange", handlePointerLockChange);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      cancelled = true;
      document.removeEventListener("pointerlockchange", handlePointerLockChange);
      window.removeEventListener("keydown", handleKeyDown);
      gameRef.current?.dispose();
      gameRef.current = null;
    };
  }, []);

  const lastReported = useRef({ kills: 0, deaths: 0 });

  useEffect(() => {
    const deltaKills = state.myKills - lastReported.current.kills;
    const deltaDeaths = state.myDeaths - lastReported.current.deaths;

    if (deltaKills > 0 || deltaDeaths > 0) {
      lastReported.current = { kills: state.myKills, deaths: state.myDeaths };
      const guestToken = getClientGuestToken();
      fetch("/api/matches/report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(guestToken ? { "x-guest-token": guestToken } : {}),
        },
        body: JSON.stringify({
          won: false,
          kills: deltaKills,
          deaths: deltaDeaths,
          weapons: state.weaponBreakdown,
        }),
      }).catch(() => {});
    }
  }, [state.myKills, state.myDeaths, state.weaponBreakdown]);

  const handleStartPlay = () => {
    canvasRef.current?.requestPointerLock();
  };

  const currentWeapon =
    inventory && activeSlot === 0
      ? inventory.primary.name
      : inventory && activeSlot === 1
      ? inventory.secondary.name
      : inventory && activeSlot === 2
      ? inventory.melee.name
      : "Assault Rifle";

  return (
    <main className="fixed inset-0 overflow-hidden bg-black select-none">
      <canvas
        ref={canvasRef}
        className="block cursor-crosshair"
        style={{ width: "100%", height: "100%" }}
        onClick={handleStartPlay}
      />

      {/* Public Arena HUD with live 8-player FFA Scoreboard */}
      <PublicArenaHUD
        state={state}
        weaponName={currentWeapon}
        weaponSlot={activeSlot}
      />

      {/* Drop-in Play Overlay (when pointer is unlocked) */}
      {!isPlaying && (
        <div
          onClick={handleStartPlay}
          className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm cursor-pointer"
        >
          <div className="text-center px-6 max-w-lg">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/30 text-cyan-400 font-mono text-xs mb-4">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              LIVE 8-PLAYER PUBLIC ARENA (FFA)
            </div>

            <h1 className="text-5xl md:text-6xl font-black text-white italic tracking-wide mb-3">
              POXEL ARENA
            </h1>

            <p className="text-slate-300 text-sm mb-6 leading-relaxed">
              Instant drop-in public multiplayer match. Eliminate opponents,
              survive tactical street gunfights, and top the leaderboard.
            </p>

            <button
              onClick={handleStartPlay}
              className="w-full max-w-xs py-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-black text-lg tracking-wider transition-all shadow-[0_0_25px_rgba(34,211,238,0.4)] hover:scale-105 active:scale-95 mb-6"
            >
              CLICK TO PLAY NOW
            </button>

            <div className="grid grid-cols-2 gap-3 text-left font-mono text-xs text-slate-400 bg-white/5 border border-white/10 p-3 rounded-xl mb-6">
              <div>
                <span className="text-cyan-400 font-bold">WASD</span> : Move
              </div>
              <div>
                <span className="text-cyan-400 font-bold">MOUSE</span> : Aim & Look
              </div>
              <div>
                <span className="text-cyan-400 font-bold">LEFT CLICK</span> : Fire
              </div>
              <div>
                <span className="text-cyan-400 font-bold">R</span> : Reload
              </div>
              <div>
                <span className="text-cyan-400 font-bold">SPACE</span> : Jump
              </div>
              <div>
                <span className="text-cyan-400 font-bold">1 / 2 / 3</span> : Switch Gun
              </div>
            </div>

            <Link
              href="/"
              onClick={(e) => e.stopPropagation()}
              className="text-slate-400 hover:text-white font-mono text-xs underline underline-offset-4"
            >
              ← Back to Main Menu
            </Link>
          </div>
        </div>
      )}

      {error && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-red-950/80 border border-red-500/50 text-red-200 px-4 py-2 rounded-lg font-mono text-xs shadow-xl">
          {error}
        </div>
      )}
    </main>
  );
}
