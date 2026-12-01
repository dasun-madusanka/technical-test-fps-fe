"use client";

import type { GameMode, MatchResultEntry, MultiplayerState } from "@/game/MultiplayerArena";
import WeaponIcon from "./WeaponIcon";
import Link from "next/link";

export interface MatchReward {
  xpGained: number;
  level: number;
  leveledUp: boolean;
  ratingDelta: number;
  rating: number;
  isGuest: boolean;
}

export default function MatchResults({
  state,
  myUserId,
  mode,
  reportStatus,
  reward,
  isGuest,
  onPlayAgain,
  onLeave,
}: {
  reward?: MatchReward | null;
  isGuest?: boolean;
  state: MultiplayerState;
  myUserId: string | null;
  mode: GameMode;
  reportStatus: "idle" | "saving" | "saved" | "error";
  onPlayAgain?: () => void;
  onLeave: () => void;
}) {
  const results: MatchResultEntry[] =
    state.matchResults?.results?.length
      ? state.matchResults.results
      : state.leaderboard.map((p, i) => ({
          userId: p.id,
          username: p.username,
          kills: p.kills,
          deaths: p.deaths,
          won: i === 0,
          rank: i + 1,
          weapons: [],
        }));
  const me = results.find((r) => r.userId === myUserId);
  const winner = results.find((r) => r.won) ?? results[0];
  const kd = state.myDeaths > 0 ? state.myKills / state.myDeaths : state.myKills;
  const bestWeapon = [...(me?.weapons ?? state.weaponBreakdown)].sort((a, b) => b.kills - a.kills)[0];

  return (
    <div className="absolute inset-0 z-50 menu-overlay flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl hud-announce" style={{ animation: "hud-fade-in .4s ease-out" }}>
        <div className="text-center mb-5">
          <div className="hud-font text-xs tracking-[0.5em] text-white/50">
            {mode === "arena" ? `ROUND ${state.roundNumber} COMPLETE` : mode === "practice" ? "TRAINING COMPLETE" : "MATCH COMPLETE"}
          </div>
          <h2
            className={`hud-announce-title mt-1 ${state.won ? "hud-tone-gold" : "hud-tone-white"}`}
            style={{ fontSize: "clamp(44px,8vw,84px)" }}
          >
            {state.won ? "VICTORY" : mode === "arena" || mode === "practice" ? `#${me?.rank ?? "-"} PLACE` : "DEFEAT"}
          </h2>
          <div className="hud-font text-sm tracking-[0.2em] text-white/70 mt-1">
            WINNER · <span className="text-[#ffc02e]">{winner?.username ?? "—"}</span> ({winner?.kills ?? 0} kills)
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
          {[
            ["KILLS", state.myKills, "text-white"],
            ["DEATHS", state.myDeaths, "text-white/80"],
            ["K/D", kd.toFixed(2), "text-[#ffc02e]"],
            ["HEADSHOTS", me?.headshots ?? 0, "text-[#ff8b8b]"],
          ].map(([label, value, cls]) => (
            <div key={label as string} className="hud-panel text-center py-3">
              <div className="hud-label">{label}</div>
              <div className={`hud-font text-3xl ${cls}`}>{value}</div>
            </div>
          ))}
        </div>

        <div className="hud-panel p-0 mb-4">
          <div className="grid grid-cols-[40px_1fr_50px_50px_70px] px-4 py-2 hud-label">
            <span>#</span>
            <span>PLAYER</span>
            <span className="text-right">K</span>
            <span className="text-right">D</span>
            <span className="text-right">STREAK</span>
          </div>
          <div className="max-h-56 overflow-y-auto">
            {results.map((r, i) => {
              const isMe = r.userId === myUserId;
              return (
                <div
                  key={r.userId || i}
                  className={`grid grid-cols-[40px_1fr_50px_50px_70px] px-4 py-2 items-center border-t border-white/5 text-sm ${
                    isMe ? "bg-[#ffc02e]/15 text-white" : "text-white/80"
                  }`}
                >
                  <span className="hud-font text-white/50">{r.rank ?? i + 1}</span>
                  <span className="truncate flex items-center gap-2">
                    {r.won && <span className="text-[#ffc02e]">♛</span>}
                    {r.username}
                    {isMe && <span className="text-[10px] hud-font text-[#ffc02e]">YOU</span>}
                  </span>
                  <span className="text-right hud-font text-lg">{r.kills}</span>
                  <span className="text-right hud-font text-lg text-white/60">{r.deaths}</span>
                  <span className="text-right font-mono text-xs">{r.bestStreak ?? "—"}</span>
                </div>
              );
            })}
          </div>
        </div>

        {bestWeapon && bestWeapon.kills > 0 && (
          <div className="hud-panel flex items-center gap-4 mb-4">
            <WeaponIcon weaponKey={bestWeapon.weaponKey} className="w-20 h-8 text-[#ffc02e]" />
            <div>
              <div className="hud-label">BEST WEAPON</div>
              <div className="hud-font text-white">{bestWeapon.kills} kills</div>
            </div>
            <div className="ml-auto font-mono text-[11px] text-white/50">
              {reportStatus === "saving" && "Saving stats…"}
              {reportStatus === "saved" && "✓ Stats saved"}
              {reportStatus === "error" && "Stats not saved"}
            </div>
          </div>
        )}

        {reward && (
          <div className="hud-panel flex flex-wrap items-center gap-x-6 gap-y-2 mb-4">
            <div>
              <div className="hud-label">XP EARNED</div>
              <div className="hud-font text-2xl text-[#ffc02e]">+{reward.xpGained}</div>
            </div>
            {reward.leveledUp && (
              <div className="hud-font text-lg text-white animate-pulse">⬆ LEVEL {reward.level}!</div>
            )}
            {reward.ratingDelta !== 0 && (
              <div>
                <div className="hud-label">RANK RATING</div>
                <div className={`hud-font text-2xl ${reward.ratingDelta > 0 ? "text-emerald-300" : "text-red-300"}`}>
                  {reward.ratingDelta > 0 ? "+" : ""}
                  {reward.ratingDelta} <span className="text-sm text-white/50">→ {reward.rating}</span>
                </div>
              </div>
            )}
            {isGuest && (
              <Link href="/register" className="ml-auto ui-btn ui-btn-primary ui-btn-sm">
                Save progress
              </Link>
            )}
          </div>
        )}
        {mode === "practice" && (
          <p className="text-center text-xs font-mono text-white/45 mb-3">Training matches don&apos;t affect your stats or rating.</p>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          {mode === "arena" && state.nextRoundIn > 0 ? (
            <div className="flex-1 menu-btn menu-btn-primary !text-center">NEXT ROUND IN {state.nextRoundIn}s</div>
          ) : (
            onPlayAgain && (
              <button className="flex-1 menu-btn menu-btn-primary !text-center" onClick={onPlayAgain}>
                {mode === "duel" ? "FIND NEW MATCH" : mode === "practice" ? "RUN IT BACK" : "PLAY AGAIN"}
              </button>
            )
          )}
          <button className="flex-1 menu-btn border border-white/15 !text-center" onClick={onLeave}>
            {mode === "practice" ? "CHANGE SETUP" : "MAIN MENU"}
          </button>
        </div>
      </div>
    </div>
  );
}
