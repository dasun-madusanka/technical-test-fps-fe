import * as THREE from "three";
import { Socket } from "socket.io-client";
import { GameSettings, WeaponInventory, DEFAULT_SETTINGS } from "@/game/types";
import {
  gameAssets,
  ASSET_PATHS,
  CharacterInstance,
  pickCharacterPath,
  WEAPON_ASSET_BY_KEY,
  attachWeaponToCharacter,
  createMuzzleFlashSprite,
  spawnTracer,
  spawnBulletImpact,
  updateBulletImpact,
  BulletImpact,
  createPlayerNametag,
  drawNametagCanvas,
  PlayerNametag,
  spawnDamageIndicator,
  updateDamageIndicator,
  DamageIndicator,
} from "./assets/GameAssets";
import {
  PROPS_LAYOUT,
  STREET_TILES,
  ARENA_COLLIDERS,
  resolveMovementCollision,
  getSafeSpawnPoint,
  ARENA_HALF_SIZE,
  BOUNDARY_LIMIT,
  EYE_HEIGHT,
  PLAYER_RADIUS,
} from "./arena/ArenaLayout";
import { soundManager, weaponSound } from "./audio/SoundManager";
import { WeaponProfile, inventoryToProfiles } from "./weapons";
import {
  ClientSettings,
  getClientSettings,
  subscribeClientSettings,
  QUALITY_PRESETS,
} from "./settings/clientSettings";

// ------------------------------------------------------------------ types

export type GameMode = "arena" | "duel" | "private" | "practice";

export interface LeaderboardEntry {
  id: string;
  username: string;
  kills: number;
  deaths: number;
  health: number;
  alive: boolean;
  isMe: boolean;
  streak: number;
  ping: number;
}

export interface KillFeedEntry {
  id: number;
  killer: string;
  victim: string;
  weaponKey: string;
  headshot: boolean;
  killerIsMe: boolean;
  victimIsMe: boolean;
  /** free text system message (streak notices) when set */
  text?: string;
}

export interface MatchResultEntry {
  userId: string;
  username: string;
  kills: number;
  deaths: number;
  headshots?: number;
  damage?: number;
  bestStreak?: number;
  won: boolean;
  rank: number;
  weapons: { weaponKey: string; kills: number }[];
}

export interface MatchEndResults {
  winnerId: string;
  winnerUsername: string;
  results: MatchResultEntry[];
}

export interface WeaponSlotState {
  key: string;
  name: string;
  ammo: number;
  magazineSize: number;
}

export interface MultiplayerState {
  connectionStatus: "connecting" | "queued" | "matched" | "reconnecting" | "disconnected" | "error";
  errorMessage?: string;
  mode: GameMode;
  scoreLimit: number;
  myHealth: number;
  myAmmo: number;
  magazineSize: number;
  isReloading: boolean;
  reloadStartedAt: number;
  reloadDurationMs: number;
  currentSlot: number;
  weapons: WeaponSlotState[];
  isAiming: boolean;
  scopeActive: boolean;
  isSprinting: boolean;
  spawnProtected: boolean;
  myKills: number;
  myDeaths: number;
  myStreak: number;
  myScore: number;
  opponentUsername: string;
  opponentHealth: number;
  opponentKills: number;
  isDead: boolean;
  respawnCountdown: number;
  killedBy: { username: string; weaponKey: string; headshot: boolean; distance: number } | null;
  killFeed: KillFeedEntry[];
  matchOver: boolean;
  won: boolean;
  weaponBreakdown: { weaponKey: string; kills: number }[];
  leaderboard: LeaderboardEntry[];
  arenaWinner: string | null;
  roundTimeRemaining?: number;
  roundNumber: number;
  nextRoundIn: number;
  matchResults?: MatchEndResults | null;
  ping: number;
  fps: number;
}

/** Short-lived visual/audio events the HUD animates (not part of React state). */
export type GameEvent =
  | { type: "hitmarker"; kind: "hit" | "head" | "kill" | "blocked" }
  | { type: "damageTaken"; angle: number; amount: number }
  | { type: "announce"; title: string; subtitle?: string; tone: "gold" | "red" | "blue" | "white" }
  | { type: "points"; amount: number; label: string };

type StateListener = (state: MultiplayerState) => void;
type EventListener = (e: GameEvent) => void;

export type ControlSettings = GameSettings & { aimSens?: number };

interface Snapshot {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface RemotePlayer {
  id: string;
  character: CharacterInstance;
  buffer: Snapshot[];
  weaponModel: THREE.Object3D | null;
  muzzleFlash: THREE.Sprite;
  muzzleTimer: number;
  nametag: PlayerNametag;
  shield: THREE.Mesh;
  currentWeaponKey: string;
  username: string;
  lastHealth: number;
  lastReloading: boolean;
  moving: boolean;
  lastY: number;
  wasAlive: boolean;
  lastFiredAt: number;
  renderPos: THREE.Vector3;
}

interface ServerPlayer {
  id: string;
  username: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch?: number;
  health: number;
  ammo: number;
  slot?: number;
  weaponKey?: string;
  reloading?: boolean;
  kills: number;
  deaths: number;
  streak?: number;
  alive: boolean;
  protected?: boolean;
  ping?: number;
}

interface MatchFoundPayload {
  roomId: string;
  mode?: GameMode;
  scoreLimit?: number;
  roundTimeRemaining?: number;
  roundNumber?: number;
  serverTime?: number;
  intermission?: number;
  players?: { id: string; username: string; x?: number; y?: number; z?: number; yaw?: number }[];
}

// ------------------------------------------------------------------ tuning

const WALK_SPEED = 5.4;
const SPRINT_SPEED = 7.6;
const ADS_SPEED = 3.3;
const GROUND_ACCEL = 60;
const GROUND_FRICTION = 12;
const AIR_ACCEL = 10;
const GRAVITY = -20;
const JUMP_SPEED = 7;
const COYOTE_TIME = 0.1;
const JUMP_BUFFER = 0.12;
const MOVE_SEND_INTERVAL_MS = 50;
const INTERP_DELAY_MS = 100; // must match server lag compensation
const SWITCH_TIME_MS = 320;
const RELOAD_SLACK_MS = 70; // server finishes reloads on its 50ms tick
const BASE_SENS = 0.0022;
const MAX_FEED = 6;

const MULTI_KILL_NAMES: Record<number, string> = {
  2: "DOUBLE KILL",
  3: "TRIPLE KILL",
  4: "QUAD KILL",
  5: "RAMPAGE",
};
const STREAK_NAMES: Record<number, string> = {
  3: "KILLING SPREE",
  5: "UNSTOPPABLE",
  7: "DOMINATING",
  10: "GODLIKE",
  15: "LEGENDARY",
};

export function createInitialMultiplayerState(mode: GameMode = "arena"): MultiplayerState {
  return {
    connectionStatus: "connecting",
    mode,
    scoreLimit: mode === "arena" ? 30 : mode === "practice" ? 20 : 10,
    myHealth: 100,
    myAmmo: 30,
    magazineSize: 30,
    isReloading: false,
    reloadStartedAt: 0,
    reloadDurationMs: 0,
    currentSlot: 0,
    weapons: [],
    isAiming: false,
    scopeActive: false,
    isSprinting: false,
    spawnProtected: false,
    myKills: 0,
    myDeaths: 0,
    myStreak: 0,
    myScore: 0,
    opponentUsername: "",
    opponentHealth: 100,
    opponentKills: 0,
    isDead: false,
    respawnCountdown: 0,
    killedBy: null,
    killFeed: [],
    matchOver: false,
    won: false,
    weaponBreakdown: [],
    leaderboard: [],
    arenaWinner: null,
    roundTimeRemaining: mode === "arena" || mode === "practice" ? 300 : undefined,
    roundNumber: 1,
    nextRoundIn: 0,
    matchResults: null,
    ping: 0,
    fps: 0,
  };
}

function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ------------------------------------------------------------------ class

export class MultiplayerArena {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sun!: THREE.DirectionalLight;
  private clock = new THREE.Clock();
  private animationId = 0;
  private canvas: HTMLCanvasElement;
  private running = false;
  private disposed = false;
  private socket: Socket;
  private mode: GameMode;
  private roomCode?: string;

  // player physics / view
  private pos = new THREE.Vector3(0, EYE_HEIGHT, 0);
  private velocity = new THREE.Vector3();
  private verticalVelocity = 0;
  private isGrounded = true;
  private lastGroundedAt = 0;
  private jumpQueuedAt = -1;
  private yaw = 0;
  private pitch = 0;
  private recoilRecover = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private landDip = 0;
  private bobPhase = 0;
  private bobAmount = 0;
  private currentFov = 80;
  private adsBlend = 0;
  private sprintBlend = 0;
  private swayX = 0;
  private swayY = 0;
  private mouseDX = 0;
  private mouseDY = 0;
  private deathCamTimer = 0;
  private deathRoll = 0;
  private targetDeathRoll = 0;
  private killerPos: THREE.Vector3 | null = null;
  private keys: Record<string, boolean> = {};
  private fireHeld = false;
  private firePressedAt = -1;
  private adsHeld = false;
  private adsToggled = false;
  private sprintLockUntil = 0;
  private sprintOutUntil = 0;
  private roomId: string | null = null;
  private bloom = 0;

  // weapons
  private loadout: WeaponProfile[];
  private ammoPerWeapon: number[];
  private currentSlot = 0;
  private lastSlot = 1;
  private lastShotTime = 0;
  private switchReadyAt = 0;
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;
  private reloadingSlot = -1;
  private weaponRig = new THREE.Group();
  private weaponModels: THREE.Object3D[] = [];
  private weaponRestPosition = new THREE.Vector3(0.28, -0.24, -0.55);
  private weaponAdsPosition = new THREE.Vector3(0, -0.17, -0.42);
  private weaponRestRotation = new THREE.Euler(0, Math.PI, 0);
  private viewKick = 0;
  private viewKickRot = 0;
  private muzzleFlash!: THREE.Sprite;
  private muzzleLight!: THREE.PointLight;
  private muzzleFlashTimer = 0;
  private tracers: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
  private bulletImpacts: BulletImpact[] = [];
  private damageIndicators: DamageIndicator[] = [];
  private decals: { mesh: THREE.Mesh; life: number }[] = [];
  private decalGeo = new THREE.CircleGeometry(0.05, 8);
  private decalMat = new THREE.MeshBasicMaterial({
    color: 0x111111,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  private assetsReady: Promise<void>;
  private lastServerAmmoSync = 0;

  // world
  private remotePlayers = new Map<string, RemotePlayer>();
  private pendingSpawns = new Set<string>();
  private obstacles: THREE.Object3D[] = [];
  private boundaryWalls: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private serverTimeOffset: number | null = null;

  // networking
  private lastMoveSent = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private socketHandlers: [string, (...args: any[]) => void][] = [];

  // settings
  private controls: ControlSettings;
  private client: ClientSettings = getClientSettings();
  private unsubSettings: () => void;

  // HUD plumbing
  private state: MultiplayerState;
  private onState: StateListener;
  private eventListeners = new Set<EventListener>();
  private myUserId: string | null = null;
  private feedId = 0;
  private totalKillsSeen = 0;
  private respawnInterval: ReturnType<typeof setInterval> | null = null;
  private heartbeatAt = 0;
  private fpsFrames = 0;
  private fpsLastAt = 0;
  private lastLeaderboardKey = "";
  private minimap: HTMLCanvasElement | null = null;
  private minimapBase: HTMLCanvasElement | null = null;
  private minimapLastDraw = 0;
  private remoteMarkers = new Map<string, { x: number; z: number; t: number }>();

  constructor(
    canvas: HTMLCanvasElement,
    socket: Socket,
    onState: StateListener,
    roomCode?: string,
    inventory?: WeaponInventory,
    settings: ControlSettings = DEFAULT_SETTINGS,
    isPublicArena = false,
  ) {
    this.canvas = canvas;
    this.onState = onState;
    this.socket = socket;
    this.roomCode = roomCode;
    this.mode = isPublicArena ? "arena" : roomCode ? "private" : "duel";
    this.controls = { ...DEFAULT_SETTINGS, ...settings };
    this.loadout = inventoryToProfiles(inventory);
    this.ammoPerWeapon = this.loadout.map((w) => w.magazineSize);
    this.state = createInitialMultiplayerState(this.mode);
    this.state.weapons = this.weaponSlotsState();
    this.state.myAmmo = this.ammoPerWeapon[0];
    this.state.magazineSize = this.loadout[0].magazineSize;

    const preset = QUALITY_PRESETS[this.client.quality];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: preset.antialias,
      powerPreference: "high-performance",
    });
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8fd0f0);
    this.scene.fog = new THREE.Fog(0x9fdcff, 40, 100);

    this.currentFov = this.client.fov;
    this.camera = new THREE.PerspectiveCamera(this.currentFov, canvas.clientWidth / canvas.clientHeight, 0.05, 400);
    // layer 1 = render-only helpers (nametags, shields, flashes) that bullets must ignore
    this.camera.layers.enable(1);
    this.raycaster.camera = this.camera;

    const startSpawn = getSafeSpawnPoint();
    this.pos.set(startSpawn.x, EYE_HEIGHT, startSpawn.z);
    this.yaw = startSpawn.yaw;
    this.applyCameraTransform();

    this.camera.add(this.weaponRig);
    this.scene.add(this.camera);
    soundManager.attachListener(this.camera);

    this.muzzleFlash = createMuzzleFlashSprite();
    this.muzzleFlash.position.set(this.weaponRestPosition.x, this.weaponRestPosition.y + 0.03, this.weaponRestPosition.z - 0.5);
    this.weaponRig.add(this.muzzleFlash);
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 6, 2);
    this.muzzleLight.position.copy(this.muzzleFlash.position);
    this.weaponRig.add(this.muzzleLight);

    this.assetsReady = Promise.all([this.loadLocalWeapons(), this.loadEnvironmentProps(), soundManager.preloadAll()]).then(
      () => undefined,
    );

    this.buildArena();
    this.setupLights();
    this.applyGraphics();

    this.unsubSettings = subscribeClientSettings((s) => {
      const qualityChanged = s.quality !== this.client.quality || s.shadows !== this.client.shadows;
      this.client = s;
      this.applyGraphics(qualityChanged);
    });

    window.addEventListener("resize", this.handleResize);
    canvas.addEventListener("mousedown", this.handleMouseDown);
    document.addEventListener("mouseup", this.handleMouseUp);
    document.addEventListener("mousemove", this.handleMouseMove);
    document.addEventListener("keydown", this.handleKeyDown);
    document.addEventListener("keyup", this.handleKeyUp);
    document.addEventListener("pointerlockchange", this.handlePointerLockChange);
    canvas.addEventListener("wheel", this.handleWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.preventDefault);
    window.addEventListener("blur", this.clearInput);

    this.registerSocketHandlers();
    this.startPing();
    this.emitState();
    // dev-only handle for debugging / automated play-tests
    if (process.env.NODE_ENV !== "production") (window as unknown as { __arena?: MultiplayerArena }).__arena = this;
  }

  // ---------------------------------------------------------------- public API

  setMyUserId(userId: string) {
    this.myUserId = userId;
  }

  getState() {
    return this.state;
  }

  subscribeEvents(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /** Live-update DB backed control settings (sensitivity, key bindings). */
  updateControls(settings: Partial<ControlSettings>) {
    this.controls = { ...this.controls, ...settings };
  }

  attachMinimap(canvas: HTMLCanvasElement | null) {
    this.minimap = canvas;
    if (canvas && !this.minimapBase) this.buildMinimapBase();
  }

  requestPointerLock() {
    if (this.state.matchOver) return;
    // unadjustedMovement = raw mouse input (no OS acceleration) where supported.
    const el = this.canvas as HTMLCanvasElement & {
      requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
    };
    const plain = () => {
      try {
        const r = el.requestPointerLock() as Promise<void> | void;
        if (r && typeof r.catch === "function") r.catch(() => {});
      } catch {
        /* lock refused (e.g. user just pressed Esc) — they can click again */
      }
    };
    try {
      const res = el.requestPointerLock({ unadjustedMovement: true });
      // unadjustedMovement is unsupported on some OS/browsers: fall back to a normal lock
      if (res && typeof (res as Promise<void>).catch === "function") (res as Promise<void>).catch(plain);
    } catch {
      plain();
    }
  }

  // ---------------------------------------------------------------- assets

  private async loadEnvironmentProps() {
    const uniqueKeys = Array.from(
      new Set([...STREET_TILES.map((t) => t.assetKey), ...PROPS_LAYOUT.map((p) => p.assetKey)]),
    ) as (keyof typeof ASSET_PATHS)[];

    const loadedBases = await Promise.all(
      uniqueKeys.map(async (key) => {
        try {
          const base = await gameAssets.loadProp(ASSET_PATHS[key]);
          return [key, base] as const;
        } catch {
          console.warn(`[assets] failed to load ${key}`);
          return [key, null] as const;
        }
      }),
    );
    if (this.disposed) return;
    const baseMap = new Map<string, THREE.Group | null>(loadedBases);

    for (const tile of STREET_TILES) {
      const base = baseMap.get(tile.assetKey);
      if (!base) continue;
      const mesh = gameAssets.spawnProp(base);
      mesh.position.set(tile.x, tile.y, tile.z);
      mesh.rotation.y = tile.rotationY;
      mesh.traverse((o) => {
        o.receiveShadow = true;
        o.castShadow = false;
      });
      this.scene.add(mesh);
    }

    for (const prop of PROPS_LAYOUT) {
      const base = baseMap.get(prop.assetKey);
      if (!base) continue;
      const model = gameAssets.spawnProp(base);
      model.position.set(prop.x, prop.y, prop.z);
      model.rotation.y = prop.rotationY;
      if (prop.scale) model.scale.setScalar(prop.scale);
      model.traverse((o) => {
        o.castShadow = !!prop.collider;
        o.receiveShadow = true;
      });
      this.scene.add(model);
      if (prop.collider) this.obstacles.push(model);
    }
  }

  private async loadLocalWeapons() {
    const bases = await Promise.all(
      this.loadout.map((w) => gameAssets.loadProp(WEAPON_ASSET_BY_KEY[w.key] ?? ASSET_PATHS.rifleWeapon)),
    );
    if (this.disposed) return;
    this.weaponModels = bases.map((base, i) => {
      const model = gameAssets.spawnProp(base);
      model.scale.setScalar(0.9);
      model.position.copy(this.weaponRestPosition);
      model.rotation.copy(this.weaponRestRotation);
      model.visible = i === this.currentSlot;
      model.traverse((o) => {
        o.castShadow = false;
        o.receiveShadow = false;
        o.renderOrder = 10;
        o.frustumCulled = false;
      });
      this.weaponRig.add(model);
      return model;
    });
  }

  // ---------------------------------------------------------------- settings / graphics

  private applyGraphics(rebuildMaterials = false) {
    const preset = QUALITY_PRESETS[this.client.quality];
    const ratio = Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap) * this.client.renderScale;
    this.renderer.setPixelRatio(Math.max(0.4, ratio));
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight, false);
    const shadows = this.client.shadows && this.client.quality !== "low";
    this.renderer.shadowMap.enabled = shadows;
    if (this.sun) {
      this.sun.castShadow = shadows;
      if (this.sun.shadow.mapSize.x !== preset.shadowMap) {
        this.sun.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
    }
    if (rebuildMaterials) {
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        (Array.isArray(m) ? m : [m]).forEach((mat) => (mat.needsUpdate = true));
      });
    }
    this.scene.fog = new THREE.Fog(0x9fdcff, this.client.quality === "low" ? 30 : 40, this.client.quality === "low" ? 70 : 100);
  }

  // ---------------------------------------------------------------- socket

  private on<T extends unknown[]>(event: string, handler: (...args: T) => void) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const h = handler as (...args: any[]) => void;
    this.socket.on(event, h);
    this.socketHandlers.push([event, h]);
  }

  private registerSocketHandlers() {
    const startFlow = () => {
      if (this.disposed) return;
      if (this.state.connectionStatus !== "matched") this.updateState({ connectionStatus: "queued" });
      const inventory = this.loadout.map((w) => ({ key: w.key }));
      if (this.mode === "arena") this.socket.emit("arena:join", { inventory });
      else if (this.roomCode) this.socket.emit("match:enter", { roomCode: this.roomCode });
      else if (this.roomId) this.socket.emit("match:enter", { roomCode: this.roomId });
      else if (this.state.connectionStatus !== "matched") this.socket.emit("queue:join", { inventory });
    };

    if (this.socket.connected) startFlow();
    // also re-join automatically after a reconnect
    this.on("connect", startFlow);

    this.on("connect_error", (err: Error) =>
      this.updateState({
        connectionStatus: this.state.connectionStatus === "matched" ? "reconnecting" : "error",
        errorMessage: err?.message,
      }),
    );
    this.on("room:error", (data?: { message?: string; soft?: boolean }) => {
      if (data?.soft) return;
      this.updateState({ connectionStatus: "error", errorMessage: data?.message });
    });
    this.on("queue:waiting", () => this.updateState({ connectionStatus: "queued" }));
    this.on("server:shutdown", () => this.updateState({ connectionStatus: "reconnecting" }));

    this.on("match:found", (data?: MatchFoundPayload) => {
      if (data?.serverTime) this.serverTimeOffset = data.serverTime - Date.now();
      if (data?.roomId) this.roomId = data.roomId;
      const firstTime = this.state.connectionStatus !== "matched";
      this.updateState({
        connectionStatus: "matched",
        mode: data?.mode ?? this.mode,
        scoreLimit: data?.scoreLimit ?? this.state.scoreLimit,
        roundTimeRemaining: data?.roundTimeRemaining ?? this.state.roundTimeRemaining,
        roundNumber: data?.roundNumber ?? 1,
        nextRoundIn: data?.intermission ?? 0,
      });
      const me = data?.players?.find((p) => p.id === this.myUserId);
      if (me && me.x !== undefined && me.z !== undefined && firstTime) {
        this.pos.set(me.x, EYE_HEIGHT, me.z);
        this.yaw = me.yaw ?? 0;
        this.pitch = 0;
      }
      if (firstTime && this.mode !== "arena") {
        this.announce("FIGHT!", `First to ${this.state.scoreLimit} kills wins`, "gold");
        soundManager.synth("go");
      }
      this.start();
    });

    this.on("round:start", (data?: MatchFoundPayload) => {
      this.clearReload();
      this.ammoPerWeapon = this.loadout.map((w) => w.magazineSize);
      this.updateState({
        matchOver: false,
        won: false,
        myKills: 0,
        myDeaths: 0,
        myStreak: 0,
        myScore: 0,
        killFeed: [],
        matchResults: null,
        arenaWinner: null,
        nextRoundIn: 0,
        roundNumber: data?.roundNumber ?? this.state.roundNumber + 1,
        roundTimeRemaining: data?.roundTimeRemaining,
        weapons: this.weaponSlotsState(),
      });
      this.totalKillsSeen = 0;
      this.announce(`ROUND ${data?.roundNumber ?? ""}`.trim(), "Scores reset — go!", "gold");
      soundManager.synth("go");
    });

    this.on("state:update", (data: { t?: number; players: ServerPlayer[]; roundTimeRemaining?: number }) => {
      if (data.t) {
        const sample = data.t - Date.now();
        this.serverTimeOffset =
          this.serverTimeOffset === null ? sample : this.serverTimeOffset + (sample - this.serverTimeOffset) * 0.05;
      }
      if (data.roundTimeRemaining !== undefined && data.roundTimeRemaining !== this.state.roundTimeRemaining) {
        if (data.roundTimeRemaining <= 10 && data.roundTimeRemaining > 0) soundManager.synth("countdown", 0.6);
        this.updateState({ roundTimeRemaining: data.roundTimeRemaining });
      }
      this.applyStateUpdate(data.t ?? this.serverNow(), data.players);
    });

    this.on("player:fired", (data: { id: string; k: string; o: { x: number; y: number; z: number }; d: { x: number; y: number; z: number } }) => {
      if (data.id === this.myUserId) return;
      const remote = this.remotePlayers.get(data.id);
      this.remoteMarkers.set(data.id, { x: data.o.x, z: data.o.z, t: performance.now() });
      if (!remote || !remote.wasAlive) return;
      remote.lastFiredAt = performance.now();
      if (data.k !== remote.currentWeaponKey) this.swapRemoteWeapon(remote, data.k);
      (remote.muzzleFlash.material as THREE.SpriteMaterial).opacity = 1;
      remote.muzzleTimer = 0.06;
      soundManager.playAt(weaponSound(data.k, "fire"), remote.weaponModel ?? remote.character.model, 0.95, 10);
      // remote tracer from their muzzle towards the first obstacle hit
      const from = new THREE.Vector3();
      remote.muzzleFlash.getWorldPosition(from);
      const dir = new THREE.Vector3(data.d.x, data.d.y, data.d.z).normalize();
      this.raycaster.set(new THREE.Vector3(data.o.x, data.o.y, data.o.z), dir);
      this.raycaster.far = 80;
      const hit = this.raycaster.intersectObjects([...this.obstacles, ...this.boundaryWalls], true)[0];
      const to = hit ? hit.point : from.clone().add(dir.multiplyScalar(60));
      this.addTracer(from, to, 0xffd27a);
    });

    this.on(
      "player:damaged",
      (data: {
        targetId: string;
        byId?: string;
        health: number;
        damage?: number;
        headshot?: boolean;
        blocked?: boolean;
        fromX?: number;
        fromZ?: number;
      }) => {
        if (data.targetId === this.myUserId) {
          if (data.blocked) return;
          this.updateState({ myHealth: data.health });
          this.addShake(0.12 + (data.damage ?? 10) / 220);
          soundManager.play2D("hit_taken", 0.75);
          if (data.fromX !== undefined && data.fromZ !== undefined) {
            this.emitEvent({ type: "damageTaken", angle: this.angleTo(data.fromX, data.fromZ), amount: data.damage ?? 10 });
          }
          return;
        }
        const remote = this.remotePlayers.get(data.targetId);
        if (remote) {
          if (remote.nametag && remote.lastHealth !== data.health) drawNametagCanvas(remote.nametag, remote.username, data.health);
          remote.lastHealth = data.health;
          if (data.health > 0 && remote.wasAlive && !data.blocked) {
            gameAssets.playAction(remote.character, "emote-no", 0.08, true);
            setTimeout(() => {
              if (!remote.wasAlive) return;
              gameAssets.playAction(remote.character, remote.moving ? "sprint" : "holding-right", 0.15);
            }, 350);
          }
        }
        if (data.byId !== this.myUserId) return;
        // ---- my shot connected (server confirmed) ----
        this.updateState({ opponentHealth: data.health });
        if (data.blocked) {
          this.emitEvent({ type: "hitmarker", kind: "blocked" });
          soundManager.synth("shield", 0.7);
          return;
        }
        this.emitEvent({ type: "hitmarker", kind: data.headshot ? "head" : "hit" });
        soundManager.synth(data.headshot ? "headshot" : "hitmarker");
        soundManager.play2D("hit_landed", 0.35);
        if (remote && this.client.damageNumbers && data.damage) {
          const p = remote.character.model.position.clone().add(new THREE.Vector3(0, data.headshot ? 1.6 : 1.1, 0));
          this.damageIndicators.push(spawnDamageIndicator(this.scene, p, data.damage, data.headshot ? "#ff5a36" : "#ffea00"));
        }
      },
    );

    this.on(
      "player:eliminated",
      (data: {
        targetId: string;
        byId: string;
        byUsername?: string;
        targetUsername?: string;
        weaponKey?: string;
        headshot?: boolean;
        distance?: number;
        streak?: number;
        multiKill?: number;
        shutdown?: boolean;
        victimStreak?: number;
        fromX?: number;
        fromZ?: number;
        respawnIn?: number;
      }) => {
        const killerIsMe = data.byId === this.myUserId;
        const victimIsMe = data.targetId === this.myUserId;
        this.pushKillFeed({
          killer: killerIsMe ? "You" : (data.byUsername ?? "Someone"),
          victim: victimIsMe ? "You" : (data.targetUsername ?? "Opponent"),
          weaponKey: data.weaponKey ?? "rifle",
          headshot: !!data.headshot,
          killerIsMe,
          victimIsMe,
        });
        const firstBlood = this.totalKillsSeen === 0;
        this.totalKillsSeen += 1;

        if (victimIsMe) {
          this.killerPos =
            data.fromX !== undefined && data.fromZ !== undefined ? new THREE.Vector3(data.fromX, 1.2, data.fromZ) : null;
          this.updateState({
            killedBy: {
              username: data.byUsername ?? "Unknown",
              weaponKey: data.weaponKey ?? "rifle",
              headshot: !!data.headshot,
              distance: data.distance ?? 0,
            },
            myStreak: 0,
          });
          this.triggerLocalDeath(data.respawnIn ?? 3);
        } else {
          this.triggerRemoteDeath(data.targetId);
        }

        if (killerIsMe) {
          this.updateState({ opponentHealth: 0, myStreak: data.streak ?? this.state.myStreak + 1 });
          this.emitEvent({ type: "hitmarker", kind: "kill" });
          soundManager.play2D("kill_confirm", 0.8);
          soundManager.synth("kill");
          let points = 100;
          this.emitEvent({ type: "points", amount: 100, label: "ELIMINATION" });
          if (data.headshot) {
            points += 50;
            this.emitEvent({ type: "points", amount: 50, label: "HEADSHOT" });
          }
          if (data.shutdown) {
            points += 75;
            this.emitEvent({ type: "points", amount: 75, label: "SHUTDOWN" });
          }
          const multi = data.multiKill ?? 1;
          if (multi >= 2) {
            points += 50 * (multi - 1);
            this.emitEvent({ type: "points", amount: 50 * (multi - 1), label: "MULTI KILL" });
          }
          this.updateState({ myScore: this.state.myScore + points });

          const streak = data.streak ?? 0;
          const streakName = STREAK_NAMES[streak];
          const multiName = MULTI_KILL_NAMES[Math.min(multi, 5)];
          if (firstBlood && this.mode === "arena") this.announce("FIRST BLOOD", undefined, "red");
          else if (multiName) this.announce(multiName, `${multi} kills in a row`, "gold");
          else if (streakName) this.announce(streakName, `${streak} kill streak`, "blue");
          else if (data.shutdown) this.announce("SHUTDOWN", `Ended a ${data.victimStreak}-kill streak`, "red");
          else if (data.headshot) this.announce("HEADSHOT", undefined, "white");
          if (streakName || multiName) soundManager.synth("streak");
        } else if (!victimIsMe) {
          const streakName = STREAK_NAMES[data.streak ?? 0];
          if (streakName && data.byUsername) this.pushSystemFeed(`${data.byUsername} is ${streakName.toLowerCase()}!`);
        }
      },
    );

    this.on("player:respawned", (data: { userId: string; x: number; y: number; z: number; yaw?: number; protectedMs?: number }) => {
      if (data.userId === this.myUserId) this.triggerLocalRespawn(data.x, data.z, data.yaw);
      else this.triggerRemoteRespawn(data.userId, data.x, data.z, data.yaw);
    });

    this.on("room:playerLeft", (data: { userId: string }) => this.removeRemote(data.userId));

    this.on(
      "match:end",
      (data: {
        winnerId: string;
        winnerUsername?: string;
        nextRoundIn?: number;
        results: (Omit<MatchResultEntry, "username" | "rank"> & { username?: string; rank?: number })[];
      }) => {
        const me = data.results.find((r) => r.userId === this.myUserId);
        this.clearInput();
        if (document.pointerLockElement) {
          try {
            document.exitPointerLock();
          } catch {
            /* ignore */
          }
        }
        const formatted: MatchResultEntry[] = (data.results || []).map((r, idx) => ({
          ...r,
          username: r.username || (r.userId === this.myUserId ? "You" : `Player ${idx + 1}`),
          won: !!r.won,
          rank: r.rank ?? idx + 1,
          weapons: r.weapons || [],
        }));
        this.updateState({
          matchOver: true,
          won: !!me?.won,
          myKills: me?.kills ?? this.state.myKills,
          myDeaths: me?.deaths ?? this.state.myDeaths,
          weaponBreakdown: me?.weapons ?? [],
          roundTimeRemaining: 0,
          nextRoundIn: data.nextRoundIn ?? 0,
          arenaWinner: data.winnerUsername ?? null,
          matchResults: {
            winnerId: data.winnerId,
            winnerUsername: data.winnerUsername || (me?.won ? "You" : "Winner"),
            results: formatted,
          },
        });
        soundManager.stopAllLoops();
        soundManager.play2D(me?.won ? "match_win" : "match_lose");
        if (data.nextRoundIn) this.startIntermissionCountdown(data.nextRoundIn);
      },
    );

    this.on("disconnect", (reason: string) => {
      if (this.disposed) return;
      // "io client disconnect" means we closed it on purpose.
      this.updateState({ connectionStatus: reason === "io client disconnect" ? "disconnected" : "reconnecting" });
    });
  }

  private startPing() {
    const ping = () => {
      if (!this.socket.connected) return;
      const sent = performance.now();
      this.socket.timeout(4000).emit("net:ping", Date.now(), (err: Error | null) => {
        if (err) return;
        const rtt = Math.round(performance.now() - sent);
        this.socket.emit("net:rtt", rtt);
        if (Math.abs(rtt - this.state.ping) > 2) this.updateState({ ping: rtt });
      });
    };
    ping();
    this.pingTimer = setInterval(ping, 2000);
  }

  private serverNow() {
    return Date.now() + (this.serverTimeOffset ?? 0);
  }

  // ---------------------------------------------------------------- server state

  private applyStateUpdate(t: number, players: ServerPlayer[]) {
    const leaderboard: LeaderboardEntry[] = players
      .map((p) => ({
        id: p.id,
        username: p.username,
        kills: p.kills,
        deaths: p.deaths,
        health: p.health,
        alive: p.alive,
        isMe: p.id === this.myUserId,
        streak: p.streak ?? 0,
        ping: p.ping ?? 0,
      }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const lbKey = leaderboard.map((e) => `${e.id}:${e.kills}:${e.deaths}:${e.alive ? 1 : 0}:${e.ping}`).join("|");
    if (lbKey !== this.lastLeaderboardKey) {
      this.lastLeaderboardKey = lbKey;
      this.updateState({ leaderboard });
    }

    const activeIds = new Set<string>();
    for (const p of players) {
      if (p.id === this.myUserId) {
        this.reconcileSelf(p);
        continue;
      }
      activeIds.add(p.id);
      const remote = this.remotePlayers.get(p.id);
      if (!remote) {
        if (this.mode !== "arena") this.updateState({ opponentUsername: p.username });
        if (!this.pendingSpawns.has(p.id)) {
          this.pendingSpawns.add(p.id);
          this.spawnRemotePlayer(p);
        }
        continue;
      }

      if (remote.lastHealth !== p.health) {
        drawNametagCanvas(remote.nametag, p.username, p.health);
        remote.lastHealth = p.health;
      }
      remote.shield.visible = !!p.protected && p.alive;

      if (!remote.wasAlive) {
        if (p.alive) this.triggerRemoteRespawn(p.id, p.x, p.z, p.yaw);
      } else if (!p.alive) {
        this.triggerRemoteDeath(p.id);
      } else {
        remote.buffer.push({ t, x: p.x, y: Math.max(0, p.y - EYE_HEIGHT), z: p.z, yaw: p.yaw });
        if (remote.buffer.length > 30) remote.buffer.shift();

        if (p.y > remote.lastY + 0.05 && remote.lastY <= EYE_HEIGHT + 0.05) {
          soundManager.playAt("jump", remote.character.model, 0.5, 8);
        } else if (p.y <= EYE_HEIGHT + 0.01 && remote.lastY > EYE_HEIGHT + 0.05) {
          soundManager.playAt("land", remote.character.model, 0.5, 8);
        }
        remote.lastY = p.y;

        if (p.weaponKey && p.weaponKey !== remote.currentWeaponKey) {
          this.swapRemoteWeapon(remote, p.weaponKey);
          soundManager.playAt("weapon_switch", remote.character.model, 0.4, 6);
        }
        if (p.reloading && !remote.lastReloading) {
          soundManager.playAt(weaponSound(remote.currentWeaponKey, "reload"), remote.character.model, 0.6, 6);
        }
        remote.lastReloading = !!p.reloading;
      }

      if (this.mode !== "arena") this.updateState({ opponentHealth: p.health, opponentKills: p.kills, opponentUsername: p.username });
    }

    for (const id of [...this.remotePlayers.keys()]) if (!activeIds.has(id)) this.removeRemote(id);
  }

  /** Keep local prediction honest against the authoritative server copy. */
  private reconcileSelf(p: ServerPlayer) {
    const patch: Partial<MultiplayerState> = {};
    if (p.health !== this.state.myHealth && !this.state.isDead) patch.myHealth = p.health;
    if (p.kills !== this.state.myKills) patch.myKills = p.kills;
    if (p.deaths !== this.state.myDeaths) patch.myDeaths = p.deaths;
    if (!!p.protected !== this.state.spawnProtected) patch.spawnProtected = !!p.protected;
    if (p.streak !== undefined && p.streak !== this.state.myStreak) patch.myStreak = p.streak;

    const now = performance.now();
    if (
      p.alive &&
      this.reloadingSlot < 0 &&
      !p.reloading &&
      p.slot === this.currentSlot &&
      now - this.lastShotTime > 400 &&
      now - this.lastServerAmmoSync > 300 &&
      p.ammo !== this.ammoPerWeapon[this.currentSlot]
    ) {
      this.lastServerAmmoSync = now;
      this.ammoPerWeapon[this.currentSlot] = p.ammo;
      patch.myAmmo = p.ammo;
      patch.weapons = this.weaponSlotsState();
    }

    // Snap back if the server disagrees a lot with where we think we are.
    if (p.alive && !this.state.isDead && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) > 4) {
      this.pos.x = p.x;
      this.pos.z = p.z;
    }
    if (Object.keys(patch).length) this.updateState(patch);
  }

  // ---------------------------------------------------------------- remote players

  private async spawnRemotePlayer(p: ServerPlayer) {
    const id = p.id;
    try {
      const [charBase, weaponBase] = await Promise.all([
        gameAssets.loadCharacter(pickCharacterPath(id)),
        gameAssets.loadProp(WEAPON_ASSET_BY_KEY[p.weaponKey ?? "rifle"] ?? WEAPON_ASSET_BY_KEY.rifle),
      ]);
      if (this.disposed || this.remotePlayers.has(id)) return;

      const character = gameAssets.spawnCharacter(charBase);
      character.model.position.set(p.x, 0, p.z);
      character.model.rotation.y = p.yaw + Math.PI;
      character.model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.frustumCulled = false;
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

      const weaponKey = p.weaponKey ?? "rifle";
      const weaponModel = gameAssets.spawnProp(weaponBase);
      attachWeaponToCharacter(character, weaponModel, weaponKey);
      const muzzleFlash = createMuzzleFlashSprite();
      muzzleFlash.position.set(0, 0.05, -0.6);
      muzzleFlash.layers.set(1);
      weaponModel.add(muzzleFlash);

      const nametag = createPlayerNametag(p.username, p.health);
      nametag.sprite.layers.set(1);
      character.model.add(nametag.sprite);

      const shield = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 16, 12),
        new THREE.MeshBasicMaterial({
          color: 0x5fd4ff,
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      shield.position.y = 0.85;
      shield.layers.set(1);
      shield.visible = !!p.protected;
      character.model.add(shield);

      this.scene.add(character.model);
      gameAssets.playAction(character, "holding-right", 0.1);

      const remote: RemotePlayer = {
        id,
        character,
        buffer: [],
        weaponModel,
        muzzleFlash,
        muzzleTimer: 0,
        nametag,
        shield,
        currentWeaponKey: weaponKey,
        username: p.username,
        lastHealth: p.health,
        lastReloading: false,
        moving: false,
        lastY: p.y,
        wasAlive: true,
        lastFiredAt: 0,
        renderPos: new THREE.Vector3(p.x, 0, p.z),
      };
      this.remotePlayers.set(id, remote);
      if (!p.alive) this.triggerRemoteDeath(id);
    } catch (err) {
      console.warn("[arena] failed to spawn remote player", err);
    } finally {
      this.pendingSpawns.delete(id);
    }
  }

  private removeRemote(id: string) {
    const remote = this.remotePlayers.get(id);
    if (!remote) return;
    this.scene.remove(remote.character.model);
    remote.nametag.texture.dispose();
    remote.nametag.sprite.material.dispose();
    remote.shield.geometry.dispose();
    (remote.shield.material as THREE.Material).dispose();
    soundManager.stopLoop(`remote-footsteps-${id}`);
    this.remotePlayers.delete(id);
    this.remoteMarkers.delete(id);
  }

  private swapRemoteWeapon(remote: RemotePlayer, weaponKey: string) {
    remote.currentWeaponKey = weaponKey;
    gameAssets.loadProp(WEAPON_ASSET_BY_KEY[weaponKey] ?? WEAPON_ASSET_BY_KEY.rifle).then((base) => {
      if (this.disposed || remote.currentWeaponKey !== weaponKey) return;
      const weaponModel = gameAssets.spawnProp(base);
      attachWeaponToCharacter(remote.character, weaponModel, weaponKey);
      const muzzleFlash = createMuzzleFlashSprite();
      muzzleFlash.position.set(0, 0.05, -0.6);
      muzzleFlash.layers.set(1);
      weaponModel.add(muzzleFlash);
      weaponModel.visible = remote.wasAlive;
      remote.weaponModel = weaponModel;
      remote.muzzleFlash = muzzleFlash;
    });
  }

  private triggerRemoteDeath(targetId: string) {
    const remote = this.remotePlayers.get(targetId);
    if (!remote || !remote.wasAlive) return;
    remote.wasAlive = false;
    remote.moving = false;
    remote.buffer = [];
    remote.character.model.position.y = 0;
    remote.shield.visible = false;
    soundManager.stopLoop(`remote-footsteps-${targetId}`);
    soundManager.playAt("death", remote.character.model, 0.85, 12);
    if (remote.weaponModel) remote.weaponModel.visible = false;
    remote.nametag.sprite.visible = false;
    // blood burst
    const p = remote.character.model.position.clone().add(new THREE.Vector3(0, 1, 0));
    this.bulletImpacts.push(spawnBulletImpact(this.scene, p, new THREE.Vector3(0, 1, 0), 0xff3030, 0xaa0000));
    gameAssets.playDeath(remote.character);
  }

  private triggerRemoteRespawn(userId: string, x: number, z: number, yaw?: number) {
    const remote = this.remotePlayers.get(userId);
    if (!remote) return;
    remote.character.model.position.set(x, 0, z);
    remote.renderPos.set(x, 0, z);
    remote.buffer = [];
    if (yaw !== undefined) remote.character.model.rotation.y = yaw + Math.PI;
    remote.wasAlive = true;
    remote.moving = false;
    remote.lastHealth = 100;
    remote.character.model.visible = true;
    if (remote.weaponModel) remote.weaponModel.visible = true;
    remote.nametag.sprite.visible = true;
    drawNametagCanvas(remote.nametag, remote.username, 100);
    gameAssets.resetCharacterAfterDeath(remote.character, "holding-right");
  }

  private interpolateRemotePlayers(delta: number) {
    const renderT = this.serverNow() - INTERP_DELAY_MS;
    for (const [id, remote] of this.remotePlayers) {
      if (remote.muzzleTimer > 0) {
        remote.muzzleTimer -= delta;
        if (remote.muzzleTimer <= 0) (remote.muzzleFlash.material as THREE.SpriteMaterial).opacity = 0;
      }
      if (!remote.wasAlive) {
        remote.character.model.position.y = 0;
        remote.character.mixer.update(delta);
        continue;
      }

      const buf = remote.buffer;
      // drop samples older than the pair we interpolate between
      while (buf.length >= 3 && buf[1].t <= renderT) buf.shift();
      const model = remote.character.model;
      const before = model.position.clone();
      if (buf.length >= 2 && buf[0].t <= renderT) {
        const a = buf[0];
        const b = buf[1];
        const k = Math.min(1, (renderT - a.t) / Math.max(1, b.t - a.t));
        model.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
        model.rotation.y = a.yaw + shortestAngle(a.yaw, b.yaw) * k + Math.PI;
      } else if (buf.length >= 1) {
        // not enough history yet (or packet gap): ease towards the latest
        const last = buf[buf.length - 1];
        const target = new THREE.Vector3(last.x, last.y, last.z);
        if (model.position.distanceTo(target) > 6) model.position.copy(target);
        else model.position.lerp(target, Math.min(1, delta * 12));
        model.rotation.y += shortestAngle(model.rotation.y - Math.PI, last.yaw) * Math.min(1, delta * 12);
      }
      if (model.position.y <= 0.01) model.position.y = 0;

      const speed = Math.hypot(model.position.x - before.x, model.position.z - before.z) / Math.max(delta, 1e-4);
      const isJumping = model.position.y > 0.12;
      const moved = speed > 0.4;

      if (isJumping) {
        gameAssets.playAction(remote.character, "jump", 0.1);
        soundManager.stopLoop(`remote-footsteps-${id}`);
      } else if (moved) {
        gameAssets.playAction(remote.character, "sprint", 0.15);
        const act = remote.character.actions["sprint"];
        if (act) act.timeScale = THREE.MathUtils.clamp(speed / 6, 0.6, 1.4);
        soundManager.loopAt(`remote-footsteps-${id}`, "footstep_run", model, 0.6, speed > 7 ? 1.15 : 1);
      } else {
        gameAssets.playAction(remote.character, "holding-right", 0.2);
        soundManager.stopLoop(`remote-footsteps-${id}`);
      }
      remote.moving = moved;

      if (remote.shield.visible) {
        const m = remote.shield.material as THREE.MeshBasicMaterial;
        m.opacity = 0.12 + Math.sin(performance.now() / 120) * 0.06;
      }
      remote.character.mixer.update(delta);
    }
  }

  // ---------------------------------------------------------------- local life cycle

  private triggerLocalDeath(respawnIn: number) {
    this.deathCamTimer = 0;
    this.targetDeathRoll = (Math.random() < 0.5 ? -1 : 1) * 0.45;
    this.clearReload();
    this.fireHeld = false;
    this.adsHeld = false;
    this.adsToggled = false;
    this.addShake(0.4);
    this.updateState({
      isDead: true,
      myHealth: 0,
      respawnCountdown: Math.ceil(respawnIn),
      isAiming: false,
      scopeActive: false,
      isReloading: false,
      isSprinting: false,
    });
    soundManager.play2D("death");
    soundManager.stopLoop("local-footsteps");
    if (this.respawnInterval) clearInterval(this.respawnInterval);
    this.respawnInterval = setInterval(() => {
      const next = Math.max(0, this.state.respawnCountdown - 1);
      this.updateState({ respawnCountdown: next });
      if (next <= 0 && this.respawnInterval) {
        clearInterval(this.respawnInterval);
        this.respawnInterval = null;
      }
    }, 1000);
  }

  private triggerLocalRespawn(x: number, z: number, yaw?: number) {
    if (this.respawnInterval) {
      clearInterval(this.respawnInterval);
      this.respawnInterval = null;
    }
    this.deathCamTimer = 0;
    this.deathRoll = 0;
    this.killerPos = null;
    this.pos.set(x, EYE_HEIGHT, z);
    this.velocity.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = yaw;
    this.pitch = 0;
    this.recoilRecover = 0;
    this.weaponRig.visible = true;
    this.weaponRig.position.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.isGrounded = true;
    this.clearReload();
    this.ammoPerWeapon = this.loadout.map((w) => w.magazineSize);
    this.setSlot(0, true);
    this.updateState({
      isDead: false,
      myHealth: 100,
      killedBy: null,
      respawnCountdown: 0,
      myAmmo: this.ammoPerWeapon[0],
      weapons: this.weaponSlotsState(),
      spawnProtected: true,
    });
    soundManager.play2D("respawn", 0.7);
  }

  private startIntermissionCountdown(seconds: number) {
    let left = seconds;
    const iv = setInterval(() => {
      left -= 1;
      if (this.disposed || !this.state.matchOver || left <= 0) {
        clearInterval(iv);
        return;
      }
      this.updateState({ nextRoundIn: left });
    }, 1000);
  }

  // ---------------------------------------------------------------- arena

  private buildArena() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_HALF_SIZE * 2 + 10, ARENA_HALF_SIZE * 2 + 10),
      new THREE.MeshStandardMaterial({ color: 0x24282b, roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.obstacles.push(floor);

    const WALL_HEIGHT = 4.5;
    const WALL_THICKNESS = 1.2;
    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.85, metalness: 0.2 });
    const span = ARENA_HALF_SIZE * 2 + WALL_THICKNESS;
    const northSouth = new THREE.BoxGeometry(span, WALL_HEIGHT, WALL_THICKNESS);
    const eastWest = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, span);

    const north = new THREE.Mesh(northSouth, wallMaterial);
    north.position.set(0, WALL_HEIGHT / 2, -ARENA_HALF_SIZE - WALL_THICKNESS / 2);
    const south = new THREE.Mesh(northSouth, wallMaterial);
    south.position.set(0, WALL_HEIGHT / 2, ARENA_HALF_SIZE + WALL_THICKNESS / 2);
    const east = new THREE.Mesh(eastWest, wallMaterial);
    east.position.set(ARENA_HALF_SIZE + WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0);
    const west = new THREE.Mesh(eastWest, wallMaterial);
    west.position.set(-ARENA_HALF_SIZE - WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0);

    // hazard stripe along the top of the walls for readability
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf2b134, roughness: 0.6, emissive: 0x3a2500 });
    this.boundaryWalls = [north, south, east, west];
    for (const wall of this.boundaryWalls) {
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.scene.add(wall);
      const geo = (wall.geometry as THREE.BoxGeometry).parameters;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(geo.width + 0.02, 0.25, geo.depth + 0.02), stripeMat);
      stripe.position.copy(wall.position);
      stripe.position.y = WALL_HEIGHT - 0.2;
      this.scene.add(stripe);
    }
  }

  private setupLights() {
    this.scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x4a6b3a, 1.1));
    const sun = new THREE.DirectionalLight(0xfff6e0, 1.9);
    sun.position.set(20, 30, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -ARENA_HALF_SIZE - 5;
    sun.shadow.camera.right = ARENA_HALF_SIZE + 5;
    sun.shadow.camera.top = ARENA_HALF_SIZE + 5;
    sun.shadow.camera.bottom = -ARENA_HALF_SIZE - 5;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  }

  // ---------------------------------------------------------------- input

  private preventDefault = (e: Event) => e.preventDefault();

  private get locked() {
    return document.pointerLockElement === this.canvas;
  }

  private get canAct() {
    return this.locked && !this.state.isDead && !this.state.matchOver && this.state.connectionStatus === "matched";
  }

  private clearInput = () => {
    this.keys = {};
    this.fireHeld = false;
    this.adsHeld = false;
    this.adsToggled = false;
  };

  private handlePointerLockChange = () => {
    if (!this.locked) this.clearInput();
  };

  private isKey(code: string, binding: keyof GameSettings, ...fallbacks: string[]) {
    return code === this.controls[binding] || fallbacks.includes(code);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (!this.locked) return;
    if (e.code === "Tab") e.preventDefault();
    if (e.repeat) return;
    this.keys[e.code] = true;
    if (!this.canAct) return;
    if (this.isKey(e.code, "keyReload")) this.reload();
    if (this.isKey(e.code, "keyJump")) this.jumpQueuedAt = performance.now();
    if (e.code === "Digit1") this.switchToSlot(0);
    if (e.code === "Digit2") this.switchToSlot(1);
    if (e.code === "Digit3") this.switchToSlot(2);
    if (e.code === "KeyQ") this.switchToSlot(this.lastSlot);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  /**
   * Touchpads send a burst of tiny wheel events for a two-finger drag and keep
   * sending "momentum" events for a second or two afterwards. Treating each one
   * as a weapon switch made the gun cycle (and sound like firing) on its own.
   * We accumulate the delta, require a deliberate notch, and ignore the rest of
   * the gesture after a switch.
   */
  private wheelAccum = 0;
  private wheelLastAt = 0;
  private wheelLockedUntil = 0;
  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.canAct || !this.client.wheelSwitch) return;
    const now = performance.now();
    // a pause in the event stream marks the start of a new gesture
    if (now - this.wheelLastAt > 220) this.wheelAccum = 0;
    this.wheelLastAt = now;
    if (now < this.wheelLockedUntil) {
      this.wheelLockedUntil = now + 220; // still the same gesture/momentum tail
      return;
    }
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    if (Math.sign(px) !== Math.sign(this.wheelAccum)) this.wheelAccum = 0;
    this.wheelAccum += px;
    if (Math.abs(this.wheelAccum) < 90) return;
    const dir = this.wheelAccum > 0 ? 1 : -1;
    this.wheelAccum = 0;
    this.wheelLockedUntil = now + 220;
    this.switchToSlot((this.currentSlot + dir + 3) % 3);
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (!this.locked || this.state.isDead || this.state.matchOver) return;
    // Safety net: if a button-up event was lost (touchpad gestures, alt-tab…)
    // the live button mask tells us the trigger is no longer held.
    if (this.fireHeld && (e.buttons & 1) === 0) this.fireHeld = false;
    if (this.adsHeld && (e.buttons & 2) === 0) this.adsHeld = false;
    // Ignore the occasional huge spike some browsers emit right after locking.
    if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
    const hip = BASE_SENS * (this.controls.mouseSens / 0.7);
    const ads = BASE_SENS * ((this.controls.aimSens ?? 0.65) / 0.65) * (this.currentFov / this.client.fov);
    const sens = THREE.MathUtils.lerp(hip, ads, this.adsBlend);
    const invert = this.client.invertY ? -1 : 1;
    this.yaw -= e.movementX * sens;
    this.pitch -= e.movementY * sens * invert;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI / 2.05, Math.PI / 2.05);
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (!this.locked) {
      if (e.button === 0) this.requestPointerLock();
      return;
    }
    if (e.button === 0) {
      this.fireHeld = true;
      this.firePressedAt = performance.now();
    } else if (e.button === 2) {
      if (this.client.adsMode === "toggle") this.adsToggled = !this.adsToggled;
      else this.adsHeld = true;
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.fireHeld = false;
    if (e.button === 2) this.adsHeld = false;
  };

  private handleResize = () => {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(clientWidth, clientHeight, false);
  };

  // ---------------------------------------------------------------- weapons

  private get weapon(): WeaponProfile {
    return this.loadout[this.currentSlot];
  }

  private weaponSlotsState(): WeaponSlotState[] {
    return this.loadout.map((w, i) => ({ key: w.key, name: w.name, ammo: this.ammoPerWeapon[i], magazineSize: w.magazineSize }));
  }

  private setSlot(slot: number, silent = false) {
    if (slot !== this.currentSlot) this.lastSlot = this.currentSlot;
    this.currentSlot = slot;
    this.weaponModels.forEach((model, i) => (model.visible = i === slot));
    this.switchReadyAt = silent ? 0 : performance.now() + SWITCH_TIME_MS;
    this.updateState({
      currentSlot: slot,
      myAmmo: this.ammoPerWeapon[slot],
      magazineSize: this.loadout[slot].magazineSize,
      weapons: this.weaponSlotsState(),
    });
  }

  private switchToSlot(slot: number) {
    if (slot === this.currentSlot || this.state.isDead || slot < 0 || slot > 2) return;
    soundManager.play2D("weapon_switch", 0.5);
    this.clearReload();
    this.setSlot(slot);
    this.socket.emit("player:switchWeapon", { slot });
  }

  private clearReload() {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = null;
    this.reloadingSlot = -1;
    if (this.state.isReloading) this.updateState({ isReloading: false });
  }

  private reload() {
    const slot = this.currentSlot;
    const w = this.loadout[slot];
    if (this.reloadingSlot >= 0 || this.ammoPerWeapon[slot] >= w.magazineSize || this.state.isDead) return;
    this.reloadingSlot = slot;
    const duration = w.reloadMs + RELOAD_SLACK_MS;
    this.updateState({ isReloading: true, reloadStartedAt: performance.now(), reloadDurationMs: duration });
    soundManager.play2D(weaponSound(w.key, "reload"), 0.9);
    this.socket.emit("player:reload");
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      if (this.reloadingSlot !== slot) return;
      this.reloadingSlot = -1;
      this.ammoPerWeapon[slot] = w.magazineSize;
      this.updateState({
        isReloading: false,
        myAmmo: this.currentSlot === slot ? w.magazineSize : this.state.myAmmo,
        weapons: this.weaponSlotsState(),
      });
    }, duration);
  }

  private currentSpread() {
    const w = this.weapon;
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const base = THREE.MathUtils.lerp(w.hipSpread, w.adsSpread, this.adsBlend);
    const moving = (horizSpeed / SPRINT_SPEED) * w.moveSpreadBonus * (1 - this.adsBlend * 0.7);
    const air = this.isGrounded ? 0 : 0.03;
    return base + moving + air + this.bloom;
  }

  private tryFire(now: number) {
    if (!this.canAct || !this.fireHeld) return;
    const w = this.weapon;
    if (now < this.switchReadyAt) return;
    if (this.state.isSprinting) {
      // sprint-out: drop the sprint, fire shortly after
      this.sprintLockUntil = now + 350;
      this.sprintOutUntil = now + 110;
      return;
    }
    if (now < this.sprintOutUntil) return;
    if (this.reloadingSlot >= 0) {
      // allow shotgun-style reload cancel when there are shells left
      if (this.ammoPerWeapon[this.currentSlot] > 0 && w.pellets > 1) this.clearReload();
      else return;
    }
    const interval = 60000 / w.fireRate;
    if (now - this.lastShotTime < interval) return;
    if (!w.automatic && this.firePressedAt < this.lastShotTime) return; // semi-auto: one shot per click

    if (this.ammoPerWeapon[this.currentSlot] <= 0) {
      if (this.firePressedAt > this.lastShotTime) {
        soundManager.play2D("dry_fire", 0.5);
        this.lastShotTime = now;
      }
      this.reload();
      return;
    }
    // shooting interrupts sprint briefly
    this.sprintLockUntil = now + 350;
    // keep the true fire cadence even when frames don't line up with the interval
    this.lastShotTime = w.automatic && now - this.lastShotTime < interval * 1.5 ? this.lastShotTime + interval : now;
    this.shoot();
  }

  private shoot() {
    const w = this.weapon;
    this.camera.updateMatrixWorld();
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    const spread = this.currentSpread();

    const randomInCone = (dir: THREE.Vector3, angle: number) => {
      if (angle <= 0) return dir.clone();
      const up = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(dir, up).normalize();
      const realUp = new THREE.Vector3().crossVectors(right, dir).normalize();
      const r = angle * Math.sqrt(Math.random());
      const theta = Math.random() * Math.PI * 2;
      return dir
        .clone()
        .add(right.multiplyScalar(Math.cos(theta) * Math.tan(r)))
        .add(realUp.multiplyScalar(Math.sin(theta) * Math.tan(r)))
        .normalize();
    };

    const mainDir = randomInCone(forward, spread);
    const pellets: THREE.Vector3[] = [];
    if (w.pellets > 1) for (let i = 0; i < w.pellets; i++) pellets.push(randomInCone(mainDir, w.pelletSpread));
    const rays = pellets.length ? pellets : [mainDir];

    // ---- feel: recoil, kick, flash, sound, shake ----
    const adsFactor = 1 - this.adsBlend * 0.4;
    const kick = w.recoilPitch * adsFactor;
    this.pitch = Math.min(Math.PI / 2.05, this.pitch + kick);
    this.recoilRecover += kick * 0.75;
    this.yaw += (Math.random() - 0.5) * 2 * w.recoilYaw * adsFactor;
    this.viewKick += w.viewKick;
    this.viewKickRot += w.viewKick * 2.2;
    this.bloom = Math.min(0.06, this.bloom + (w.automatic ? 0.0035 : 0.01));
    this.addShake(w.shake * 0.5);
    this.muzzleFlashTimer = 0.05;
    const flashMat = this.muzzleFlash.material as THREE.SpriteMaterial;
    flashMat.opacity = 1;
    flashMat.rotation = Math.random() * Math.PI;
    this.muzzleFlash.scale.setScalar(0.16 + Math.random() * 0.1 + (w.pellets > 1 ? 0.1 : 0));
    this.muzzleLight.intensity = 3;
    soundManager.play2D(weaponSound(w.key, "fire"), 1, (Math.random() - 0.5) * 80);

    // ---- visuals: client side ray for tracers / impacts ----
    const muzzleWorld = new THREE.Vector3();
    this.muzzleFlash.getWorldPosition(muzzleWorld);
    const remoteModels: THREE.Object3D[] = [];
    for (const r of this.remotePlayers.values()) if (r.wasAlive) remoteModels.push(r.character.model);
    const targets = [...remoteModels, ...this.obstacles, ...this.boundaryWalls];

    rays.forEach((dir, i) => {
      this.raycaster.set(this.pos, dir);
      this.raycaster.far = w.range;
      const hit = this.raycaster.intersectObjects(targets, true)[0];
      const end = hit ? hit.point.clone() : this.pos.clone().add(dir.clone().multiplyScalar(w.range));
      if (i < 3 || w.pellets === 1) this.addTracer(muzzleWorld, end, 0xfff3b0);
      if (!hit) return;
      let isPlayer = false;
      for (let cur: THREE.Object3D | null = hit.object; cur; cur = cur.parent) {
        if (remoteModels.includes(cur)) {
          isPlayer = true;
          break;
        }
      }
      if (isPlayer) {
        this.bulletImpacts.push(spawnBulletImpact(this.scene, hit.point, dir.clone().negate(), 0xff4040, 0xcc1010));
      } else {
        const normal = hit.face?.normal?.clone().transformDirection(hit.object.matrixWorld) ?? new THREE.Vector3(0, 1, 0);
        this.bulletImpacts.push(spawnBulletImpact(this.scene, hit.point, normal));
        this.addDecal(hit.point, normal);
      }
    });

    this.socket.emit("player:shoot", {
      origin: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      direction: { x: mainDir.x, y: mainDir.y, z: mainDir.z },
      pellets: pellets.length ? pellets.map((p) => ({ x: p.x, y: p.y, z: p.z })) : undefined,
    });

    this.ammoPerWeapon[this.currentSlot] = Math.max(0, this.ammoPerWeapon[this.currentSlot] - 1);
    this.updateState({ myAmmo: this.ammoPerWeapon[this.currentSlot], weapons: this.weaponSlotsState() });
    if (this.ammoPerWeapon[this.currentSlot] === 0) setTimeout(() => this.canAct && this.reload(), 250);
  }

  private addTracer(from: THREE.Vector3, to: THREE.Vector3, color: number) {
    const t = spawnTracer(this.scene, from, to);
    if (!t) return;
    (t.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.tracers.push({ mesh: t.mesh, life: 0.06, maxLife: 0.06 });
  }

  private addDecal(point: THREE.Vector3, normal: THREE.Vector3) {
    const mesh = new THREE.Mesh(this.decalGeo, this.decalMat);
    mesh.position.copy(point).addScaledVector(normal, 0.01);
    mesh.lookAt(point.clone().add(normal));
    this.scene.add(mesh);
    this.decals.push({ mesh, life: 10 });
    if (this.decals.length > 60) {
      const old = this.decals.shift()!;
      this.scene.remove(old.mesh);
    }
  }

  // ---------------------------------------------------------------- per-frame updates

  private addShake(amount: number) {
    this.shakeIntensity = Math.min(1, this.shakeIntensity + amount * this.client.screenShake);
  }

  private angleTo(x: number, z: number) {
    // angle of a world point relative to where we look; 0 = in front, +PI/2 = right
    const dx = x - this.pos.x;
    const dz = z - this.pos.z;
    const worldAngle = Math.atan2(dx, -dz); // 0 = -Z (north)
    const facing = -this.yaw;
    return shortestAngle(facing, worldAngle);
  }

  private updatePlayerMovement(delta: number, now: number) {
    if (this.state.isDead) {
      this.deathCamTimer += delta;
      const t = Math.min(1, this.deathCamTimer / 0.5);
      const ease = 1 - Math.pow(1 - t, 3);
      this.pos.y = THREE.MathUtils.lerp(EYE_HEIGHT, 0.35, ease);
      this.deathRoll = THREE.MathUtils.lerp(0, this.targetDeathRoll, ease);
      // slowly turn to face whoever killed us
      if (this.killerPos && this.deathCamTimer > 0.4) {
        const dx = this.killerPos.x - this.pos.x;
        const dz = this.killerPos.z - this.pos.z;
        const targetYaw = Math.atan2(-dx, -dz);
        this.yaw += shortestAngle(this.yaw, targetYaw) * Math.min(1, delta * 3);
        this.pitch += (0.15 - this.pitch) * Math.min(1, delta * 3);
      }
      this.weaponRig.position.y = THREE.MathUtils.lerp(0, -0.65, ease);
      if (t >= 0.85) this.weaponRig.visible = false;
      soundManager.stopLoop("local-footsteps");
      return;
    }

    const active = this.canAct;
    const k = (code: keyof GameSettings, ...alts: string[]) =>
      active && !!(this.keys[this.controls[code] as string] || alts.some((a) => this.keys[a]));
    const fwd = k("keyForward", "ArrowUp");
    const back = k("keyBackward", "ArrowDown");
    const right = k("keyRight", "ArrowRight");
    const left = k("keyLeft", "ArrowLeft");

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rightV = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3();
    if (fwd) wish.add(forward);
    if (back) wish.sub(forward);
    if (right) wish.add(rightV);
    if (left) wish.sub(rightV);
    const hasInput = wish.lengthSq() > 0;
    if (hasInput) wish.normalize();

    const aiming = this.isAimingNow();
    const wantsSprint =
      active && (this.keys["ShiftLeft"] || this.keys["ShiftRight"]) && fwd && !back && !aiming && now > this.sprintLockUntil;
    const sprinting = !!wantsSprint && this.isGrounded;
    if (sprinting !== this.state.isSprinting) this.updateState({ isSprinting: sprinting });

    const maxSpeed = aiming ? ADS_SPEED : sprinting ? SPRINT_SPEED : WALK_SPEED;
    const target = wish.multiplyScalar(maxSpeed);
    const horiz = new THREE.Vector3(this.velocity.x, 0, this.velocity.z);

    if (this.isGrounded) {
      if (hasInput) {
        const diff = target.clone().sub(horiz);
        const step = GROUND_ACCEL * delta;
        if (diff.length() <= step) horiz.copy(target);
        else horiz.add(diff.normalize().multiplyScalar(step));
      } else {
        horiz.multiplyScalar(Math.max(0, 1 - GROUND_FRICTION * delta));
        if (horiz.lengthSq() < 0.01) horiz.set(0, 0, 0);
      }
    } else if (hasInput) {
      // limited air control
      const diff = target.clone().sub(horiz);
      const step = AIR_ACCEL * delta;
      if (diff.length() <= step) horiz.copy(target);
      else horiz.add(diff.normalize().multiplyScalar(step));
    }
    this.velocity.set(horiz.x, 0, horiz.z);

    if (horiz.lengthSq() > 0) {
      const next = this.pos.clone().addScaledVector(horiz, delta);
      resolveMovementCollision(next, PLAYER_RADIUS, 3);
      next.x = THREE.MathUtils.clamp(next.x, -BOUNDARY_LIMIT, BOUNDARY_LIMIT);
      next.z = THREE.MathUtils.clamp(next.z, -BOUNDARY_LIMIT, BOUNDARY_LIMIT);
      // kill velocity into walls so we slide instead of sticking
      const actual = next.clone().sub(this.pos).divideScalar(Math.max(delta, 1e-4));
      this.velocity.x = actual.x;
      this.velocity.z = actual.z;
      this.pos.x = next.x;
      this.pos.z = next.z;
    }

    // jumping with coyote time + input buffer
    if (this.isGrounded) this.lastGroundedAt = now;
    if (
      this.jumpQueuedAt > 0 &&
      now - this.jumpQueuedAt < JUMP_BUFFER * 1000 &&
      now - this.lastGroundedAt < COYOTE_TIME * 1000 &&
      this.verticalVelocity <= 0
    ) {
      this.verticalVelocity = JUMP_SPEED;
      this.isGrounded = false;
      this.jumpQueuedAt = -1;
      this.lastGroundedAt = 0;
      soundManager.play2D("jump", 0.55);
      this.lastMoveSent = 0;
    }

    this.verticalVelocity += GRAVITY * delta;
    this.pos.y += this.verticalVelocity * delta;
    if (this.pos.y <= EYE_HEIGHT) {
      if (!this.isGrounded) {
        const impact = Math.min(1, Math.abs(this.verticalVelocity) / 12);
        this.landDip = 0.06 + impact * 0.12;
        soundManager.play2D("land", 0.35 + impact * 0.4);
      }
      this.pos.y = EYE_HEIGHT;
      this.verticalVelocity = 0;
      this.isGrounded = true;
    }

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.isGrounded && speed > 1) {
      soundManager.loopAt("local-footsteps", "footstep_run", null, sprinting ? 0.55 : 0.4, sprinting ? 1.15 : 0.95);
    } else {
      soundManager.stopLoop("local-footsteps");
    }

    // view bob
    const bobTarget = this.isGrounded && this.client.viewBob ? Math.min(1, speed / SPRINT_SPEED) : 0;
    this.bobAmount = THREE.MathUtils.damp(this.bobAmount, bobTarget, 10, delta);
    this.bobPhase += delta * (sprinting ? 13 : 10) * (speed > 0.5 ? 1 : 0);
  }

  private isAimingNow() {
    if (!this.canAct) return false;
    return (this.adsHeld || this.adsToggled) && this.reloadingSlot < 0 && performance.now() >= this.switchReadyAt;
  }

  private applyCameraTransform() {
    // shake
    let sp = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.001) {
      const s = this.shakeIntensity * this.shakeIntensity * 0.035;
      sp = (Math.sin(this.shakeTime * 47) + Math.sin(this.shakeTime * 23.3)) * s;
      sy = (Math.sin(this.shakeTime * 39) + Math.cos(this.shakeTime * 31.7)) * s;
    }
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.045 * this.bobAmount;
    const bobX = Math.cos(this.bobPhase) * 0.025 * this.bobAmount;
    this.camera.position.set(this.pos.x, this.pos.y + bobY - this.landDip, this.pos.z);
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch + sp, this.yaw + sy, this.deathRoll + bobX * 0.15, "YXZ"));
    if (bobX) this.camera.translateX(bobX * 0.5);
  }

  private updateView(delta: number, now: number) {
    // recoil recovery
    if (this.recoilRecover > 0) {
      const step = Math.min(this.recoilRecover, delta * (this.fireHeld ? 0.18 : 0.55));
      this.pitch -= step;
      this.recoilRecover -= step;
    }
    this.bloom = THREE.MathUtils.damp(this.bloom, 0, this.fireHeld ? 3 : 8, delta);
    this.shakeTime += delta;
    this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 6, delta);
    this.landDip = THREE.MathUtils.damp(this.landDip, 0, 9, delta);

    const aiming = this.isAimingNow();
    if (aiming !== this.state.isAiming) this.updateState({ isAiming: aiming });
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, aiming ? 1 : 0, 16, delta);
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, this.state.isSprinting ? 1 : 0, 10, delta);
    const scope = this.weapon.key === "sniper" && this.adsBlend > 0.85;
    if (scope !== this.state.scopeActive) this.updateState({ scopeActive: scope });

    const targetFov = THREE.MathUtils.lerp(this.client.fov + this.sprintBlend * 6, this.weapon.adsFov, this.adsBlend);
    if (Math.abs(targetFov - this.currentFov) > 0.01) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 14, delta);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // dynamic crosshair gap via CSS variable (avoids React re-renders every frame)
    const spreadPx = Math.tan(this.currentSpread()) * (this.canvas.clientHeight / 2) / Math.tan(THREE.MathUtils.degToRad(this.currentFov / 2));
    document.documentElement.style.setProperty("--xhair-gap", `${Math.round(Math.min(80, 4 + spreadPx))}px`);

    this.updateWeaponView(delta, now);
    this.applyCameraTransform();
  }

  private updateWeaponView(delta: number, now: number) {
    if (this.weaponModels.length === 0) return;
    const model = this.weaponModels[this.currentSlot];
    this.viewKick = THREE.MathUtils.damp(this.viewKick, 0, 16, delta);
    this.viewKickRot = THREE.MathUtils.damp(this.viewKickRot, 0, 12, delta);

    // sway follows mouse movement with lag
    this.swayX = THREE.MathUtils.damp(this.swayX, THREE.MathUtils.clamp(-this.mouseDX * 0.0009, -0.06, 0.06), 8, delta);
    this.swayY = THREE.MathUtils.damp(this.swayY, THREE.MathUtils.clamp(this.mouseDY * 0.0009, -0.06, 0.06), 8, delta);
    this.mouseDX = 0;
    this.mouseDY = 0;

    const sway = 1 - this.adsBlend * 0.85;
    const base = this.weaponRestPosition.clone().lerp(this.weaponAdsPosition, this.adsBlend);
    const bobX = Math.cos(this.bobPhase) * 0.012 * this.bobAmount * sway;
    const bobY = -Math.abs(Math.sin(this.bobPhase)) * 0.016 * this.bobAmount * sway;

    // switch & reload animations
    let dip = 0;
    let tilt = 0;
    if (now < this.switchReadyAt) {
      const k = (this.switchReadyAt - now) / SWITCH_TIME_MS;
      dip += k * 0.35;
    }
    if (this.reloadingSlot >= 0 && this.state.reloadDurationMs > 0) {
      const p = Math.min(1, (now - this.state.reloadStartedAt) / this.state.reloadDurationMs);
      const env = Math.sin(p * Math.PI);
      dip += env * 0.16;
      tilt += env * 0.7;
    }
    // sprint pose
    const sprint = this.sprintBlend;

    model.position.set(
      base.x + this.swayX * sway + bobX - sprint * 0.06,
      base.y + this.swayY * sway + bobY - dip - this.landDip * 0.6 - sprint * 0.05,
      base.z + this.viewKick,
    );
    model.rotation.set(
      this.weaponRestRotation.x - this.viewKickRot * 0.6 - sprint * 0.25 - tilt * 0.3,
      this.weaponRestRotation.y + this.swayX * 2 * sway + sprint * 0.6,
      this.weaponRestRotation.z + tilt + this.swayX * 1.5 * sway,
    );
    model.visible = !this.state.scopeActive;

    this.muzzleFlash.position.set(model.position.x, model.position.y + 0.03, model.position.z - 0.5);
    this.muzzleLight.position.copy(this.muzzleFlash.position);
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= delta;
      if (this.muzzleFlashTimer <= 0) {
        (this.muzzleFlash.material as THREE.SpriteMaterial).opacity = 0;
        this.muzzleLight.intensity = 0;
      }
    }
  }

  private updateEffects(delta: number) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= delta;
      (t.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.life / t.maxLife) * 0.9;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.bulletImpacts.length - 1; i >= 0; i--) {
      if (!updateBulletImpact(this.bulletImpacts[i], delta, this.scene)) this.bulletImpacts.splice(i, 1);
    }
    for (let i = this.damageIndicators.length - 1; i >= 0; i--) {
      if (!updateDamageIndicator(this.damageIndicators[i], delta, this.scene)) this.damageIndicators.splice(i, 1);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= delta;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.decals.splice(i, 1);
      }
    }
  }

  private updateLowHealth(now: number) {
    if (this.state.isDead || this.state.matchOver) return;
    if (this.state.myHealth > 0 && this.state.myHealth <= 35 && now - this.heartbeatAt > 900) {
      this.heartbeatAt = now;
      soundManager.synth("heartbeat", 0.9);
    }
  }

  private sendMovementIfDue(now: number) {
    if (this.state.isDead || this.state.matchOver || this.state.connectionStatus !== "matched") return;
    if (now - this.lastMoveSent < MOVE_SEND_INTERVAL_MS) return;
    this.lastMoveSent = now;
    this.socket.volatile.emit("player:move", {
      x: Math.round(this.pos.x * 1000) / 1000,
      y: Math.round(this.pos.y * 1000) / 1000,
      z: Math.round(this.pos.z * 1000) / 1000,
      yaw: Math.round(this.yaw * 1000) / 1000,
      pitch: Math.round(this.pitch * 1000) / 1000,
    });
  }

  // ---------------------------------------------------------------- minimap

  private buildMinimapBase() {
    const size = 256;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    const scale = size / (ARENA_HALF_SIZE * 2);
    ctx.fillStyle = "#1d2227";
    ctx.fillRect(0, 0, size, size);
    // roads grid
    ctx.fillStyle = "#2b3238";
    for (const t of STREET_TILES) ctx.fillRect((t.x - 4 + ARENA_HALF_SIZE) * scale, (t.z - 4 + ARENA_HALF_SIZE) * scale, 8 * scale, 8 * scale);
    ctx.fillStyle = "#5c6670";
    for (const col of ARENA_COLLIDERS) {
      ctx.save();
      ctx.translate((col.x + ARENA_HALF_SIZE) * scale, (col.z + ARENA_HALF_SIZE) * scale);
      if (col.type === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, col.radius * scale, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.rotate(-col.rotationY);
        ctx.fillRect(-col.halfWidth * scale, -col.halfDepth * scale, col.halfWidth * 2 * scale, col.halfDepth * 2 * scale);
      }
      ctx.restore();
    }
    ctx.strokeStyle = "#f2b134";
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
    this.minimapBase = c;
  }

  private drawMinimap(now: number) {
    const c = this.minimap;
    if (!c || !this.minimapBase || now - this.minimapLastDraw < 66) return;
    this.minimapLastDraw = now;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const W = c.width;
    const H = c.height;
    const worldSpan = 30; // metres visible across the minimap
    const pxPerM = W / worldSpan;
    const baseScale = this.minimapBase.width / (ARENA_HALF_SIZE * 2);

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, W / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#11151a";
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(this.yaw); // rotate world so we always face up
    ctx.scale(pxPerM / baseScale, pxPerM / baseScale);
    ctx.translate(-(this.pos.x + ARENA_HALF_SIZE) * baseScale, -(this.pos.z + ARENA_HALF_SIZE) * baseScale);
    ctx.drawImage(this.minimapBase, 0, 0);

    // enemies are only revealed while firing (unsuppressed shots) — classic radar
    for (const [id, m] of this.remoteMarkers) {
      const age = now - m.t;
      if (age > 2500) {
        this.remoteMarkers.delete(id);
        continue;
      }
      const remote = this.remotePlayers.get(id);
      const x = remote?.wasAlive ? remote.character.model.position.x : m.x;
      const z = remote?.wasAlive ? remote.character.model.position.z : m.z;
      ctx.globalAlpha = 1 - age / 2500;
      ctx.fillStyle = "#ff3b3b";
      ctx.beginPath();
      ctx.arc((x + ARENA_HALF_SIZE) * baseScale, (z + ARENA_HALF_SIZE) * baseScale, 0.9 * baseScale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // self arrow + view cone
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, W / 2, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffd23f";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------- loop

  async start() {
    if (this.running) return;
    this.running = true;
    await this.assetsReady;
    if (!this.running || this.disposed) return;
    this.clock.getDelta();
    this.loop();
  }

  private loop = () => {
    if (!this.running) return;
    this.animationId = requestAnimationFrame(this.loop);
    const delta = Math.min(this.clock.getDelta(), 0.05);
    const now = performance.now();

    this.updatePlayerMovement(delta, now);
    this.tryFire(now);
    this.sendMovementIfDue(now);
    this.interpolateRemotePlayers(delta);
    this.updateView(delta, now);
    this.updateEffects(delta);
    this.updateLowHealth(now);
    this.drawMinimap(now);

    this.renderer.render(this.scene, this.camera);

    this.fpsFrames++;
    if (now - this.fpsLastAt >= 500) {
      const fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsLastAt));
      this.fpsFrames = 0;
      this.fpsLastAt = now;
      if (this.client.showFps && fps !== this.state.fps) this.updateState({ fps });
    }
  };

  // ---------------------------------------------------------------- HUD plumbing

  private announce(title: string, subtitle: string | undefined, tone: "gold" | "red" | "blue" | "white") {
    this.emitEvent({ type: "announce", title, subtitle, tone });
  }

  private emitEvent(e: GameEvent) {
    if (e.type === "hitmarker" && !this.client.hitMarkers && e.kind !== "kill") return;
    for (const l of this.eventListeners) l(e);
  }

  private pushKillFeed(entry: Omit<KillFeedEntry, "id">) {
    this.updateState({ killFeed: [{ ...entry, id: ++this.feedId }, ...this.state.killFeed].slice(0, MAX_FEED) });
  }

  private pushSystemFeed(text: string) {
    this.pushKillFeed({ killer: "", victim: "", weaponKey: "", headshot: false, killerIsMe: false, victimIsMe: false, text });
  }

  private updateState(partial: Partial<MultiplayerState>) {
    this.state = { ...this.state, ...partial };
    this.emitState();
  }

  private stateQueued = false;
  /** Coalesce many updates in the same tick into one React render. */
  private emitState() {
    if (this.stateQueued) return;
    this.stateQueued = true;
    queueMicrotask(() => {
      this.stateQueued = false;
      if (!this.disposed) this.onState(this.state);
    });
  }

  dispose() {
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.animationId);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.respawnInterval) clearInterval(this.respawnInterval);
    this.clearReload();
    this.unsubSettings();
    window.removeEventListener("resize", this.handleResize);
    this.canvas.removeEventListener("mousedown", this.handleMouseDown);
    document.removeEventListener("mouseup", this.handleMouseUp);
    document.removeEventListener("mousemove", this.handleMouseMove);
    document.removeEventListener("keydown", this.handleKeyDown);
    document.removeEventListener("keyup", this.handleKeyUp);
    document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
    this.canvas.removeEventListener("wheel", this.handleWheel);
    this.canvas.removeEventListener("contextmenu", this.preventDefault);
    window.removeEventListener("blur", this.clearInput);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();

    if (this.socket.connected) {
      if (this.mode === "duel" && this.state.connectionStatus !== "matched") this.socket.emit("queue:leave");
      this.socket.emit("room:leave");
    }
    for (const [event, handler] of this.socketHandlers) this.socket.off(event, handler);
    this.socketHandlers = [];
    this.eventListeners.clear();

    for (const ind of this.damageIndicators) {
      this.scene.remove(ind.sprite);
      ind.sprite.material.map?.dispose();
      ind.sprite.material.dispose();
    }
    this.damageIndicators = [];
    for (const id of [...this.remotePlayers.keys()]) this.removeRemote(id);
    this.pendingSpawns.clear();
    for (const impact of this.bulletImpacts) {
      const data = impact.group.userData;
      data?.sparkGeo?.dispose();
      data?.sparkMat?.dispose();
      data?.flashMat?.dispose();
      this.scene.remove(impact.group);
    }
    this.bulletImpacts = [];
    this.decalGeo.dispose();
    this.decalMat.dispose();
    soundManager.stopAllLoops();
    this.renderer.dispose();
    document.documentElement.style.removeProperty("--xhair-gap");
  }
}
