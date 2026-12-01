"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ControlSettings,
  GameMode,
  MultiplayerArena,
  MultiplayerState,
  createInitialMultiplayerState,
} from "@/game/MultiplayerArena";
import type { WeaponInventory } from "@/game/ArenaGame";
import { DEFAULT_SETTINGS } from "@/game/ArenaGame";
import { getGameSocket } from "@/lib/gameSocket";
import { fetchGameToken, getClientGuestToken, getClientTabId } from "@/lib/tabSession";
import { getClientSettings, updateClientSettings } from "@/game/settings/clientSettings";
import GameHUD from "./GameHUD";
import PauseMenu from "./PauseMenu";
import MatchResults from "./MatchResults";

const MODE_TITLE: Record<GameMode, string> = {
  arena: "PUBLIC ARENA",
  duel: "RANKED 1V1",
  private: "PRIVATE MATCH",
};

function reportUrl() {
  const params = new URLSearchParams();
  const guest = getClientGuestToken();
  const tab = getClientTabId();
  if (guest) params.set("guestToken", guest);
  if (tab) params.set("tabId", tab);
  const q = params.toString();
  return q ? `/api/matches/report?${q}` : "/api/matches/report";
}

export default function GameScreen({ mode, roomCode }: { mode: GameMode; roomCode?: string }) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<MultiplayerArena | null>(null);
  const [session, setSession] = useState(0);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [state, setState] = useState<MultiplayerState>(() => createInitialMultiplayerState(mode));
  const [controls, setControls] = useState<ControlSettings>({ ...DEFAULT_SETTINGS, aimSens: 0.65 });
  const [locked, setLocked] = useState(false);
  const [hasDeployed, setHasDeployed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportStatus, setReportStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const reportedRound = useRef<number>(-1);
  const liveStats = useRef({ kills: 0, deaths: 0, weapons: [] as { weaponKey: string; kills: number }[], reported: true });
  const isGuest = useRef(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---------------------------------------------------------- boot the game
  useEffect(() => {
    let cancelled = false;
    let instance: MultiplayerArena | null = null;
    reportedRound.current = -1;

    (async () => {
      try {
        const [tokenRes, invRes, setRes, meRes] = await Promise.all([
          fetchGameToken(),
          fetch("/api/loadout/inventory").catch(() => null),
          fetch("/api/settings").catch(() => null),
          fetch("/api/auth/me").catch(() => null),
        ]);
        if (!tokenRes.ok) {
          setError("Could not get a game session token. Please refresh.");
          return;
        }
        const { token, userId } = await tokenRes.json();
        const inventory: WeaponInventory | undefined = invRes?.ok ? await invRes.json() : undefined;
        const dbSettings = setRes?.ok ? await setRes.json() : {};
        const me = meRes?.ok ? await meRes.json().catch(() => null) : null;
        isGuest.current = !me?.user && !me?.id && !me?.username;

        const local = getClientSettings();
        const merged: ControlSettings = {
          ...DEFAULT_SETTINGS,
          aimSens: 0.65,
          ...dbSettings,
          // guests keep their tweaks locally
          ...(isGuest.current
            ? Object.fromEntries(
                (["mouseSens", "aimSens", "keyForward", "keyBackward", "keyLeft", "keyRight", "keyJump", "keyReload"] as const)
                  .filter((k) => local[k] !== undefined)
                  .map((k) => [k, local[k]]),
              )
            : {}),
        };
        if (cancelled || !canvasRef.current) return;

        setMyUserId(userId);
        setControls(merged);
        const socket = getGameSocket(token);
        instance = new MultiplayerArena(
          canvasRef.current,
          socket,
          (s) => !cancelled && setState(s),
          roomCode,
          inventory,
          merged,
          mode === "arena",
        );
        instance.setMyUserId(userId);
        setGame(instance);
      } catch (err) {
        console.error(err);
        if (!cancelled) setError("Could not connect to the game server.");
      }
    })();

    const onLock = () => {
      const isLocked = !!document.pointerLockElement && document.pointerLockElement === canvasRef.current;
      setLocked(isLocked);
      if (isLocked) setHasDeployed(true);
    };
    document.addEventListener("pointerlockchange", onLock);

    return () => {
      cancelled = true;
      document.removeEventListener("pointerlockchange", onLock);
      instance?.dispose();
      setGame(null);
    };
  }, [mode, roomCode, session]);

  // ---------------------------------------------------------- stats reporting
  const sendReport = useCallback(
    (payload: { won: boolean; kills: number; deaths: number; weapons: { weaponKey: string; kills: number }[] }, beacon = false) => {
      const body = JSON.stringify(payload);
      if (beacon && navigator.sendBeacon) {
        navigator.sendBeacon(reportUrl(), new Blob([body], { type: "application/json" }));
        return Promise.resolve();
      }
      return fetch(reportUrl(), { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).then(
        (r) => {
          if (!r.ok) throw new Error("report failed");
        },
      );
    },
    [],
  );

  // keep a live copy so we can report a partial match if the player leaves early
  useEffect(() => {
    if (state.connectionStatus !== "matched" || state.matchOver) return;
    liveStats.current = {
      kills: state.myKills,
      deaths: state.myDeaths,
      weapons: liveStats.current.weapons,
      reported: state.myKills === 0 && state.myDeaths === 0,
    };
  }, [state.myKills, state.myDeaths, state.connectionStatus, state.matchOver]);

  useEffect(() => {
    if (!state.matchOver || reportedRound.current === state.roundNumber) return;
    reportedRound.current = state.roundNumber;
    liveStats.current.reported = true;
    setReportStatus("saving");
    sendReport({ won: state.won, kills: state.myKills, deaths: state.myDeaths, weapons: state.weaponBreakdown })
      .then(() => setReportStatus("saved"))
      .catch(() => setReportStatus("error"));
  }, [state.matchOver, state.roundNumber, state.won, state.myKills, state.myDeaths, state.weaponBreakdown, sendReport]);

  // arena players drop in/out: save partial progress when leaving mid-round
  useEffect(() => {
    if (mode !== "arena") return;
    const flush = () => {
      const s = liveStats.current;
      if (s.reported || (s.kills === 0 && s.deaths === 0)) return;
      s.reported = true;
      sendReport({ won: false, kills: s.kills, deaths: s.deaths, weapons: [] }, true);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [mode, sendReport]);

  // ---------------------------------------------------------- controls persistence
  const onControlsChange = useCallback(
    (patch: { mouseSens?: number; aimSens?: number }) => {
      setControls((prev) => {
        const next = { ...prev, ...patch };
        game?.updateControls(patch);
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          if (isGuest.current) {
            updateClientSettings(patch);
            return;
          }
          fetch("/api/settings", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          }).then((r) => {
            if (r.status === 401) updateClientSettings(patch);
          });
        }, 400);
        return next;
      });
    },
    [game],
  );

  const restart = () => {
    setState(createInitialMultiplayerState(mode));
    setError(null);
    setReportStatus("idle");
    setSession((s) => s + 1);
  };

  const resume = () => {
    if (state.matchOver) return;
    game?.requestPointerLock();
  };
  const leave = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    router.push("/");
  };

  const status = state.connectionStatus;
  const inMatch = status === "matched";
  const showDeploy = inMatch && !locked && !hasDeployed && !state.matchOver;
  const showPause = inMatch && !locked && hasDeployed && !state.matchOver;
  const bindings = [
    { label: "Forward", key: controls.keyForward },
    { label: "Back", key: controls.keyBackward },
    { label: "Left", key: controls.keyLeft },
    { label: "Right", key: controls.keyRight },
    { label: "Jump", key: controls.keyJump },
    { label: "Reload", key: controls.keyReload },
  ];

  return (
    <main className="fixed inset-0 overflow-hidden bg-black select-none">
      <canvas ref={canvasRef} className="block w-full h-full cursor-crosshair" onClick={() => inMatch && !locked && resume()} />

      <GameHUD state={state} game={game} />

      {/* -------- deploy screen -------- */}
      {showDeploy && (
        <div className="absolute inset-0 z-40 menu-overlay flex items-center justify-center p-4" onClick={resume}>
          <div className="text-center max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 hud-tag hud-font text-xs tracking-[0.3em] text-[#ffc02e] mb-4">
              <span className="w-2 h-2 bg-emerald-400 animate-ping rounded-full" /> LIVE · {MODE_TITLE[mode]}
            </div>
            <h1 className="hud-announce-title text-white" style={{ animation: "none", fontSize: "clamp(40px,7vw,80px)" }}>
              POXEL ARENA
            </h1>
            <p className="text-white/70 text-sm mt-3 mb-7">
              {mode === "arena"
                ? `Drop-in free-for-all. First to ${state.scoreLimit} kills or most kills in 5 minutes wins the round.`
                : `First to ${state.scoreLimit} kills wins. Good luck.`}
            </p>
            <button className="menu-btn menu-btn-primary !text-center w-full max-w-xs text-lg" onClick={resume}>
              CLICK TO DEPLOY
            </button>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-7 text-left font-mono text-[11px] text-white/60">
              {[
                ["WASD", "Move"],
                ["SHIFT", "Sprint"],
                ["SPACE", "Jump"],
                ["L-CLICK", "Fire"],
                ["R-CLICK", "Aim"],
                ["R", "Reload"],
                ["1-3 / WHEEL", "Weapons"],
                ["TAB · ESC", "Score · Menu"],
              ].map(([k, v]) => (
                <div key={k} className="bg-white/5 px-2 py-1.5 border-l-2 border-[#ffc02e]">
                  <span className="text-[#ffc02e] font-bold">{k}</span> {v}
                </div>
              ))}
            </div>
            <Link
              href="/"
              onClick={(e) => e.stopPropagation()}
              className="inline-block mt-6 text-white/50 hover:text-white font-mono text-xs underline underline-offset-4"
            >
              ← Back to main menu
            </Link>
          </div>
        </div>
      )}

      {showPause && (
        <PauseMenu
          title={MODE_TITLE[mode]}
          subtitle={state.isDead ? `Respawning in ${state.respawnCountdown}s` : undefined}
          mouseSens={controls.mouseSens}
          aimSens={controls.aimSens ?? 0.65}
          bindings={bindings}
          onControlsChange={onControlsChange}
          onResume={resume}
          onLeave={leave}
        />
      )}

      {/* -------- match results -------- */}
      {state.matchOver && (
        <MatchResults
          state={state}
          myUserId={myUserId}
          mode={mode}
          reportStatus={reportStatus}
          onPlayAgain={mode === "duel" ? restart : undefined}
          onLeave={leave}
        />
      )}

      {/* -------- connection states -------- */}
      {!error && !inMatch && !state.matchOver && status !== "error" && (
        <div className="absolute inset-0 z-40 menu-overlay flex flex-col items-center justify-center text-center px-6">
          <div className="w-14 h-14 border-4 border-white/15 border-t-[#ffc02e] rounded-full animate-spin mb-6" />
          <h1 className="hud-font text-3xl tracking-[0.2em] text-white">
            {status === "connecting" && "CONNECTING"}
            {status === "queued" && (mode === "duel" ? "SEARCHING FOR OPPONENT" : mode === "private" ? "WAITING FOR HOST" : "JOINING ARENA")}
            {status === "reconnecting" && "RECONNECTING"}
            {status === "disconnected" && "DISCONNECTED"}
          </h1>
          <p className="text-white/50 font-mono text-xs mt-3 max-w-sm">
            {status === "queued" && mode === "duel"
              ? "You'll be matched with the next player who queues."
              : status === "reconnecting"
                ? "Lost connection to the game server — trying again…"
                : "Establishing a secure connection to the game server…"}
          </p>
          <Link href="/" className="mt-8 menu-btn !text-center border border-white/15">
            Cancel
          </Link>
        </div>
      )}

      {(error || status === "error") && (
        <div className="absolute inset-0 z-50 menu-overlay flex flex-col items-center justify-center text-center px-6">
          <div className="hud-font text-red-400 text-2xl tracking-[0.2em] mb-2">CONNECTION PROBLEM</div>
          <p className="text-white/70 font-mono text-sm mb-6 max-w-md">
            {error || state.errorMessage || "Could not reach the game server."}
          </p>
          <div className="flex gap-3">
            <button className="menu-btn menu-btn-primary" onClick={restart}>
              Retry
            </button>
            <Link href="/" className="menu-btn border border-white/15">
              Main menu
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
