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
  roundTimeRemaining: 300,
  matchResults: null,
};

export default function ArenaPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MultiplayerArena | null>(null);
  const [roundSessionKey, setRoundSessionKey] = useState(0);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [state, setState] = useState<MultiplayerState>(initialState);
  const [inventory, setInventory] = useState<WeaponInventory | null>(null);
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState(0);

  const lastReported = useRef({ kills: 0, deaths: 0 });
  const matchReportedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    // Reset session-level tracking
    setState(initialState);
    lastReported.current = { kills: 0, deaths: 0 };
    matchReportedRef.current = false;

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

        setMyUserId(userId);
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
  }, [roundSessionKey]);

  // Real-time incremental match stat reports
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

  // Final match report when the 5-minute round completes
  useEffect(() => {
    if (state.matchOver && !matchReportedRef.current) {
      matchReportedRef.current = true;
      const guestToken = getClientGuestToken();
      fetch("/api/matches/report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(guestToken ? { "x-guest-token": guestToken } : {}),
        },
        body: JSON.stringify({
          won: state.won,
          kills: 0,
          deaths: 0,
          weapons: state.weaponBreakdown,
        }),
      }).catch(() => {});
    }
  }, [state.matchOver, state.won, state.weaponBreakdown]);

  const handleStartPlay = () => {
    if (state.matchOver) return;
    canvasRef.current?.requestPointerLock();
  };

  const handlePlayAgain = () => {
    setRoundSessionKey((k) => k + 1);
  };

  const currentWeapon =
    inventory && activeSlot === 0
      ? inventory.primary.name
      : inventory && activeSlot === 1
      ? inventory.secondary.name
      : inventory && activeSlot === 2
      ? inventory.melee.name
      : "Assault Rifle";

  const finalResults =
    state.matchResults?.results && state.matchResults.results.length > 0
      ? state.matchResults.results
      : state.leaderboard.map((p, idx) => ({
          userId: p.id,
          username: p.username,
          kills: p.kills,
          deaths: p.deaths,
          won: idx === 0,
          rank: idx + 1,
          weapons: [],
        }));

  const winnerName =
    state.matchResults?.winnerUsername ||
    state.arenaWinner ||
    finalResults.find((r) => r.won)?.username ||
    finalResults[0]?.username ||
    "Player";

  const winnerKills =
    finalResults.find((r) => r.won)?.kills ?? finalResults[0]?.kills ?? 0;

  return (
    <main className="fixed inset-0 overflow-hidden bg-black select-none">
      <canvas
        ref={canvasRef}
        className="block cursor-crosshair"
        style={{ width: "100%", height: "100%" }}
        onClick={handleStartPlay}
      />

      {/* Public Arena HUD with live 8-player FFA Scoreboard and 5-min Round Timer */}
      <PublicArenaHUD
        state={state}
        weaponName={currentWeapon}
        weaponSlot={activeSlot}
      />

      {/* Match Results Screen (When round time limit expires or match finishes) */}
      {state.matchOver && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
          <div className="max-w-xl w-full bg-slate-950/90 border border-white/15 rounded-2xl p-6 md:p-8 shadow-[0_0_50px_rgba(0,0,0,0.8)] flex flex-col items-center text-center font-mono animate-in fade-in zoom-in-95 duration-200">
            {/* Victory / Round Complete Header */}
            {state.won ? (
              <div className="mb-2">
                <h2 className="text-4xl md:text-5xl font-black italic tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-200 animate-pulse">
                  VICTORY!
                </h2>
                <p className="text-amber-400 text-xs font-bold tracking-widest uppercase mt-1">
                  You crowned the arena leaderboard!
                </p>
              </div>
            ) : (
              <div className="mb-2">
                <h2 className="text-4xl md:text-5xl font-black italic tracking-wider text-slate-100">
                  MATCH ENDED
                </h2>
                <p className="text-cyan-400 text-xs font-bold tracking-widest uppercase mt-1">
                  5:00 Round Time Limit Expired
                </p>
              </div>
            )}

            {/* Winner Badge */}
            <div className="w-full bg-amber-500/10 border border-amber-500/30 rounded-xl py-2.5 px-4 my-4 flex items-center justify-center gap-2 text-amber-300 text-sm font-bold">
              <span>👑</span>
              <span>
                WINNER: <strong className="text-white">{winnerName}</strong> ({winnerKills} kills)
              </span>
            </div>

            {/* FFA Final Standings Table */}
            <div className="w-full bg-white/5 border border-white/10 rounded-xl p-3.5 mb-5 text-left">
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-400 uppercase tracking-wider pb-2 border-b border-white/10 mb-2">
                <span>Rank & Player</span>
                <span>K / D (Ratio)</span>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {finalResults.map((r, i) => {
                  const isMe = r.userId === myUserId || r.username.includes("(You)");
                  const kd = (r.deaths > 0 ? r.kills / r.deaths : r.kills).toFixed(1);
                  return (
                    <div
                      key={r.userId || i}
                      className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs transition ${
                        isMe
                          ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-bold"
                          : "text-slate-300 bg-black/40 hover:bg-white/5"
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate max-w-[180px]">
                        <span className="text-slate-500 w-4 text-right text-[11px]">
                          #{r.rank || i + 1}
                        </span>
                        {r.won && <span className="text-amber-400 text-xs">👑</span>}
                        <span className="truncate">{r.username}</span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="text-white font-bold">{r.kills}K</span>
                        <span className="text-slate-500">{r.deaths}D</span>
                        <span className="text-cyan-400 text-[10px]">({kd})</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Personal Performance Summary */}
            <div className="grid grid-cols-3 gap-2.5 w-full mb-6">
              <div className="bg-white/5 border border-white/10 p-2.5 rounded-xl">
                <div className="text-[10px] text-slate-400 uppercase tracking-wider">Your Kills</div>
                <div className="text-2xl font-black text-cyan-400">{state.myKills}</div>
              </div>
              <div className="bg-white/5 border border-white/10 p-2.5 rounded-xl">
                <div className="text-[10px] text-slate-400 uppercase tracking-wider">Your Deaths</div>
                <div className="text-2xl font-black text-red-400">{state.myDeaths}</div>
              </div>
              <div className="bg-white/5 border border-white/10 p-2.5 rounded-xl">
                <div className="text-[10px] text-slate-400 uppercase tracking-wider">K/D Ratio</div>
                <div className="text-2xl font-black text-amber-400">
                  {state.myDeaths > 0
                    ? (state.myKills / state.myDeaths).toFixed(2)
                    : state.myKills.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3 w-full justify-center">
              <button
                onClick={handlePlayAgain}
                className="flex-1 py-3.5 px-6 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-black text-sm tracking-wider transition-all shadow-[0_0_20px_rgba(34,211,238,0.35)] hover:scale-[1.02] active:scale-98 cursor-pointer"
              >
                PLAY AGAIN
              </button>
              <Link
                href="/"
                className="py-3.5 px-6 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-sm tracking-wider transition-all border border-white/15 hover:scale-[1.02] active:scale-98 text-center flex items-center justify-center cursor-pointer"
              >
                MAIN MENU
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Drop-in Play Overlay (when pointer is unlocked and match is ongoing) */}
      {!isPlaying && !state.matchOver && (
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
