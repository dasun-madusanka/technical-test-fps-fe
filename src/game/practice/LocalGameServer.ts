import * as THREE from "three";
import type { Socket } from "socket.io-client";
import { GameRoom } from "./sim/GameRoom";
import { WEAPON_PROFILES } from "./sim/weapons";
import {
  ARENA_SPAWN_POINTS,
  EYE_HEIGHT,
  isRayBlockedByColliders,
  resolveMovementCollision,
  PLAYER_RADIUS,
  BOUNDARY_LIMIT,
} from "../arena/ArenaLayout";

/**
 * Offline "Bot Training". Runs the real server room logic in the browser and
 * exposes it through an object that quacks like a socket.io client socket, so
 * the exact same MultiplayerArena engine, HUD and effects are used.
 */

export type BotDifficulty = "easy" | "normal" | "hard";

export interface PracticeOptions {
  bots: number;
  difficulty: BotDifficulty;
  scoreLimit: number;
  roundMinutes: number;
}

export const DEFAULT_PRACTICE: PracticeOptions = { bots: 4, difficulty: "normal", scoreLimit: 20, roundMinutes: 5 };

const PLAYER_ID = "local-player";
const BOT_NAMES = ["Rex", "Nova", "Bolt", "Kira", "Tank", "Viper", "Ghost", "Echo"];

const DIFFICULTY = {
  easy: { reactionMs: 700, aimError: 0.085, sightRange: 26, speed: 3.6, headChance: 0.05, burst: 3 },
  normal: { reactionMs: 420, aimError: 0.045, sightRange: 34, speed: 4.4, headChance: 0.15, burst: 5 },
  hard: { reactionMs: 240, aimError: 0.024, sightRange: 45, speed: 5.2, headChance: 0.3, burst: 8 },
} as const;

type Handler = (...args: unknown[]) => void;

interface BotBrain {
  id: string;
  waypoint: { x: number; z: number };
  lastPos: { x: number; z: number };
  stuckFor: number;
  targetId: string | null;
  seenAt: number;
  strafe: number;
  strafeUntil: number;
  burstLeft: number;
  pauseUntil: number;
  weaponSlot: number;
}

export class LocalGameSocket {
  connected = true;
  active = true;
  id = "local";
  private handlers = new Map<string, Set<Handler>>();
  private room: GameRoom | null = null;
  private bots: BotBrain[] = [];
  private botTimer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  private username: string;
  private opts: PracticeOptions;

  constructor(username: string, opts: PracticeOptions = DEFAULT_PRACTICE) {
    this.username = username;
    this.opts = opts;
  }

  /** The id the HUD should treat as "me". */
  static get playerId() {
    return PLAYER_ID;
  }

  // ------------------------------------------------ socket.io-like surface

  on(event: string, fn: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(fn);
    return this;
  }

  once(event: string, fn: Handler) {
    const wrap: Handler = (...a) => {
      this.off(event, wrap);
      fn(...a);
    };
    return this.on(event, wrap);
  }

  off(event: string, fn?: Handler) {
    if (!fn) this.handlers.delete(event);
    else this.handlers.get(event)?.delete(fn);
    return this;
  }

  removeAllListeners() {
    this.handlers.clear();
    return this;
  }

  get volatile() {
    return this;
  }

  timeout() {
    return { emit: (event: string, data: unknown, cb: (err: Error | null, res?: unknown) => void) => this.emit(event, data, (res: unknown) => cb(null, res)) };
  }

  connect() {
    return this;
  }

  disconnect() {
    this.shutdown();
    return this;
  }

  /** client -> "server" */
  emit(event: string, ...args: unknown[]) {
    const data = args[0];
    const ack = args.find((a) => typeof a === "function") as ((r: unknown) => void) | undefined;
    switch (event) {
      case "arena:join":
      case "queue:join":
        this.startRoom(data);
        break;
      case "player:move":
        this.room?.updateMovement(PLAYER_ID, data);
        break;
      case "player:shoot":
        this.room?.handleShoot(PLAYER_ID, data);
        break;
      case "player:reload":
        this.room?.reload(PLAYER_ID);
        break;
      case "player:switchWeapon":
        this.room?.switchWeapon(PLAYER_ID, (data as { slot?: unknown })?.slot);
        break;
      case "net:ping":
        ack?.({ clientTime: data, serverTime: Date.now() });
        break;
      case "net:rtt":
        this.room?.setRtt(PLAYER_ID, 0);
        break;
      case "room:leave":
      case "queue:leave":
        this.shutdown();
        break;
    }
    return this;
  }

  /** "server" -> client (async, like a network hop) */
  private dispatch(event: string, payload: unknown) {
    // Resolve listeners at delivery time: the client may still be registering
    // handlers in the same tick it asked to join (exactly like a real socket).
    setTimeout(() => {
      const set = this.handlers.get(event);
      if (set) for (const fn of [...set]) fn(payload);
    }, 0);
  }

  // ------------------------------------------------ room + bots

  private startRoom(data: unknown) {
    if (this.room) {
      this.dispatch("match:found", { ...this.room.describe(), mode: "practice" });
      return;
    }
    const room = new GameRoom(
      "practice",
      (event, payload) => {
        if (event === "match:found" || event === "round:start") {
          this.dispatch(event, { ...(payload as object), mode: "practice" });
        } else {
          this.dispatch(event, payload);
        }
      },
      "arena",
      { scoreLimit: this.opts.scoreLimit, roundDurationSec: this.opts.roundMinutes * 60 },
    );
    this.room = room;
    room.addPlayer(PLAYER_ID, "local", this.username, 0, (data as { inventory?: unknown })?.inventory);
    room.setRtt(PLAYER_ID, 0);

    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < Math.min(7, Math.max(1, this.opts.bots)); i++) {
      const id = `bot-${i}`;
      const loadout = [Math.random() < 0.25 ? "sniper" : "rifle", "pistol", "knife"].map((key) => ({ key }));
      const p = room.addPlayer(id, "bot", `BOT ${names[i % names.length]}`, i + 1, loadout);
      room.setRtt(id, 0);
      this.bots.push({
        id,
        waypoint: this.randomWaypoint(),
        lastPos: { x: p.x, z: p.z },
        stuckFor: 0,
        targetId: null,
        seenAt: 0,
        strafe: 1,
        strafeUntil: 0,
        burstLeft: 0,
        pauseUntil: 0,
        weaponSlot: 0,
      });
    }
    this.startedAt = Date.now();
    this.botTimer = setInterval(() => this.thinkAll(), 50);
    this.dispatch("match:found", { ...room.describe(), mode: "practice" });
  }

  private randomWaypoint() {
    const sp = ARENA_SPAWN_POINTS[Math.floor(Math.random() * ARENA_SPAWN_POINTS.length)];
    return { x: sp.x + (Math.random() - 0.5) * 4, z: sp.z + (Math.random() - 0.5) * 4 };
  }

  private thinkAll() {
    const room = this.room;
    if (!room || room.isMatchOver || room.isDestroyed) return;
    const now = Date.now();
    const dt = 0.05;
    const cfg = DIFFICULTY[this.opts.difficulty];

    for (const bot of this.bots) {
      const me = room.players.get(bot.id);
      if (!me || !me.alive) {
        bot.targetId = null;
        continue;
      }

      // ---------------- perception: nearest visible enemy
      let best: { id: string; x: number; y: number; z: number; d: number } | null = null;
      for (const other of room.players.values()) {
        if (other.id === bot.id || !other.alive) continue;
        const dx = other.x - me.x;
        const dz = other.z - me.z;
        const d = Math.hypot(dx, dz);
        if (d > cfg.sightRange) continue;
        // field of view ~200° unless they shot recently (bots "hear" gunfire)
        const facing = { x: -Math.sin(me.yaw), z: -Math.cos(me.yaw) };
        const dot = (facing.x * dx + facing.z * dz) / Math.max(0.001, d);
        const heard = now - other.lastShotTime < 1200 && d < cfg.sightRange * 0.8;
        if (dot < -0.17 && !heard) continue;
        const dir = { x: dx / d, y: 0, z: dz / d };
        if (isRayBlockedByColliders({ x: me.x, y: EYE_HEIGHT, z: me.z }, dir, d)) continue;
        if (!best || d < best.d) best = { id: other.id, x: other.x, y: other.y, z: other.z, d };
      }

      if (best && best.id !== bot.targetId) {
        bot.targetId = best.id;
        bot.seenAt = now; // reaction timer starts
      } else if (!best) {
        bot.targetId = null;
      }

      // ---------------- movement
      let mx = 0;
      let mz = 0;
      let yaw = me.yaw;
      if (best) {
        const dx = best.x - me.x;
        const dz = best.z - me.z;
        yaw = Math.atan2(-dx, -dz);
        // keep a fighting distance and strafe
        const ideal = room.players.get(bot.id)!.inventory[me.currentSlot].key === "sniper" ? 22 : 11;
        const toward = best.d > ideal + 3 ? 1 : best.d < ideal - 4 ? -0.6 : 0;
        if (now > bot.strafeUntil) {
          bot.strafe = Math.random() < 0.5 ? -1 : 1;
          bot.strafeUntil = now + 500 + Math.random() * 900;
        }
        const fx = dx / best.d;
        const fz = dz / best.d;
        mx = fx * toward + -fz * bot.strafe * 0.8;
        mz = fz * toward + fx * bot.strafe * 0.8;
      } else {
        const dx = bot.waypoint.x - me.x;
        const dz = bot.waypoint.z - me.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.2) bot.waypoint = this.randomWaypoint();
        else {
          mx = dx / d;
          mz = dz / d;
          yaw = Math.atan2(-dx, -dz);
        }
      }
      const len = Math.hypot(mx, mz);
      const next = new THREE.Vector3(me.x, EYE_HEIGHT, me.z);
      if (len > 0.01) {
        const speed = cfg.speed * (best ? 0.85 : 1);
        next.x += (mx / len) * speed * dt;
        next.z += (mz / len) * speed * dt;
        resolveMovementCollision(next, PLAYER_RADIUS, 2);
        next.x = THREE.MathUtils.clamp(next.x, -BOUNDARY_LIMIT, BOUNDARY_LIMIT);
        next.z = THREE.MathUtils.clamp(next.z, -BOUNDARY_LIMIT, BOUNDARY_LIMIT);
      }
      // unstick
      const moved = Math.hypot(next.x - bot.lastPos.x, next.z - bot.lastPos.z);
      bot.stuckFor = moved < 0.02 && len > 0.01 ? bot.stuckFor + dt : 0;
      if (bot.stuckFor > 0.8) {
        bot.waypoint = this.randomWaypoint();
        bot.strafe *= -1;
        bot.stuckFor = 0;
      }
      bot.lastPos = { x: next.x, z: next.z };
      room.updateMovement(bot.id, { x: next.x, y: EYE_HEIGHT, z: next.z, yaw, pitch: 0 });

      // ---------------- combat
      if (!best) continue;
      if (now - this.startedAt < 2500) continue; // grace period at match start
      if (now - bot.seenAt < cfg.reactionMs) continue;
      if (now < bot.pauseUntil) continue;

      const weaponIdx = me.currentSlot;
      const weapon = me.inventory[weaponIdx];
      if (me.ammoPerWeapon[weaponIdx] <= 0) {
        room.reload(bot.id);
        continue;
      }
      // close range: pull the shotgun; otherwise primary
      const wantSlot = best.d < 7 ? 2 : 0;
      if (wantSlot !== me.currentSlot && me.reloadingSlot < 0 && Math.random() < 0.05) {
        room.switchWeapon(bot.id, wantSlot);
        continue;
      }
      if (now - me.lastShotTime < 60000 / weapon.fireRate + 10) continue;

      const aimHead = Math.random() < cfg.headChance;
      const targetY = (best.y - EYE_HEIGHT) + (aimHead ? 1.38 : 0.95);
      const err = cfg.aimError * (1 + best.d / 40);
      const dir = new THREE.Vector3(best.x - me.x, targetY - EYE_HEIGHT, best.z - me.z).normalize();
      dir.x += (Math.random() - 0.5) * 2 * err;
      dir.y += (Math.random() - 0.5) * 2 * err * 0.6;
      dir.z += (Math.random() - 0.5) * 2 * err;
      dir.normalize();
      const pellets =
        weapon.pellets > 1
          ? Array.from({ length: weapon.pellets }, () =>
              dir
                .clone()
                .add(new THREE.Vector3((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12))
                .normalize(),
            )
          : undefined;
      room.handleShoot(bot.id, {
        origin: { x: me.x, y: EYE_HEIGHT, z: me.z },
        direction: { x: dir.x, y: dir.y, z: dir.z },
        pellets,
      });
      bot.burstLeft -= 1;
      if (bot.burstLeft <= 0) {
        bot.burstLeft = cfg.burst + Math.floor(Math.random() * 3);
        if (WEAPON_PROFILES[weapon.key]?.fireRate > 200) bot.pauseUntil = now + 250 + Math.random() * 350;
      }
    }
  }

  private shutdown() {
    if (this.botTimer) clearInterval(this.botTimer);
    this.botTimer = null;
    this.room?.destroy();
    this.room = null;
    this.bots = [];
    this.connected = false;
  }

  asSocket(): Socket {
    return this as unknown as Socket;
  }
}
