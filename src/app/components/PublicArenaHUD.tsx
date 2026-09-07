"use client";

import { MultiplayerState } from "@/game/MultiplayerArena";

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export default function PublicArenaHUD({
  state,
  weaponName,
  weaponSlot,
}: {
  state: MultiplayerState;
  weaponName?: string;
  weaponSlot?: number;
}) {
  const currentSlotDisplay = weaponSlot !== undefined ? weaponSlot + 1 : 1;
  const currentWeaponDisplay = weaponName || "Assault Rifle";

  return (
    <>
      {/* Crosshair */}
      {!state.isDead && !state.matchOver && <div className="crosshair" />}

      {/* Top Center: Round Countdown Timer */}
      {state.roundTimeRemaining !== undefined && !state.matchOver && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 font-mono flex flex-col items-center pointer-events-none">
          <div
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full border backdrop-blur-md shadow-2xl transition-all ${
              state.roundTimeRemaining <= 30
                ? "bg-red-950/85 border-red-500/70 text-red-300 animate-pulse scale-105 shadow-[0_0_20px_rgba(239,68,68,0.5)]"
                : state.roundTimeRemaining <= 60
                ? "bg-amber-950/80 border-amber-500/50 text-amber-300"
                : "bg-black/70 border-white/15 text-slate-200"
            }`}
          >
            <span className="text-[10px] tracking-widest uppercase font-bold text-slate-400">
              TIME
            </span>
            <span className="text-lg font-black tracking-wider">
              {formatTime(state.roundTimeRemaining)}
            </span>
          </div>
          {state.roundTimeRemaining <= 30 && (
            <span className="text-[10px] text-red-400 font-bold uppercase tracking-wider mt-1 drop-shadow animate-pulse">
              ROUND ENDING SOON
            </span>
          )}
        </div>
      )}

      {/* Bottom Left: Player Vitals & Weapon Stats */}
      <div className="absolute bottom-6 left-6 z-20 font-mono text-sm text-slate-200 space-y-2.5 w-64 bg-black/60 backdrop-blur-md border border-white/10 p-3 rounded-xl shadow-2xl">
        <div>
          <div className="flex justify-between items-center mb-1 text-xs">
            <span className="text-slate-400 font-bold tracking-wider">HEALTH</span>
            <span className={`font-bold ${state.myHealth > 35 ? "text-emerald-400" : "text-red-400"}`}>
              {state.myHealth} HP
            </span>
          </div>
          <div className="h-2.5 bg-slate-900 rounded-full overflow-hidden p-0.5 border border-white/10">
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                state.myHealth > 50
                  ? "bg-emerald-500"
                  : state.myHealth > 25
                  ? "bg-amber-500"
                  : "bg-red-500"
              }`}
              style={{ width: `${Math.max(0, Math.min(100, state.myHealth))}%` }}
            />
          </div>
        </div>

        <div className="flex justify-between items-center text-xs">
          <span className="text-slate-400 font-bold tracking-wider">AMMO</span>
          <span className={`font-bold ${state.isReloading ? "text-yellow-400 animate-pulse" : "text-white"}`}>
            {state.isReloading ? "RELOADING..." : state.myAmmo}
          </span>
        </div>

        <div className="pt-1 border-t border-white/10 flex justify-between items-center text-xs">
          <span className="text-slate-400 font-bold tracking-wider">WEAPON</span>
          <span className="text-cyan-400 font-medium truncate max-w-[140px]">
            [{currentSlotDisplay}] {currentWeaponDisplay}
          </span>
        </div>
      </div>

      {/* Top Right: Live 8-Player Scoreboard */}
      <div className="absolute top-4 right-4 z-20 font-mono text-xs bg-black/70 backdrop-blur-md border border-white/10 rounded-xl p-3.5 text-slate-200 shadow-2xl min-w-[240px]">
        <div className="flex justify-between items-center border-b border-white/10 pb-2 mb-2">
          <span className="font-bold text-cyan-400 tracking-wider text-[11px]">
            PUBLIC ARENA (FFA)
          </span>
          <span className="text-[10px] bg-cyan-950 text-cyan-300 px-2 py-0.5 rounded-full border border-cyan-700/50">
            {Math.max(1, state.leaderboard.length)} / 8 PLAYERS
          </span>
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
          {state.leaderboard.map((player, idx) => {
            const isMe = player.username.includes("(You)");
            return (
              <div
                key={player.id}
                className={`flex items-center justify-between px-2 py-1 rounded-lg text-[11px] transition ${
                  isMe
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/30 font-bold"
                    : "hover:bg-white/5 text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2 truncate max-w-[150px]">
                  <span className="text-slate-500 w-3 text-right text-[10px]">
                    #{idx + 1}
                  </span>
                  <span className={`w-2 h-2 rounded-full ${player.alive ? "bg-emerald-400" : "bg-red-500"}`} />
                  <span className="truncate">{player.username}</span>
                </div>
                <div className="flex items-center gap-2 pl-2">
                  <span className="text-white font-bold">{player.kills}K</span>
                  <span className="text-slate-500 text-[10px]">{player.deaths}D</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Left: Kill Feed */}
      <div className="absolute top-4 left-4 z-20 font-mono text-xs text-slate-200 space-y-1.5 pointer-events-none">
        {state.killFeed.map((msg, i) => (
          <div
            key={i}
            className="bg-black/75 backdrop-blur-sm border border-white/10 px-3 py-1.5 rounded-lg shadow-lg max-w-xs animate-in fade-in duration-200"
          >
            {msg}
          </div>
        ))}
      </div>

      {/* Center Notification: Round Winner */}
      {state.arenaWinner && (
        <div className="absolute inset-0 z-30 pointer-events-none flex flex-col items-center justify-center bg-black/40">
          <div className="text-amber-400 font-mono font-black text-3xl md:text-5xl tracking-wider mb-2 animate-bounce">
            ★ {state.arenaWinner.toUpperCase()} WON THE ROUND!
          </div>
          <p className="text-slate-200 font-mono text-sm bg-black/70 px-4 py-1.5 rounded-full border border-amber-500/40">
            Scores reset · Next round underway
          </p>
        </div>
      )}

      {/* Center Screen: Eliminated & Respawn Screen */}
      {state.isDead && !state.matchOver && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="text-red-500 text-5xl font-black italic tracking-widest mb-3 animate-pulse">
            ELIMINATED
          </div>
          <div className="text-slate-300 font-mono text-lg bg-black/70 border border-red-500/30 px-6 py-2 rounded-full">
            Respawning in <span className="text-red-400 font-bold">{state.respawnCountdown}</span>s...
          </div>
        </div>
      )}
    </>
  );
}
