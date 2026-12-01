"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ControlSettings,
  GameMode,
  MultiplayerArena,
  MultiplayerState,
  createInitialMultiplayerState,
} from "@/game/MultiplayerArena";
import type { WeaponInventory } from "@/game/types";
import { DEFAULT_SETTINGS } from "@/game/types";
import { getGameSocket } from "@/lib/gameSocket";
import { fetchGameToken, getClientGuestToken, getClientTabId, guestHeaders } from "@/lib/tabSession";
import { getClientSettings, updateClientSettings } from "@/game/settings/clientSettings";
import { LocalGameSocket, PracticeOptions, DEFAULT_PRACTICE } from "@/game/practice/LocalGameServer";
import { GAME_NAME } from "@/lib/brand";
import { refreshViewer } from "@/app/components/ui/useViewer";
import { Logo } from "@/app/components/Navbar";
import GameHUD from "./GameHUD";
import PauseMenu from "./PauseMenu";
import MatchResults, { MatchReward } from "./MatchResults";

export const MODE_TITLE: Record<GameMode, string> = {
  arena: "PUBLIC ARENA",
  duel: "RANKED 1V1",
  private: "PRIVATE MATCH",
  practice: "BOT TRAINING",
};

const CONTROL_KEYS = ["mouseSens", "aimSens", "keyForward", "keyBackward", "keyLeft", "keyRight", "keyJump", "keyReload"] as const;

function reportUrl() {
  // query params (not headers) so navigator.sendBeacon can identify the guest too
  const params = new URLSearchParams();
  const guest = getClientGuestToken();
  const tab = getClientTabId();
  if (guest) params.set("guestToken", guest);
  if (tab) params.set("tabId", tab);
  return `/api/matches/report?${params.toString()}`;
}

type ReportPayload = {
  mode: GameMode;
  won: boolean;
  kills: number;
  deaths: number;
  headshots?: number;
  bestStreak?: number;
  damage?: number;
  placement?: number;
  partial?: boolean;
  weapons: { weaponKey: string; kills: number }[];
};

export default function GameScreen({
  mode,
  roomCode,
  practice,
}: {
  mode: GameMode;
  roomCode?: string;
  practice?: PracticeOptions;
}) {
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
  const [reward, setReward] = useState<MatchReward | null>(null);
  const reportedRound = useRef<number>(-1);
  const liveStats = useRef({ kills: 0, deaths: 0, reported: true });
  const isGuest = useRef(true);
  const [guestView, setGuestView] = useState(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPractice = mode === "practice";

  // ---------------------------------------------------------- boot the game
  useEffect(() => {
    let cancelled = false;
    let instance: MultiplayerArena | null = null;
    reportedRound.current = -1;

    (async () => {
      try {
        const [invRes, setRes, meRes] = await Promise.all([
          fetch("/api/loadout/inventory").catch(() => null),
          fetch("/api/settings").catch(() => null),
          fetch("/api/me", { headers: guestHeaders() }).catch(() => null),
        ]);
        const inventory: WeaponInventory | undefined = invRes?.ok ? await invRes.json() : undefined;
        const dbSettings = setRes?.ok ? await setRes.json() : {};
        const me = meRes?.ok ? (await meRes.json().catch(() => null))?.viewer : null;
        isGuest.current = !me || me.isGuest;
        if (!cancelled) setGuestView(isGuest.current);

        const local = getClientSettings();
        const merged: ControlSettings = {
          ...DEFAULT_SETTINGS,
          aimSens: 0.65,
          ...dbSettings,
          ...(isGuest.current ? Object.fromEntries(CONTROL_KEYS.filter((k) => local[k] !== undefined).map((k) => [k, local[k]])) : {}),
        };

        let socket;
        let userId: string;
        if (isPractice) {
          userId = LocalGameSocket.playerId;
          socket = new LocalGameSocket(me?.username ?? "You", practice ?? DEFAULT_PRACTICE).asSocket();
        } else {
          const tokenRes = await fetchGameToken();
          if (!tokenRes.ok) {
            if (!cancelled) setError("Could not get a game session. Please refresh.");
            return;
          }
          const data = await tokenRes.json();
          userId = data.userId;
          socket = getGameSocket(data.token);
        }
        if (cancelled || !canvasRef.current) return;

        setMyUserId(userId);
        setControls(merged);
        instance = new MultiplayerArena(
          canvasRef.current,
          socket,
          (s) => !cancelled && setState(s),
          roomCode,
          inventory,
          merged,
          mode === "arena" || isPractice,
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
  }, [mode, roomCode, session, isPractice, practice]);

  // ---------------------------------------------------------- stats reporting
  const sendReport = useCallback((payload: ReportPayload, beacon = false): Promise<MatchReward | null> => {
    const body = JSON.stringify(payload);
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(reportUrl(), new Blob([body], { type: "application/json" }));
      return Promise.resolve(null);
    }
    return fetch(reportUrl(), { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).then(
      async (r) => {
        if (!r.ok) throw new Error("report failed");
        return (await r.json()) as MatchReward;
      },
    );
  }, []);

  // live copy so we can save a partial arena session if the player leaves early
  useEffect(() => {
    if (state.connectionStatus !== "matched" || state.matchOver) return;
    liveStats.current = {
      kills: state.myKills,
      deaths: state.myDeaths,
      reported: state.myKills === 0 && state.myDeaths === 0,
    };
  }, [state.myKills, state.myDeaths, state.connectionStatus, state.matchOver]);

  useEffect(() => {
    if (isPractice || !state.matchOver || reportedRound.current === state.roundNumber) return;
    reportedRound.current = state.roundNumber;
    liveStats.current.reported = true;
    const me = state.matchResults?.results.find((r) => r.userId === myUserId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReportStatus("saving");
    sendReport({
      mode,
      won: state.won,
      kills: state.myKills,
      deaths: state.myDeaths,
      headshots: me?.headshots,
      bestStreak: me?.bestStreak,
      damage: me?.damage,
      placement: me?.rank,
      weapons: state.weaponBreakdown,
    })
      .then((r) => {
        setReward(r);
        setReportStatus("saved");
        refreshViewer();
      })
      .catch(() => setReportStatus("error"));
  }, [isPractice, mode, myUserId, state.matchOver, state.roundNumber, state.won, state.myKills, state.myDeaths, state.weaponBreakdown, state.matchResults, sendReport]);

  // new arena round started: clear the previous round's reward card
  useEffect(() => {
    if (!state.matchOver) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReward(null);
    }
  }, [state.matchOver]);

  useEffect(() => {
    if (mode !== "arena") return;
    const flush = () => {
      const s = liveStats.current;
      if (s.reported || (s.kills === 0 && s.deaths === 0)) return;
      s.reported = true;
      sendReport({ mode, won: false, kills: s.kills, deaths: s.deaths, partial: true, weapons: [] }, true);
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
          fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).then(
            (r) => {
              if (r.status === 401) updateClientSettings(patch);
            },
          );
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
    setReward(null);
    setHasDeployed(false);
    setSession((s) => s + 1);
  };

  const resume = () => {
    if (state.matchOver) return;
    game?.requestPointerLock();
  };
  const leave = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    router.push(isPractice ? "/practice" : "/");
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

  const blurb =
    mode === "arena"
      ? `Drop-in free-for-all. First to ${state.scoreLimit} kills, or top the board when the 5-minute clock runs out.`
      : mode === "practice"
        ? `${practice?.bots ?? DEFAULT_PRACTICE.bots} ${practice?.difficulty ?? DEFAULT_PRACTICE.difficulty} bots. First to ${state.scoreLimit} kills. Nothing here affects your stats.`
        : `1v1 duel. First to ${state.scoreLimit} kills wins.${mode === "duel" ? " Rating is on the line." : ""}`;

  return (
    <main className="fixed inset-0 overflow-hidden bg-black select-none">
      <canvas ref={canvasRef} className="block w-full h-full cursor-crosshair" onClick={() => inMatch && !locked && resume()} />

      <GameHUD state={state} game={game} />

      {showDeploy && (
        <div className="absolute inset-0 z-40 menu-overlay flex items-center justify-center p-4" onClick={resume}>
          <div className="text-center max-w-2xl ui-page-in">
            <div className="inline-flex items-center gap-2 px-3 py-1 hud-tag hud-font text-xs tracking-[0.3em] text-[#ffc02e] mb-4">
              <span className="w-2 h-2 bg-emerald-400 animate-ping rounded-full" />
              {isPractice ? "OFFLINE" : "LIVE"} · {MODE_TITLE[mode]}
            </div>
            <Logo className="block text-[clamp(48px,8vw,96px)]" />
            <p className="text-white/70 text-sm mt-3 mb-7">{blurb}</p>
            <button className="ui-btn ui-btn-primary ui-btn-lg w-full max-w-xs" onClick={resume}>
              Click to deploy
            </button>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-7 text-left font-mono text-[11px] text-white/60">
              {[
                ["WASD", "Move"],
                ["SHIFT", "Sprint"],
                ["SPACE", "Jump"],
                ["L-CLICK", "Fire"],
                ["R-CLICK", "Aim"],
                ["R", "Reload"],
                ["1-3 / Q", "Weapons"],
                ["TAB · ESC", "Score · Menu"],
              ].map(([k, v]) => (
                <div key={k} className="bg-white/5 px-2 py-1.5 border-l-2 border-[#ffc02e]">
                  <span className="text-[#ffc02e] font-bold">{k}</span> {v}
                </div>
              ))}
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                leave();
              }}
              className="inline-block mt-6 text-white/50 hover:text-white font-mono text-xs underline underline-offset-4"
            >
              ← Back to menu
            </button>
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

      {state.matchOver && (
        <MatchResults
          state={state}
          myUserId={myUserId}
          mode={mode}
          reportStatus={reportStatus}
          reward={reward}
          isGuest={guestView}
          onPlayAgain={mode === "duel" || isPractice ? restart : undefined}
          onLeave={leave}
        />
      )}

      {!error && !inMatch && !state.matchOver && status !== "error" && (
        <div className="absolute inset-0 z-40 menu-overlay flex flex-col items-center justify-center text-center px-6">
          <Logo className="text-4xl mb-8 opacity-80" />
          <div className="w-14 h-14 border-4 border-white/15 border-t-[#ffc02e] rounded-full animate-spin mb-6" />
          <h1 className="ui-font text-3xl tracking-[0.2em] text-white">
            {status === "connecting" && (isPractice ? "LOADING TRAINING" : "CONNECTING")}
            {status === "queued" &&
              (mode === "duel" ? "SEARCHING FOR OPPONENT" : mode === "private" ? "WAITING FOR HOST" : isPractice ? "SPAWNING BOTS" : "JOINING ARENA")}
            {status === "reconnecting" && "RECONNECTING"}
            {status === "disconnected" && "DISCONNECTED"}
          </h1>
          <p className="text-white/50 font-mono text-xs mt-3 max-w-sm">
            {status === "queued" && mode === "duel"
              ? "You'll be matched with the next player who queues."
              : status === "reconnecting"
                ? "Lost connection to the game server — trying again…"
                : `Loading the ${GAME_NAME} city…`}
          </p>
          <button onClick={leave} className="mt-8 ui-btn ui-btn-secondary">
            Cancel
          </button>
        </div>
      )}

      {(error || status === "error") && (
        <div className="absolute inset-0 z-50 menu-overlay flex flex-col items-center justify-center text-center px-6">
          <div className="ui-font text-red-400 text-2xl tracking-[0.2em] mb-2">CONNECTION PROBLEM</div>
          <p className="text-white/70 font-mono text-sm mb-6 max-w-md">{error || state.errorMessage || "Could not reach the game server."}</p>
          <div className="flex gap-3">
            <button className="ui-btn ui-btn-primary" onClick={restart}>
              Retry
            </button>
            <button className="ui-btn ui-btn-secondary" onClick={() => router.push("/")}>
              Main menu
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
