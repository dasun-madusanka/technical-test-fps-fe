import * as THREE from "three";
import { getClientSettings, subscribeClientSettings, ClientSettings } from "../settings/clientSettings";

export type SoundName =
  | "fire_rifle" | "fire_pistol" | "fire_knife" | "fire_sniper"
  | "reload_rifle" | "reload_pistol" | "reload_knife" | "reload_sniper"
  | "dry_fire" | "weapon_switch"
  | "footstep_run"
  | "jump" | "land"
  | "hit_taken" | "hit_landed" | "kill_confirm"
  | "death" | "respawn"
  | "match_win" | "match_lose";

export type SoundChannel = "weapon" | "player" | "ui";

const MANIFEST: Record<SoundName, string> = {
  fire_rifle: "/sounds/weapons/rifle_fire.mp3",
  fire_pistol: "/sounds/weapons/pistol_fire.mp3",
  fire_knife: "/sounds/weapons/knife_swing.mp3",
  fire_sniper: "/sounds/weapons/rifle_fire.mp3",
  reload_rifle: "/sounds/weapons/rifle_reload.mp3",
  reload_pistol: "/sounds/weapons/pistol_reload.mp3",
  reload_knife: "/sounds/weapons/knife_reload.mp3",
  reload_sniper: "/sounds/weapons/rifle_reload.mp3",
  dry_fire: "/sounds/weapons/dry_fire.mp3",
  weapon_switch: "/sounds/weapons/weapon_switch.mp3",
  footstep_run: "/sounds/player/footsteps_run.mp3",
  jump: "/sounds/player/jump.mp3",
  land: "/sounds/player/land.mp3",
  hit_taken: "/sounds/player/hit_taken.mp3",
  hit_landed: "/sounds/player/hit_confirm.mp3",
  kill_confirm: "/sounds/player/kill_confirm.mp3",
  death: "/sounds/player/death.mp3",
  respawn: "/sounds/player/respawn.mp3",
  match_win: "/sounds/ui/match_win.mp3",
  match_lose: "/sounds/ui/match_lose.mp3",
};

const CHANNEL_OF: Record<SoundName, SoundChannel> = {
  fire_rifle: "weapon",
  fire_pistol: "weapon",
  fire_knife: "weapon",
  fire_sniper: "weapon",
  reload_rifle: "weapon",
  reload_pistol: "weapon",
  reload_knife: "weapon",
  reload_sniper: "weapon",
  dry_fire: "weapon",
  weapon_switch: "weapon",
  footstep_run: "player",
  jump: "player",
  land: "player",
  hit_taken: "player",
  hit_landed: "ui",
  kill_confirm: "ui",
  death: "player",
  respawn: "ui",
  match_win: "ui",
  match_lose: "ui",
};

export function weaponSound(weaponKey: string, action: "fire" | "reload"): SoundName {
  const key = `${action}_${weaponKey}` as SoundName;
  return MANIFEST[key] ? key : action === "fire" ? "fire_rifle" : "reload_rifle";
}

/** Procedurally generated UI cues (no asset files needed). */
export type SynthCue = "hitmarker" | "headshot" | "kill" | "streak" | "heartbeat" | "countdown" | "go" | "shield";

/**
 * All sounds route through per-channel GainNodes into the listener's master
 * gain, so volume sliders apply instantly — even to sounds already playing.
 */
class SoundManagerImpl {
  private listener: THREE.AudioListener | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loader = new THREE.AudioLoader();
  private channels: Partial<Record<SoundChannel, GainNode>> = {};
  private settings: ClientSettings = getClientSettings();
  private focused = true;
  private loops = new Map<string, THREE.Audio | THREE.PositionalAudio>();
  private unsub: (() => void) | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      this.unsub = subscribeClientSettings((s) => {
        this.settings = s;
        this.applyVolumes();
      });
      const onFocus = () => {
        this.focused = !document.hidden;
        this.applyVolumes();
      };
      document.addEventListener("visibilitychange", onFocus);
      // Browsers start AudioContexts suspended until a user gesture.
      const resume = () => {
        const ctx = this.listener?.context;
        if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      };
      window.addEventListener("pointerdown", resume, { capture: true });
      window.addEventListener("keydown", resume, { capture: true });
    }
  }

  /** Call once per game instance, right after the camera is created. */
  attachListener(camera: THREE.Camera) {
    if (this.listener) {
      this.listener.parent?.remove(this.listener);
    } else {
      this.listener = new THREE.AudioListener();
      const ctx = this.listener.context;
      for (const ch of ["weapon", "player", "ui"] as SoundChannel[]) {
        const g = ctx.createGain();
        g.connect(this.listener.getInput());
        this.channels[ch] = g;
      }
    }
    camera.add(this.listener);
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.listener) return;
    const s = this.settings;
    const muted = s.muteWhenUnfocused && !this.focused;
    const ctx = this.listener.context;
    this.listener.gain.gain.setTargetAtTime(muted ? 0 : s.masterVolume, ctx.currentTime, 0.02);
    this.channels.weapon?.gain.setTargetAtTime(s.weaponVolume, ctx.currentTime, 0.02);
    this.channels.player?.gain.setTargetAtTime(s.playerVolume, ctx.currentTime, 0.02);
    this.channels.ui?.gain.setTargetAtTime(s.uiVolume, ctx.currentTime, 0.02);
  }

  /** Kept for backwards compatibility; prefer the settings store. */
  setMasterVolume(v: number) {
    this.settings = { ...this.settings, masterVolume: THREE.MathUtils.clamp(v, 0, 1) };
    this.applyVolumes();
  }

  async preloadAll() {
    const entries = Object.entries(MANIFEST) as [SoundName, string][];
    const byUrl = new Map<string, Promise<AudioBuffer | null>>();
    await Promise.all(
      entries.map(async ([name, url]) => {
        if (this.buffers.has(name)) return;
        if (!byUrl.has(url)) {
          byUrl.set(
            url,
            new Promise((resolve) =>
              this.loader.load(url, resolve, undefined, () => {
                console.warn(`[sound] missing or failed to load: ${url}`);
                resolve(null);
              }),
            ),
          );
        }
        const buf = await byUrl.get(url)!;
        if (buf) this.buffers.set(name, buf);
      }),
    );
  }

  private route(audio: THREE.Audio | THREE.PositionalAudio, name: SoundName) {
    const ch = this.channels[CHANNEL_OF[name]];
    if (!ch) return;
    // Re-route the node's output from the listener master into the channel gain.
    audio.gain.disconnect();
    audio.gain.connect(ch);
  }

  /** Non-positional one-shot — for the local player's own actions. */
  play2D(name: SoundName, volume = 1, detune = 0) {
    if (!this.listener) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const audio = new THREE.Audio(this.listener);
    this.route(audio, name);
    audio.setBuffer(buffer);
    audio.setVolume(volume);
    if (detune) audio.setDetune(detune);
    audio.play();
    audio.onEnded = () => audio.disconnect();
  }

  /** Positional one-shot attached to a moving object. */
  playAt(name: SoundName, target: THREE.Object3D, volume = 1, refDistance = 6) {
    if (!this.listener) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const audio = new THREE.PositionalAudio(this.listener);
    this.route(audio, name);
    audio.setBuffer(buffer);
    audio.setRefDistance(refDistance);
    audio.setRolloffFactor(1.2);
    audio.setVolume(volume);
    target.add(audio);
    audio.play();
    audio.onEnded = () => {
      target.remove(audio);
      audio.disconnect();
    };
  }

  loopAt(key: string, name: SoundName, target: THREE.Object3D | null, volume = 0.6, playbackRate = 1) {
    const existing = this.loops.get(key);
    if (existing) {
      if (existing.playbackRate !== playbackRate) existing.setPlaybackRate(playbackRate);
      return;
    }
    if (!this.listener) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const audio = target ? new THREE.PositionalAudio(this.listener) : new THREE.Audio(this.listener);
    this.route(audio, name);
    audio.setBuffer(buffer);
    audio.setLoop(true);
    audio.setVolume(volume);
    audio.setPlaybackRate(playbackRate);
    if (audio instanceof THREE.PositionalAudio) audio.setRefDistance(5);
    (target ?? this.listener).add(audio);
    audio.play();
    this.loops.set(key, audio);
  }

  stopLoop(key: string) {
    const audio = this.loops.get(key);
    if (!audio) return;
    try {
      audio.stop();
    } catch {
      /* already stopped */
    }
    audio.parent?.remove(audio);
    audio.disconnect();
    this.loops.delete(key);
  }

  stopAllLoops() {
    for (const key of [...this.loops.keys()]) this.stopLoop(key);
  }

  /** Small synthesized cues routed through the UI channel. */
  synth(cue: SynthCue, intensity = 1) {
    if (!this.listener) return;
    const ctx = this.listener.context;
    const out = this.channels.ui;
    if (!out || ctx.state !== "running") return;
    const t = ctx.currentTime;

    const tone = (freq: number, start: number, dur: number, type: OscillatorType, vol: number, endFreq?: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t + start);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + start + dur);
      g.gain.setValueAtTime(0.0001, t + start);
      g.gain.exponentialRampToValueAtTime(vol * intensity, t + start + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
      o.connect(g).connect(out);
      o.start(t + start);
      o.stop(t + start + dur + 0.02);
    };

    switch (cue) {
      case "hitmarker":
        tone(1900, 0, 0.05, "square", 0.08);
        break;
      case "headshot":
        tone(2400, 0, 0.06, "square", 0.08);
        tone(3200, 0.04, 0.12, "sine", 0.12);
        break;
      case "kill":
        tone(880, 0, 0.08, "triangle", 0.18);
        tone(1320, 0.06, 0.16, "triangle", 0.16);
        break;
      case "streak":
        tone(660, 0, 0.1, "sawtooth", 0.08);
        tone(880, 0.09, 0.1, "sawtooth", 0.08);
        tone(1320, 0.18, 0.25, "triangle", 0.14);
        break;
      case "heartbeat":
        tone(70, 0, 0.12, "sine", 0.5, 45);
        tone(60, 0.18, 0.14, "sine", 0.4, 40);
        break;
      case "countdown":
        tone(740, 0, 0.12, "triangle", 0.18);
        break;
      case "go":
        tone(1180, 0, 0.3, "triangle", 0.2);
        break;
      case "shield":
        tone(500, 0, 0.12, "sine", 0.12, 900);
        break;
    }
  }

  dispose() {
    this.stopAllLoops();
    this.unsub?.();
  }
}

export const soundManager = new SoundManagerImpl();
