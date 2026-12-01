"use client";

import { useEffect, useRef, useState } from "react";
import type { GameEvent, MultiplayerArena, MultiplayerState } from "@/game/MultiplayerArena";
import Crosshair from "./Crosshair";
import WeaponIcon from "./WeaponIcon";
import { useClientSettings } from "./SettingsControls";

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, "0")}`;
}

type Timed<T> = T & { key: number; at: number };
let uid = 0;

export default function GameHUD({ state, game }: { state: MultiplayerState; game: MultiplayerArena | null }) {
  const settings = useClientSettings();
  const [hit, setHit] = useState<Timed<{ kind: "hit" | "head" | "kill" | "blocked" }> | null>(null);
  const [damage, setDamage] = useState<Timed<{ angle: number; amount: number }>[]>([]);
  const [announce, setAnnounce] = useState<Timed<Extract<GameEvent, { type: "announce" }>> | null>(null);
  const [points, setPoints] = useState<Timed<{ amount: number; label: string }>[]>([]);
  const [hurtFlash, setHurtFlash] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  const minimapRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!game) return;
    game.attachMinimap(minimapRef.current);
    const unsub = game.subscribeEvents((e) => {
      const at = performance.now();
      if (e.type === "hitmarker") setHit({ kind: e.kind, key: ++uid, at });
      else if (e.type === "damageTaken") {
        setDamage((d) => [...d.slice(-4), { angle: e.angle, amount: e.amount, key: ++uid, at }]);
        setHurtFlash(++uid);
      } else if (e.type === "announce") setAnnounce({ ...e, key: ++uid, at });
      else if (e.type === "points") setPoints((p) => [...p.slice(-3), { amount: e.amount, label: e.label, key: ++uid, at }]);
    });
    return () => {
      unsub();
      game.attachMinimap(null);
    };
  }, [game]);

  // expire transient elements
  useEffect(() => {
    const iv = setInterval(() => {
      const now = performance.now();
      setDamage((d) => (d.length && d.some((x) => now - x.at > 1400) ? d.filter((x) => now - x.at <= 1400) : d));
      setPoints((p) => (p.length && p.some((x) => now - x.at > 1600) ? p.filter((x) => now - x.at <= 1600) : p));
      setAnnounce((a) => (a && now - a.at > 2400 ? null : a));
      setHit((h) => (h && now - h.at > 400 ? null : h));
    }, 100);
    return () => clearInterval(iv);
  }, []);

  // Tab scoreboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Tab") {
        e.preventDefault();
        setShowBoard(true);
      }
    };
    const up = (e: KeyboardEvent) => e.code === "Tab" && setShowBoard(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const playing = state.connectionStatus === "matched" && !state.matchOver;
  const lowHealth = playing && !state.isDead && state.myHealth > 0 && state.myHealth <= 35;
  const weapon = state.weapons[state.currentSlot];
  const me = state.leaderboard.find((p) => p.isMe);
  const rank = me ? state.leaderboard.indexOf(me) + 1 : 0;
  const leader = state.leaderboard[0];
  const isArena = state.mode === "arena" || state.mode === "practice";
  const opp = state.leaderboard.find((p) => !p.isMe);
  const ammoLow = weapon && state.myAmmo <= Math.ceil(weapon.magazineSize * 0.25);

  return (
    <div className="hud-root pointer-events-none absolute inset-0 z-20 select-none">
      {/* ---------- screen effects ---------- */}
      {lowHealth && <div className="absolute inset-0 hud-lowhp" />}
      {hurtFlash > 0 && playing && <div key={hurtFlash} className="absolute inset-0 hud-hurt" />}
      {state.scopeActive && playing && (
        <div className="absolute inset-0 hud-scope">
          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-black/80" />
          <div className="absolute top-1/2 left-0 right-0 h-px bg-black/80" />
        </div>
      )}

      {/* ---------- damage direction ---------- */}
      {damage.map((d) => (
        <div
          key={d.key}
          className="absolute left-1/2 top-1/2 hud-dmg-dir"
          style={{ transform: `translate(-50%,-50%) rotate(${d.angle}rad)` }}
        >
          <div
            className="hud-dmg-arc"
            style={{ opacity: Math.min(1, 0.45 + d.amount / 60) }}
          />
        </div>
      ))}

      {/* ---------- crosshair & hit marker ---------- */}
      {playing && !state.isDead && <Crosshair hidden={state.isSprinting || state.scopeActive} />}
      {hit && playing && (
        <div key={hit.key} className={`hud-hitmarker hud-hit-${hit.kind}`}>
          <span />
          <span />
          <span />
          <span />
        </div>
      )}

      {/* ---------- top: timer & score ---------- */}
      {playing && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
          {isArena ? (
            <div className="flex items-stretch hud-font">
              <div className="hud-chip hud-chip-l">
                <span className="hud-label">RANK</span>
                <span className="text-xl leading-none text-white">#{rank || "-"}</span>
              </div>
              <div className={`hud-timer ${(state.roundTimeRemaining ?? 99) <= 30 ? "hud-timer-urgent" : ""}`}>
                {formatTime(state.roundTimeRemaining ?? 0)}
              </div>
              <div className="hud-chip hud-chip-r">
                <span className="hud-label">LEADER</span>
                <span className="text-xl leading-none text-[#ffc02e]">{leader?.kills ?? 0}</span>
                <span className="text-[10px] text-white/50">/{state.scoreLimit}</span>
              </div>
            </div>
          ) : (
            <div className="flex items-stretch hud-font">
              <div className="hud-score hud-score-me">
                <span className="truncate max-w-[110px] text-xs opacity-80">YOU</span>
                <span className="text-3xl leading-none">{state.myKills}</span>
              </div>
              <div className={`hud-timer ${(state.roundTimeRemaining ?? 99) <= 30 ? "hud-timer-urgent" : ""}`}>
                {state.roundTimeRemaining !== undefined ? formatTime(state.roundTimeRemaining) : "VS"}
              </div>
              <div className="hud-score hud-score-enemy">
                <span className="text-3xl leading-none">{opp?.kills ?? state.opponentKills}</span>
                <span className="truncate max-w-[110px] text-xs opacity-80">
                  {(opp?.username ?? state.opponentUsername) || "ENEMY"}
                </span>
              </div>
            </div>
          )}
          <div className="hud-font text-[11px] tracking-[0.25em] text-white/70 drop-shadow">
            FIRST TO {state.scoreLimit}
            {isArena && state.roundNumber > 1 ? ` · ROUND ${state.roundNumber}` : ""}
          </div>
        </div>
      )}

      {/* ---------- minimap ---------- */}
      <div className={`absolute top-3 left-3 ${playing ? "" : "hidden"}`}>
        <div className="hud-minimap">
          <canvas ref={minimapRef} width={176} height={176} className="w-[148px] h-[148px] md:w-[176px] md:h-[176px]" />
          <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[10px] hud-font text-[#ffc02e]">N</span>
        </div>
        {(settings.showPing || settings.showFps) && (
          <div className="mt-1.5 flex gap-2 font-mono text-[10px] text-white/80">
            {settings.showFps && <span className="hud-tag">{state.fps} FPS</span>}
            {settings.showPing && (
              <span className={`hud-tag ${state.ping > 150 ? "text-red-400" : state.ping > 80 ? "text-amber-300" : "text-emerald-300"}`}>
                {state.ping} MS
              </span>
            )}
          </div>
        )}
      </div>

      {/* ---------- kill feed ---------- */}
      {playing && (
        <div className="absolute top-3 right-3 flex flex-col items-end gap-1 w-[320px] max-w-[46vw]">
          {state.killFeed.map((k) =>
            k.text ? (
              <div key={k.id} className="hud-feed text-[#9fdcff] italic">
                {k.text}
              </div>
            ) : (
              <div key={k.id} className={`hud-feed ${k.killerIsMe ? "hud-feed-me" : k.victimIsMe ? "hud-feed-dead" : ""}`}>
                <span className={k.killerIsMe ? "text-[#ffc02e]" : "text-[#ff8b8b]"}>{k.killer}</span>
                <WeaponIcon weaponKey={k.weaponKey} className="h-3.5 w-9 text-white/90 shrink-0" />
                {k.headshot && <HeadshotIcon />}
                <span className={k.victimIsMe ? "text-[#ffc02e]" : "text-[#ff8b8b]"}>{k.victim}</span>
              </div>
            ),
          )}
        </div>
      )}

      {/* ---------- announcements & points ---------- */}
      {announce && playing && (
        <div key={announce.key} className="absolute left-1/2 top-[22%] -translate-x-1/2 text-center hud-announce">
          <div className={`hud-font hud-announce-title hud-tone-${announce.tone}`}>{announce.title}</div>
          {announce.subtitle && <div className="hud-font text-sm tracking-[0.2em] text-white/85 mt-1">{announce.subtitle}</div>}
        </div>
      )}
      {playing && (
        <div className="absolute left-1/2 top-1/2 translate-x-10 translate-y-6 flex flex-col gap-0.5">
          {points.map((p) => (
            <div key={p.key} className="hud-points hud-font">
              <span className="text-[#ffc02e]">+{p.amount}</span> <span className="text-white/90 text-xs">{p.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* ---------- reload / status under crosshair ---------- */}
      {playing && !state.isDead && state.isReloading && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 translate-y-10 flex flex-col items-center gap-1">
          <span className="hud-font text-xs tracking-[0.3em] text-white drop-shadow">RELOADING</span>
          <div className="w-28 h-1 bg-black/60 overflow-hidden">
            <div
              key={state.reloadStartedAt}
              className="h-full bg-[#ffc02e] hud-reload-fill"
              style={{ animationDuration: `${state.reloadDurationMs}ms` }}
            />
          </div>
        </div>
      )}
      {playing && !state.isDead && !state.isReloading && weapon && state.myAmmo === 0 && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 translate-y-10 hud-font text-sm tracking-[0.25em] text-red-400 animate-pulse">
          PRESS R TO RELOAD
        </div>
      )}
      {playing && !state.isDead && state.spawnProtected && (
        <div className="absolute left-1/2 bottom-36 -translate-x-1/2 hud-font text-xs tracking-[0.3em] text-[#5fd4ff] hud-tag">
          SPAWN SHIELD ACTIVE
        </div>
      )}

      {/* ---------- bottom left: vitals ---------- */}
      {playing && !state.isDead && (
        <div className="absolute bottom-4 left-4 hud-panel hud-panel-l w-[260px]">
          <div className="flex items-end justify-between">
            <div className="flex items-end gap-2">
              <svg viewBox="0 0 24 24" className={`w-6 h-6 mb-1 ${lowHealth ? "text-red-500 animate-pulse" : "text-white"}`} fill="currentColor">
                <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" />
              </svg>
              <span className={`hud-font text-5xl leading-none tabular-nums ${lowHealth ? "text-red-400" : "text-white"}`}>
                {Math.max(0, Math.round(state.myHealth))}
              </span>
            </div>
            <div className="flex flex-col items-end gap-1">
              {state.myStreak >= 2 && (
                <span className="hud-tag text-[#ffc02e] hud-font text-xs">🔥 {state.myStreak} STREAK</span>
              )}
              <span className="hud-font text-[11px] text-white/60 tracking-widest">
                {state.myKills} K · {state.myDeaths} D · {state.myScore} PTS
              </span>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-10 gap-[3px]">
            {Array.from({ length: 10 }).map((_, i) => {
              const fill = Math.max(0, Math.min(1, (state.myHealth - i * 10) / 10));
              return (
                <div key={i} className="h-2.5 bg-white/10 skew-x-[-18deg] overflow-hidden">
                  <div
                    className="h-full transition-[width] duration-150"
                    style={{
                      width: `${fill * 100}%`,
                      background: state.myHealth > 60 ? "#e9f7ff" : state.myHealth > 35 ? "#ffc02e" : "#ff4d4d",
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ---------- bottom right: weapon ---------- */}
      {playing && !state.isDead && weapon && (
        <div className="absolute bottom-4 right-4 hud-panel hud-panel-r w-[300px]">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <span className="hud-font text-xs tracking-[0.25em] text-white/60">{weapon.name.toUpperCase()}</span>
              <div className="flex items-end gap-1 hud-font tabular-nums">
                <span className={`text-5xl leading-none ${ammoLow ? "text-red-400" : "text-white"}`}>{state.myAmmo}</span>
                <span className="text-xl text-white/50 mb-0.5">/ {weapon.magazineSize}</span>
              </div>
            </div>
            <WeaponIcon weaponKey={weapon.key} className="w-28 h-11 text-white drop-shadow-[0_2px_0_rgba(0,0,0,0.6)]" />
          </div>
          {/* bullet ticks */}
          <div className="mt-2 flex gap-[2px] h-2">
            {Array.from({ length: Math.min(weapon.magazineSize, 30) }).map((_, i) => {
              const per = weapon.magazineSize / Math.min(weapon.magazineSize, 30);
              const on = i < Math.ceil(state.myAmmo / per);
              return <div key={i} className={`flex-1 skew-x-[-18deg] ${on ? (ammoLow ? "bg-red-400" : "bg-[#ffc02e]") : "bg-white/10"}`} />;
            })}
          </div>
          <div className="mt-2.5 flex gap-1.5">
            {state.weapons.map((w, i) => (
              <div
                key={w.key + i}
                className={`flex-1 flex items-center gap-1.5 px-1.5 py-1 border ${
                  i === state.currentSlot ? "border-[#ffc02e] bg-[#ffc02e]/15 text-white" : "border-white/10 text-white/45"
                }`}
              >
                <span className="hud-font text-[11px]">{i + 1}</span>
                <WeaponIcon weaponKey={w.key} className="h-3.5 w-10" />
                <span className="ml-auto font-mono text-[10px]">{w.ammo}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- death screen ---------- */}
      {playing && state.isDead && (
        <div className="absolute inset-0 flex flex-col items-center justify-end pb-[18vh] hud-death">
          <div className="hud-font text-red-500 text-5xl md:text-6xl tracking-[0.15em] drop-shadow-[0_3px_0_rgba(0,0,0,0.7)]">
            ELIMINATED
          </div>
          {state.killedBy && (
            <div className="mt-3 hud-panel flex items-center gap-4 px-5 py-3">
              <div className="flex flex-col">
                <span className="hud-label">KILLED BY</span>
                <span className="hud-font text-2xl text-[#ff8b8b] leading-tight">{state.killedBy.username}</span>
              </div>
              <WeaponIcon weaponKey={state.killedBy.weaponKey} className="h-8 w-20 text-white" />
              {state.killedBy.headshot && (
                <span className="hud-tag text-[#ffc02e] hud-font text-xs flex items-center gap-1">
                  <HeadshotIcon /> HEADSHOT
                </span>
              )}
              <span className="font-mono text-xs text-white/60">{state.killedBy.distance}m</span>
            </div>
          )}
          <div className="mt-4 hud-font text-white/90 text-lg tracking-[0.2em]">
            RESPAWN IN <span className="text-[#ffc02e] text-2xl">{state.respawnCountdown}</span>
          </div>
        </div>
      )}

      {/* ---------- scoreboard ---------- */}
      {showBoard && playing && <Scoreboard state={state} />}
    </div>
  );
}

function HeadshotIcon() {
  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 text-[#ffc02e] shrink-0" fill="currentColor" aria-label="headshot">
      <path d="M8 1a6 6 0 0 0-6 6c0 2 1 3.4 2 4.2V14h2v-2h1v2h2v-2h1v2h2v-2.8c1-.8 2-2.2 2-4.2a6 6 0 0 0-6-6Zm-2.5 5.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm5 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z" />
    </svg>
  );
}

export function Scoreboard({ state }: { state: MultiplayerState }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[2px]">
      <div className="hud-panel w-[min(640px,92vw)] p-0">
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
          <span className="hud-font text-xl tracking-[0.2em] text-white">
            {state.mode === "practice" ? "BOT TRAINING" : state.mode === "arena" ? "FREE FOR ALL" : "DUEL"}
          </span>
          <span className="hud-font text-sm text-white/60">
            {formatTime(state.roundTimeRemaining ?? 0)} · FIRST TO {state.scoreLimit}
          </span>
        </div>
        <div className="grid grid-cols-[36px_1fr_60px_60px_60px_60px] px-5 py-2 text-[10px] tracking-[0.2em] text-white/45 hud-font">
          <span>#</span>
          <span>PLAYER</span>
          <span className="text-right">K</span>
          <span className="text-right">D</span>
          <span className="text-right">K/D</span>
          <span className="text-right">PING</span>
        </div>
        {state.leaderboard.map((p, i) => (
          <div
            key={p.id}
            className={`grid grid-cols-[36px_1fr_60px_60px_60px_60px] px-5 py-2 items-center text-sm border-t border-white/5 ${
              p.isMe ? "bg-[#ffc02e]/15 text-white" : "text-white/85"
            }`}
          >
            <span className="hud-font text-white/50">{i + 1}</span>
            <span className="flex items-center gap-2 truncate">
              <span className={`w-1.5 h-1.5 ${p.alive ? "bg-emerald-400" : "bg-red-500"}`} />
              <span className="truncate">{p.username}</span>
              {p.isMe && <span className="text-[10px] text-[#ffc02e] hud-font">YOU</span>}
              {p.streak >= 3 && <span className="text-[10px] text-[#ffc02e]">🔥{p.streak}</span>}
            </span>
            <span className="text-right hud-font text-lg">{p.kills}</span>
            <span className="text-right hud-font text-lg text-white/60">{p.deaths}</span>
            <span className="text-right font-mono text-xs">{(p.deaths ? p.kills / p.deaths : p.kills).toFixed(2)}</span>
            <span className="text-right font-mono text-xs text-white/60">{p.ping}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
