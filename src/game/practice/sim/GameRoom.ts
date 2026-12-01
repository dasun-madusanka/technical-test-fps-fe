// AUTO-COPIED from technical-test-fps-server/src/GameRoom.ts — offline Bot Training runs
// the real server rules in the browser. Keep in sync when the server changes.
import { PlayerState } from "./types";
import {
  OBSTACLES,
  ARENA_SPAWN_POINTS,
  BOUNDARY_LIMIT,
  isRayBlockedByColliders,
  getSafeSpawnPoint,
  EYE_HEIGHT,
} from "./obstacles";
import { WeaponProfile, resolveLoadout, damageAtDistance } from "./weapons";

// ---------------- tuning ----------------
const TICK_MS = 50; // 20 Hz authoritative snapshots
const SCORE_LIMIT_DUEL = 10;
const SCORE_LIMIT_ARENA = 30;
const ARENA_ROUND_DURATION_SEC = 300; // 5 min public arena rounds
const DUEL_ROUND_DURATION_SEC = 600; // 10 min cap for private/1v1 matches
const ARENA_INTERMISSION_SEC = 12; // public arena auto-restarts after this
const RESPAWN_DELAY_MS = 3000;
const SPAWN_PROTECTION_MS = 2000;
const REGEN_DELAY_MS = 4500;
const REGEN_PER_SEC = 35;
const MULTI_KILL_WINDOW_MS = 4000;
const MAX_HEALTH = 100;

const PLAYER_RADIUS = 0.42; // horizontal hit radius for 1.54m voxel character
const CHARACTER_HEIGHT = 1.62; // 1.54m character height with head margin
const HEAD_ZONE_START = 1.2; // metres above the feet where the head begins

// movement validation (sprint speed is 7.6 m/s on the client)
const MAX_HORIZONTAL_SPEED = 9.5;
const MOVE_SLACK = 1.25;
const MAX_JUMP_HEIGHT = 2.2;
const POSITION_TOLERANCE = 3; // shot origin vs. last known position

// lag compensation
const INTERP_DELAY_MS = 100; // must match client interpolation delay
const MAX_REWIND_MS = 300;
const HISTORY_MS = 1000;

type Vec3 = { x: number; y: number; z: number };
export type RoomEventEmitter = (event: string, payload: unknown) => void;
export type RoomKind = "arena" | "duel" | "private";
export interface RoomOptions {
  scoreLimit?: number;
  roundDurationSec?: number;
}

function isFiniteNum(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function isVec3(v: unknown): v is Vec3 {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return isFiniteNum(o.x) && isFiniteNum(o.y) && isFiniteNum(o.z);
}

function rayCapsuleIntersect(
  origin: Vec3,
  dir: Vec3,
  feet: Vec3,
  head: Vec3,
  radius: number,
  maxDist: number,
): number | null {
  // Infinite vertical cylinder test in the XZ plane, clipped to [feet.y, head.y]
  const ox = origin.x - feet.x;
  const oz = origin.z - feet.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  let cylinderT: number | null = null;

  if (a > 1e-9) {
    const b = ox * dir.x + oz * dir.z;
    const c = ox * ox + oz * oz - radius * radius;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const t0 = (-b - sqrtDisc) / a;
      const t1 = (-b + sqrtDisc) / a;
      for (const t of [t0, t1]) {
        if (t < 0 || t > maxDist) continue;
        const y = origin.y + t * dir.y;
        if (y >= feet.y && y <= head.y) {
          cylinderT = t;
          break;
        }
      }
    }
  } else if (ox * ox + oz * oz > radius * radius) {
    return capCheck();
  }

  const caps = capCheck();
  if (cylinderT !== null && caps !== null) return Math.min(cylinderT, caps);
  return cylinderT ?? caps;

  function capCheck(): number | null {
    const tFeet = raySphereIntersect(origin, dir, feet, radius, maxDist);
    const tHead = raySphereIntersect(origin, dir, head, radius, maxDist);
    if (tFeet !== null && tHead !== null) return Math.min(tFeet, tHead);
    return tFeet ?? tHead;
  }
}

export class GameRoom {
  id: string;
  kind: RoomKind;
  hostId: string | null = null;
  players: Map<string, PlayerState> = new Map();
  readyState: Map<string, boolean> = new Map();
  isDestroyed = false;
  hasStarted = false;
  roundDurationSec = 0;
  roundStartTime = 0;
  roundNumber = 1;
  private emit: RoomEventEmitter;
  private matchOver = false;
  private tickInterval: NodeJS.Timeout;
  private intermissionTimer: NodeJS.Timeout | null = null;
  private nextRoundAt = 0;

  private options: RoomOptions;

  constructor(id: string, emit: RoomEventEmitter, kind: RoomKind = "private", options: RoomOptions = {}) {
    this.id = id;
    this.emit = emit;
    this.kind = kind;
    this.options = options;
    if (kind === "arena") {
      this.hasStarted = true;
      this.roundDurationSec = options.roundDurationSec ?? ARENA_ROUND_DURATION_SEC;
      this.roundStartTime = Date.now();
    }
    this.tickInterval = setInterval(() => this.tick(), TICK_MS);
  }

  get isPublicArena(): boolean {
    return this.kind === "arena";
  }

  get isMatchOver(): boolean {
    return this.matchOver;
  }

  get playerCount(): number {
    return this.players.size;
  }

  get scoreLimit(): number {
    return this.options.scoreLimit ?? (this.isPublicArena ? SCORE_LIMIT_ARENA : SCORE_LIMIT_DUEL);
  }

  getRemainingTime(): number {
    if (this.roundDurationSec <= 0 || !this.hasStarted) return this.roundDurationSec;
    const elapsed = Math.floor((Date.now() - this.roundStartTime) / 1000);
    return Math.max(0, this.roundDurationSec - elapsed);
  }

  /** Public metadata sent with match:found so the client can configure its HUD. */
  describe() {
    return {
      roomId: this.id,
      mode: this.kind,
      scoreLimit: this.scoreLimit,
      roundTimeRemaining: this.getRemainingTime(),
      roundNumber: this.roundNumber,
      serverTime: Date.now(),
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        username: p.username,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
      })),
    };
  }

  startMatch() {
    if (this.hasStarted && this.isPublicArena) return;
    this.hasStarted = true;
    this.roundDurationSec =
      this.options.roundDurationSec ?? (this.isPublicArena ? ARENA_ROUND_DURATION_SEC : DUEL_ROUND_DURATION_SEC);
    this.roundStartTime = Date.now();
    const now = Date.now();
    for (const p of this.players.values()) p.spawnProtectedUntil = now + SPAWN_PROTECTION_MS;
  }

  addPlayer(userId: string, socketId: string, username: string, spawnIndex: number, loadout?: unknown) {
    const inventory = resolveLoadout(loadout);

    const existing = this.players.get(userId);
    if (existing) {
      existing.socketId = socketId;
      existing.username = username;
      existing.connected = true;
      if (loadout !== undefined && !this.hasStarted) {
        existing.inventory = inventory;
        existing.ammoPerWeapon = inventory.map((w) => w.magazineSize);
      }
      return existing;
    }

    if (!this.hostId) this.hostId = userId;

    const now = Date.now();
    const occupied = [...this.players.values()].filter((p) => p.alive);
    const spawn = this.isPublicArena
      ? getSafeSpawnPoint(occupied.map((p) => ({ x: p.x, z: p.z })))
      : ARENA_SPAWN_POINTS[spawnIndex % ARENA_SPAWN_POINTS.length];

    const player: PlayerState = {
      id: userId,
      socketId,
      username,
      x: spawn.x,
      y: EYE_HEIGHT,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      health: MAX_HEALTH,
      kills: 0,
      deaths: 0,
      headshots: 0,
      damageDealt: 0,
      alive: true,
      connected: true,
      lastShotTime: 0,
      lastMoveTime: now,
      lastDamageTime: 0,
      spawnProtectedUntil: now + SPAWN_PROTECTION_MS,
      respawnAt: 0,
      inventory,
      ammoPerWeapon: inventory.map((w) => w.magazineSize),
      currentSlot: 0,
      reloadingSlot: -1,
      reloadEndsAt: 0,
      weaponKills: [0, 0, 0],
      streak: 0,
      bestStreak: 0,
      multiKillCount: 0,
      lastKillTime: 0,
      rttMs: 80,
      history: [{ t: now, x: spawn.x, y: EYE_HEIGHT, z: spawn.z }],
    };
    this.players.set(userId, player);
    return player;
  }

  setReady(userId: string, ready: boolean) {
    if (!this.players.has(userId)) return;
    this.readyState.set(userId, !!ready);
  }

  lobbyPlayers() {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      username: p.username,
      ready: this.readyState.get(p.id) ?? false,
      isHost: p.id === this.hostId,
    }));
  }

  setRtt(userId: string, rtt: unknown) {
    const p = this.players.get(userId);
    if (p && isFiniteNum(rtt)) p.rttMs = Math.max(0, Math.min(1000, rtt));
  }

  switchWeapon(userId: string, slot: unknown) {
    const player = this.players.get(userId);
    if (!player || !player.alive || this.matchOver) return;
    if (!Number.isInteger(slot) || (slot as number) < 0 || (slot as number) > 2) return;
    if (player.currentSlot === slot) return;
    player.currentSlot = slot as number;
    // Switching weapons cancels an in-progress reload (matches client behaviour).
    player.reloadingSlot = -1;
  }

  removePlayer(userId: string) {
    this.players.delete(userId);
    this.readyState.delete(userId);
    if (this.hostId === userId) {
      this.hostId = this.players.keys().next().value ?? null;
    }
  }

  updateMovement(userId: string, data: unknown) {
    const player = this.players.get(userId);
    if (!player || !player.alive || this.matchOver || !data || typeof data !== "object") return;
    const d = data as Record<string, unknown>;
    if (!isFiniteNum(d.x) || !isFiniteNum(d.y) || !isFiniteNum(d.z) || !isFiniteNum(d.yaw)) return;

    const now = Date.now();
    // Clients send ~20 updates/s while alive, so a long gap never legitimately
    // means a long distance; cap dt so idling can't "bank" a teleport.
    const dt = Math.min(0.25, Math.max(0.016, (now - player.lastMoveTime) / 1000));
    player.lastMoveTime = now;

    let nx = Math.max(-BOUNDARY_LIMIT, Math.min(BOUNDARY_LIMIT, d.x));
    let nz = Math.max(-BOUNDARY_LIMIT, Math.min(BOUNDARY_LIMIT, d.z));

    // Anti-teleport: limit horizontal travel per update.
    const dx = nx - player.x;
    const dz = nz - player.z;
    const dist = Math.hypot(dx, dz);
    const allowed = MAX_HORIZONTAL_SPEED * dt + MOVE_SLACK;
    if (dist > allowed) {
      nx = player.x + (dx / dist) * allowed;
      nz = player.z + (dz / dist) * allowed;
    }

    player.x = nx;
    player.z = nz;
    player.y = Math.max(EYE_HEIGHT, Math.min(EYE_HEIGHT + MAX_JUMP_HEIGHT, d.y));
    player.yaw = d.yaw;
    if (isFiniteNum(d.pitch)) player.pitch = Math.max(-1.6, Math.min(1.6, d.pitch));
    this.recordHistory(player, now);
  }

  private recordHistory(p: PlayerState, now: number) {
    p.history.push({ t: now, x: p.x, y: p.y, z: p.z });
    while (p.history.length > 2 && now - p.history[0].t > HISTORY_MS) p.history.shift();
  }

  /** Where `p` was at time `t` (linear interpolation of recorded samples). */
  private positionAt(p: PlayerState, t: number): Vec3 {
    const h = p.history;
    if (h.length === 0 || t >= h[h.length - 1].t) return { x: p.x, y: p.y, z: p.z };
    if (t <= h[0].t) return { x: h[0].x, y: h[0].y, z: h[0].z };
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      const b = h[i];
      if (t >= a.t && t <= b.t) {
        const k = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      }
    }
    return { x: p.x, y: p.y, z: p.z };
  }

  handleShoot(shooterId: string, data: unknown) {
    const shooter = this.players.get(shooterId);
    if (!shooter || !shooter.alive || this.matchOver || !this.hasStarted) return;
    if (!data || typeof data !== "object") return;
    const d = data as Record<string, unknown>;
    if (!isVec3(d.origin) || !isVec3(d.direction)) return;

    const weapon = shooter.inventory[shooter.currentSlot];
    const now = Date.now();
    // 15% jitter tolerance so network bunching doesn't eat legit shots.
    if (now - shooter.lastShotTime < (60000 / weapon.fireRate) * 0.85) return;
    if (shooter.reloadingSlot === shooter.currentSlot) return;
    if (shooter.ammoPerWeapon[shooter.currentSlot] <= 0) return;

    const origin = d.origin;
    if (Math.hypot(origin.x - shooter.x, origin.z - shooter.z) > POSITION_TOLERANCE) return;
    if (Math.abs(origin.y - shooter.y) > POSITION_TOLERANCE) return;

    shooter.lastShotTime = now;
    shooter.ammoPerWeapon[shooter.currentSlot] -= 1;
    shooter.spawnProtectedUntil = 0; // shooting ends spawn protection

    const mainDir = normalize(d.direction);
    const dirs: Vec3[] = [mainDir];
    if (weapon.pellets > 1 && Array.isArray(d.pellets)) {
      dirs.length = 0;
      for (const raw of d.pellets.slice(0, weapon.pellets)) {
        if (!isVec3(raw)) continue;
        const pd = normalize(raw);
        // Each pellet must stay inside the shotgun cone (~11 degrees).
        if (pd.x * mainDir.x + pd.y * mainDir.y + pd.z * mainDir.z < 0.98) continue;
        dirs.push(pd);
      }
      while (dirs.length < weapon.pellets) dirs.push(mainDir);
    } else if (weapon.pellets > 1) {
      while (dirs.length < weapon.pellets) dirs.push(mainDir);
    }

    // Let everyone else render the shot (tracer, muzzle flash, sound, minimap ping).
    this.emit("player:fired", {
      id: shooterId,
      k: weapon.key,
      o: { x: round3(origin.x), y: round3(origin.y), z: round3(origin.z) },
      d: { x: round3(mainDir.x), y: round3(mainDir.y), z: round3(mainDir.z) },
    });

    // Lag compensation: rewind targets to what the shooter saw.
    const rewindMs = Math.min(MAX_REWIND_MS, shooter.rttMs / 2 + INTERP_DELAY_MS);
    const rewindT = now - rewindMs;
    const targets = [...this.players.values()]
      .filter((t) => t.id !== shooterId && t.alive)
      .map((t) => ({ player: t, pos: this.positionAt(t, rewindT) }));

    const damageByTarget = new Map<string, { damage: number; headshot: boolean; distance: number }>();
    for (const dir of dirs) {
      let closest: { id: string; t: number; headshot: boolean } | null = null;
      for (const { player: target, pos } of targets) {
        const jumpOffset = Math.max(0, pos.y - EYE_HEIGHT);
        const feetY = jumpOffset + PLAYER_RADIUS;
        const headY = Math.max(feetY, jumpOffset + CHARACTER_HEIGHT - PLAYER_RADIUS);
        const t = rayCapsuleIntersect(
          origin,
          dir,
          { x: pos.x, y: feetY, z: pos.z },
          { x: pos.x, y: headY, z: pos.z },
          PLAYER_RADIUS,
          weapon.range,
        );
        if (t === null || isRayBlockedByColliders(origin, dir, t, OBSTACLES)) continue;
        if (!closest || t < closest.t) {
          const hitY = origin.y + dir.y * t;
          closest = { id: target.id, t, headshot: hitY - jumpOffset >= HEAD_ZONE_START };
        }
      }
      if (!closest) continue;
      let dmg = damageAtDistance(weapon, closest.t);
      if (closest.headshot) dmg *= weapon.headshotMultiplier;
      const prev = damageByTarget.get(closest.id);
      damageByTarget.set(closest.id, {
        damage: (prev?.damage ?? 0) + dmg,
        headshot: (prev?.headshot ?? false) || closest.headshot,
        distance: closest.t,
      });
    }

    for (const [targetId, hit] of damageByTarget) {
      this.applyDamage(targetId, Math.round(hit.damage), shooterId, weapon, hit.headshot, hit.distance);
    }
  }

  reload(userId: string) {
    const player = this.players.get(userId);
    if (!player || !player.alive || this.matchOver) return;
    const slot = player.currentSlot;
    const weapon = player.inventory[slot];
    if (player.reloadingSlot === slot) return;
    if (player.ammoPerWeapon[slot] >= weapon.magazineSize) return;
    player.reloadingSlot = slot;
    player.reloadEndsAt = Date.now() + weapon.reloadMs;
  }

  private applyDamage(
    targetId: string,
    amount: number,
    byId: string,
    weapon: WeaponProfile,
    headshot: boolean,
    distance: number,
  ) {
    const target = this.players.get(targetId);
    const shooter = this.players.get(byId);
    if (!target || !target.alive || amount <= 0) return;
    const now = Date.now();
    if (now < target.spawnProtectedUntil) {
      this.emit("player:damaged", {
        targetId,
        byId,
        health: Math.ceil(target.health),
        damage: 0,
        headshot: false,
        blocked: true,
      });
      return;
    }

    const dealt = Math.min(amount, target.health);
    target.health -= amount;
    target.lastDamageTime = now;
    if (shooter) shooter.damageDealt += dealt;

    if (target.health > 0) {
      this.emit("player:damaged", {
        targetId,
        byId,
        health: Math.ceil(target.health),
        damage: amount,
        headshot,
        fromX: shooter?.x ?? 0,
        fromZ: shooter?.z ?? 0,
      });
      return;
    }

    // ---- elimination ----
    target.health = 0;
    target.alive = false;
    target.deaths += 1;
    target.reloadingSlot = -1;
    target.respawnAt = now + RESPAWN_DELAY_MS;
    const victimStreak = target.streak;
    target.streak = 0;

    let multiKill = 1;
    if (shooter) {
      shooter.kills += 1;
      shooter.weaponKills[shooter.currentSlot] += 1;
      if (headshot) shooter.headshots += 1;
      shooter.streak += 1;
      shooter.bestStreak = Math.max(shooter.bestStreak, shooter.streak);
      shooter.multiKillCount = now - shooter.lastKillTime <= MULTI_KILL_WINDOW_MS ? shooter.multiKillCount + 1 : 1;
      shooter.lastKillTime = now;
      multiKill = shooter.multiKillCount;
    }

    this.emit("player:eliminated", {
      targetId,
      byId,
      byUsername: shooter?.username,
      targetUsername: target.username,
      weaponKey: weapon.key,
      headshot,
      distance: Math.round(distance),
      streak: shooter?.streak ?? 0,
      multiKill,
      shutdown: victimStreak >= 3,
      victimStreak,
      fromX: shooter?.x ?? 0,
      fromZ: shooter?.z ?? 0,
      respawnIn: RESPAWN_DELAY_MS / 1000,
    });

    if (shooter && shooter.kills >= this.scoreLimit) {
      this.endMatch(shooter.id);
    }
  }

  private respawn(player: PlayerState) {
    if (this.matchOver) return;
    const others = [...this.players.values()]
      .filter((p) => p.id !== player.id && p.alive)
      .map((p) => ({ x: p.x, z: p.z }));
    const safeSpawn = getSafeSpawnPoint(others);
    const now = Date.now();

    player.x = safeSpawn.x;
    player.y = EYE_HEIGHT;
    player.z = safeSpawn.z;
    player.yaw = safeSpawn.yaw;
    player.pitch = 0;
    player.health = MAX_HEALTH;
    player.currentSlot = 0;
    player.reloadingSlot = -1;
    player.ammoPerWeapon = player.inventory.map((w) => w.magazineSize);
    player.alive = true;
    player.respawnAt = 0;
    player.lastMoveTime = now;
    player.spawnProtectedUntil = now + SPAWN_PROTECTION_MS;
    player.history = [{ t: now, x: player.x, y: player.y, z: player.z }];
    this.emit("player:respawned", {
      userId: player.id,
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      protectedMs: SPAWN_PROTECTION_MS,
    });
  }

  private endMatch(winnerId?: string) {
    if (this.matchOver) return;
    this.matchOver = true;
    const sorted = [...this.players.values()].sort(
      (a, b) => b.kills - a.kills || a.deaths - b.deaths || b.damageDealt - a.damageDealt,
    );
    const winner = winnerId ? sorted.find((p) => p.id === winnerId) || sorted[0] : sorted[0];
    const actualWinnerId = winner?.id || "";

    const results = sorted.map((p, idx) => ({
      userId: p.id,
      username: p.username,
      kills: p.kills,
      deaths: p.deaths,
      headshots: p.headshots,
      damage: Math.round(p.damageDealt),
      bestStreak: p.bestStreak,
      won: p.id === actualWinnerId,
      rank: idx + 1,
      weapons: p.inventory.map((w, i) => ({ weaponKey: w.key, kills: p.weaponKills[i] })),
    }));

    const nextRoundIn = this.isPublicArena ? ARENA_INTERMISSION_SEC : 0;
    this.emit("match:end", {
      winnerId: actualWinnerId,
      winnerUsername: winner?.username || "Unknown",
      results,
      nextRoundIn,
    });

    if (this.isPublicArena) {
      this.nextRoundAt = Date.now() + nextRoundIn * 1000;
      this.intermissionTimer = setTimeout(() => this.startNextRound(), nextRoundIn * 1000);
    } else {
      clearInterval(this.tickInterval);
    }
  }

  /** Public arena: reset scores and drop everyone back in. */
  private startNextRound() {
    if (this.isDestroyed) return;
    this.intermissionTimer = null;
    this.matchOver = false;
    this.roundNumber += 1;
    this.roundStartTime = Date.now();
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.headshots = 0;
      p.damageDealt = 0;
      p.streak = 0;
      p.bestStreak = 0;
      p.weaponKills = [0, 0, 0];
      this.respawn(p);
    }
    this.emit("round:start", this.describe());
  }

  get secondsUntilNextRound(): number {
    if (!this.matchOver || !this.nextRoundAt) return 0;
    return Math.max(0, Math.ceil((this.nextRoundAt - Date.now()) / 1000));
  }

  handleDisconnect(userId: string) {
    this.removePlayer(userId);
    if (this.matchOver) return;
    if (this.isPublicArena) {
      this.emit("room:playerLeft", { userId });
      return;
    }
    if (this.hasStarted && this.players.size === 1) {
      const [remaining] = [...this.players.values()];
      this.endMatch(remaining.id);
    } else {
      this.emit("room:playerLeft", { userId, players: this.lobbyPlayers() });
    }
  }

  private tick() {
    if (this.matchOver || this.isDestroyed) return;
    const now = Date.now();

    let roundTimeRemaining: number | undefined;
    if (this.hasStarted && this.roundDurationSec > 0) {
      roundTimeRemaining = this.getRemainingTime();
      if (roundTimeRemaining <= 0) {
        this.endMatch();
        return;
      }
    }

    for (const p of this.players.values()) {
      if (!p.alive) {
        if (p.respawnAt && now >= p.respawnAt) this.respawn(p);
        continue;
      }
      // finish reloads
      if (p.reloadingSlot >= 0 && now >= p.reloadEndsAt) {
        p.ammoPerWeapon[p.reloadingSlot] = p.inventory[p.reloadingSlot].magazineSize;
        p.reloadingSlot = -1;
      }
      // health regeneration
      if (p.health < MAX_HEALTH && now - p.lastDamageTime >= REGEN_DELAY_MS) {
        p.health = Math.min(MAX_HEALTH, p.health + (REGEN_PER_SEC * TICK_MS) / 1000);
      }
      this.recordHistory(p, now);
    }

    const snapshot = [...this.players.values()].map((p) => ({
      id: p.id,
      username: p.username,
      x: round3(p.x),
      y: round3(p.y),
      z: round3(p.z),
      yaw: round3(p.yaw),
      pitch: round3(p.pitch),
      health: Math.ceil(p.health),
      ammo: p.ammoPerWeapon[p.currentSlot],
      slot: p.currentSlot,
      weaponKey: p.inventory[p.currentSlot].key,
      reloading: p.reloadingSlot >= 0,
      kills: p.kills,
      deaths: p.deaths,
      streak: p.streak,
      alive: p.alive,
      protected: now < p.spawnProtectedUntil,
      ping: Math.round(p.rttMs),
    }));
    this.emit("state:update", { t: now, players: snapshot, roundTimeRemaining });
  }

  destroy() {
    this.isDestroyed = true;
    this.matchOver = true;
    clearInterval(this.tickInterval);
    if (this.intermissionTimer) clearTimeout(this.intermissionTimer);
  }
}

// ---------- vector math helpers ----------

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function raySphereIntersect(origin: Vec3, dir: Vec3, center: Vec3, radius: number, maxDist: number): number | null {
  const oc = { x: origin.x - center.x, y: origin.y - center.y, z: origin.z - center.z };
  const b = oc.x * dir.x + oc.y * dir.y + oc.z * dir.z;
  const c = oc.x * oc.x + oc.y * oc.y + oc.z * oc.z - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0 || t > maxDist) return null;
  return t;
}
