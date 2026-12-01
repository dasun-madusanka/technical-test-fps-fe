"use client";

import { useSyncExternalStore } from "react";
import {
  ClientSettings,
  DEFAULT_CLIENT_SETTINGS,
  getClientSettings,
  subscribeClientSettings,
  updateClientSettings,
  CrosshairStyle,
  GraphicsQuality,
} from "@/game/settings/clientSettings";
import Crosshair from "./Crosshair";

export function useClientSettings(): ClientSettings {
  return useSyncExternalStore(
    subscribeClientSettings,
    getClientSettings,
    () => DEFAULT_CLIENT_SETTINGS,
  );
}

// ------------------------------------------------------------------ primitives

export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 bg-white/[0.03] hover:bg-white/[0.05] transition border-b border-white/5 px-5 py-3.5 -mt-px">
      <div className="min-w-0">
        <div className="text-sm text-[#d7d7dd]">{label}</div>
        {hint && <div className="text-[11px] text-[#6c6c74] mt-0.5">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="hud-range w-44 sm:w-56"
        style={{ "--pct": `${pct}%` } as React.CSSProperties}
      />
      <span className="font-mono text-white text-sm w-14 text-right tabular-nums">
        {format ? format(value) : value.toFixed(2)}
      </span>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  labels,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <div className="flex text-xs font-bold flex-wrap justify-end">
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          className={`px-3 py-1.5 border -ml-px first:ml-0 uppercase tracking-wide transition ${
            value === opt
              ? "bg-[#ffc02e] text-black border-[#ffc02e]"
              : "bg-black text-[#8a8a90] border-[#26262b] hover:text-white"
          }`}
        >
          {labels?.[opt] ?? opt}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={`relative w-12 h-6 border transition ${value ? "bg-[#ffc02e] border-[#ffc02e]" : "bg-black border-[#33333a]"}`}
    >
      <span
        className={`absolute top-0.5 w-4.5 h-4.5 transition-all ${value ? "left-[26px] bg-black" : "left-0.5 bg-[#6c6c74]"}`}
        style={{ width: 18, height: 18 }}
      />
    </button>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

// ------------------------------------------------------------------ panels

export function AudioSettingsPanel() {
  const s = useClientSettings();
  return (
    <div>
      <SettingRow label="Master volume">
        <Slider value={s.masterVolume} min={0} max={1} step={0.01} format={pct} onChange={(v) => updateClientSettings({ masterVolume: v })} />
      </SettingRow>
      <SettingRow label="Weapons" hint="Gunfire, reloads, weapon swaps">
        <Slider value={s.weaponVolume} min={0} max={1} step={0.01} format={pct} onChange={(v) => updateClientSettings({ weaponVolume: v })} />
      </SettingRow>
      <SettingRow label="Players" hint="Footsteps, jumps, hits, deaths">
        <Slider value={s.playerVolume} min={0} max={1} step={0.01} format={pct} onChange={(v) => updateClientSettings({ playerVolume: v })} />
      </SettingRow>
      <SettingRow label="Interface & announcer" hint="Hit markers, kill sounds, round cues">
        <Slider value={s.uiVolume} min={0} max={1} step={0.01} format={pct} onChange={(v) => updateClientSettings({ uiVolume: v })} />
      </SettingRow>
      <SettingRow label="Mute when tab is in background">
        <Toggle value={s.muteWhenUnfocused} onChange={(v) => updateClientSettings({ muteWhenUnfocused: v })} />
      </SettingRow>
    </div>
  );
}

export function VideoSettingsPanel({ inGame = false }: { inGame?: boolean }) {
  const s = useClientSettings();
  const qualities: GraphicsQuality[] = ["low", "medium", "high", "ultra"];
  return (
    <div>
      <SettingRow label="Quality preset" hint={inGame ? "Anti-aliasing changes apply next match" : undefined}>
        <Segmented options={qualities} value={s.quality} onChange={(v) => updateClientSettings({ quality: v })} />
      </SettingRow>
      <SettingRow label="Field of view">
        <Slider value={s.fov} min={65} max={110} step={1} format={(v) => `${v}°`} onChange={(v) => updateClientSettings({ fov: v })} />
      </SettingRow>
      <SettingRow label="Render scale" hint="Lower = more FPS">
        <Slider value={s.renderScale} min={0.5} max={1.25} step={0.05} format={pct} onChange={(v) => updateClientSettings({ renderScale: v })} />
      </SettingRow>
      <SettingRow label="Shadows">
        <Toggle value={s.shadows} onChange={(v) => updateClientSettings({ shadows: v })} />
      </SettingRow>
      <SettingRow label="Screen shake">
        <Slider value={s.screenShake} min={0} max={1} step={0.05} format={pct} onChange={(v) => updateClientSettings({ screenShake: v })} />
      </SettingRow>
      <SettingRow label="View bobbing">
        <Toggle value={s.viewBob} onChange={(v) => updateClientSettings({ viewBob: v })} />
      </SettingRow>
      <SettingRow label="Show FPS counter">
        <Toggle value={s.showFps} onChange={(v) => updateClientSettings({ showFps: v })} />
      </SettingRow>
      <SettingRow label="Show ping">
        <Toggle value={s.showPing} onChange={(v) => updateClientSettings({ showPing: v })} />
      </SettingRow>
    </div>
  );
}

const CROSSHAIR_COLORS = ["#ffffff", "#4dff7c", "#ffe14d", "#4fd8ff", "#ff4df0", "#ff4d4d"];

export function CrosshairSettingsPanel() {
  const s = useClientSettings();
  const styles: CrosshairStyle[] = ["cross", "tee", "dot", "circle"];
  return (
    <div>
      <div className="bg-white/[0.03] hover:bg-white/[0.05] transition border-b border-white/5 px-5 py-6 flex items-center justify-center">
        <div
          className="relative w-48 h-28 border border-[#26262b]"
          style={{ background: "linear-gradient(180deg,#8fd0f0 0%,#9fdcff 55%,#3a4046 56%,#24282b 100%)" }}
        >
          <Crosshair preview />
        </div>
      </div>
      <SettingRow label="Style">
        <Segmented options={styles} value={s.crosshairStyle} onChange={(v) => updateClientSettings({ crosshairStyle: v })} />
      </SettingRow>
      <SettingRow label="Color">
        <div className="flex gap-1.5">
          {CROSSHAIR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Crosshair color ${c}`}
              onClick={() => updateClientSettings({ crosshairColor: c })}
              className={`w-6 h-6 border-2 ${s.crosshairColor === c ? "border-white scale-110" : "border-transparent"}`}
              style={{ background: c }}
            />
          ))}
        </div>
      </SettingRow>
      <SettingRow label="Size">
        <Slider value={s.crosshairSize} min={10} max={40} step={1} format={(v) => `${v}px`} onChange={(v) => updateClientSettings({ crosshairSize: v })} />
      </SettingRow>
      <SettingRow label="Dynamic spread" hint="Crosshair opens while moving & firing">
        <Toggle value={s.crosshairDynamic} onChange={(v) => updateClientSettings({ crosshairDynamic: v })} />
      </SettingRow>
      <SettingRow label="Hit markers">
        <Toggle value={s.hitMarkers} onChange={(v) => updateClientSettings({ hitMarkers: v })} />
      </SettingRow>
      <SettingRow label="Damage numbers">
        <Toggle value={s.damageNumbers} onChange={(v) => updateClientSettings({ damageNumbers: v })} />
      </SettingRow>
    </div>
  );
}

export function AimSettingsPanel({
  mouseSens,
  aimSens,
  onChange,
}: {
  mouseSens: number;
  aimSens: number;
  onChange: (patch: { mouseSens?: number; aimSens?: number }) => void;
}) {
  const s = useClientSettings();
  return (
    <div>
      <SettingRow label="Mouse sensitivity">
        <Slider value={mouseSens} min={0.1} max={2.5} step={0.01} format={(v) => `${v.toFixed(2)}x`} onChange={(v) => onChange({ mouseSens: v })} />
      </SettingRow>
      <SettingRow label="Aim (ADS) sensitivity" hint="Relative to hip-fire, scaled by zoom">
        <Slider value={aimSens} min={0.1} max={2.5} step={0.01} format={(v) => `${v.toFixed(2)}x`} onChange={(v) => onChange({ aimSens: v })} />
      </SettingRow>
      <SettingRow label="Aim down sights">
        <Segmented options={["hold", "toggle"] as const} value={s.adsMode} onChange={(v) => updateClientSettings({ adsMode: v })} />
      </SettingRow>
      <SettingRow label="Invert vertical look">
        <Toggle value={s.invertY} onChange={(v) => updateClientSettings({ invertY: v })} />
      </SettingRow>
      <SettingRow label="Scroll wheel switches weapon" hint="Turn off if you play on a touchpad">
        <Toggle value={s.wheelSwitch} onChange={(v) => updateClientSettings({ wheelSwitch: v })} />
      </SettingRow>
    </div>
  );
}
