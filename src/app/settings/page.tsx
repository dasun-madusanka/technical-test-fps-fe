"use client";

import { useEffect, useState } from "react";
import Navbar from "@/app/components/Navbar";
import {
  AimSettingsPanel,
  AudioSettingsPanel,
  CrosshairSettingsPanel,
  VideoSettingsPanel,
} from "@/app/components/game/SettingsControls";
import { getClientSettings, resetClientSettings, updateClientSettings } from "@/game/settings/clientSettings";

interface Settings {
  mouseSens: number;
  aimSens: number;
  keyForward: string;
  keyBackward: string;
  keyLeft: string;
  keyRight: string;
  keyJump: string;
  keyReload: string;
}

const DEFAULTS: Settings = {
  mouseSens: 0.7,
  aimSens: 0.65,
  keyForward: "KeyW",
  keyBackward: "KeyS",
  keyLeft: "KeyA",
  keyRight: "KeyD",
  keyJump: "Space",
  keyReload: "KeyR",
};

type KeyBindingField = Extract<keyof Settings, `key${string}`>;

const KEY_LABELS: { field: KeyBindingField; label: string }[] = [
  { field: "keyForward", label: "Forward" },
  { field: "keyBackward", label: "Backward" },
  { field: "keyLeft", label: "Strafe left" },
  { field: "keyRight", label: "Strafe right" },
  { field: "keyJump", label: "Jump" },
  { field: "keyReload", label: "Reload" },
];

// keys the game already uses for fixed actions
const RESERVED = new Set(["Digit1", "Digit2", "Digit3", "KeyQ", "Tab", "Escape", "ShiftLeft", "ShiftRight"]);

const TABS = ["Controls", "Audio", "Video", "Crosshair"] as const;

export default function SettingsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Controls");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [listeningFor, setListeningFor] = useState<KeyBindingField | null>(null);
  const [bindError, setBindError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetch("/api/settings").then((r) => r.json()), fetch("/api/auth/me").then((r) => r.json()).catch(() => null)])
      .then(([db, me]) => {
        const guest = !me?.user;
        setIsGuest(guest);
        const local = getClientSettings();
        const base: Settings = { ...DEFAULTS, ...pick(db) };
        setSettings(guest ? { ...base, ...pick(local) } : base);
      })
      .catch(() => setSettings({ ...DEFAULTS }));
  }, []);

  useEffect(() => {
    if (!listeningFor) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.code === "Escape") {
        setListeningFor(null);
        return;
      }
      if (RESERVED.has(e.code)) {
        setBindError(`${formatKeyCode(e.code)} is reserved for another action.`);
        setListeningFor(null);
        return;
      }
      setSettings((prev) => {
        if (!prev) return prev;
        const next = { ...prev };
        // swap if another action already uses this key
        const clash = KEY_LABELS.find(({ field }) => field !== listeningFor && prev[field] === e.code);
        if (clash) next[clash.field] = prev[listeningFor];
        next[listeningFor] = e.code;
        return next;
      });
      setBindError(null);
      setListeningFor(null);
      setStatus("idle");
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [listeningFor]);

  const save = async () => {
    if (!settings) return;
    setStatus("saving");
    if (isGuest) {
      updateClientSettings(settings);
      setStatus("saved");
      return;
    }
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  };

  if (!settings) {
    return (
      <div className="min-h-screen bg-black">
        <Navbar />
        <main className="flex items-center justify-center py-20">
          <p className="text-[#7a7a82] font-mono">Loading settings...</p>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black">
      <Navbar />
      <main className="px-4 sm:px-6 py-6">
        <div className="max-w-5xl mx-auto">
          <h1 className="hud-font text-3xl tracking-[0.2em] text-white mb-5">SETTINGS</h1>
          <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6">
            <div className="flex md:flex-col gap-2 overflow-x-auto">
              {TABS.map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`flex items-center gap-3 text-left px-4 py-3.5 text-sm font-bold uppercase tracking-wide transition shrink-0 ${
                    tab === t ? "xa-tab-active" : "xa-tab-inactive hover:text-white"
                  }`}
                >
                  <TabIcon tab={t} active={tab === t} />
                  {t}
                </button>
              ))}
            </div>

            <div>
              {tab === "Controls" && (
                <>
                  <AimSettingsPanel
                    mouseSens={settings.mouseSens}
                    aimSens={settings.aimSens}
                    onChange={(patch) => {
                      setSettings({ ...settings, ...patch });
                      setStatus("idle");
                    }}
                  />

                  <div className="flex items-center justify-between px-1 pt-6 pb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#c9c9cf]">Key bindings</span>
                    <button
                      className="text-xs text-[#8a8a90] hover:text-white"
                      onClick={() => {
                        setSettings({ ...settings, ...pickKeys(DEFAULTS) });
                        setStatus("idle");
                      }}
                    >
                      ↺ Reset all
                    </button>
                  </div>
                  {KEY_LABELS.map(({ field, label }) => (
                    <div key={field} className="flex items-center justify-between xa-panel px-5 py-3.5 -mt-px">
                      <span className="text-sm text-[#d7d7dd]">{label}</span>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => setListeningFor(field)}
                          className={`px-3 py-1.5 font-mono text-xs min-w-[96px] text-center border ${
                            listeningFor === field
                              ? "border-[#ffc02e] text-[#ffc02e] animate-pulse"
                              : "border-[#26262b] bg-[#1c1c20] hover:bg-[#26262b] text-white"
                          }`}
                        >
                          {listeningFor === field ? "Press a key…" : formatKeyCode(settings[field])}
                        </button>
                        <button
                          title="Reset to default"
                          className="text-[#8a8a90] hover:text-white disabled:opacity-30"
                          disabled={settings[field] === DEFAULTS[field]}
                          onClick={() => {
                            setSettings({ ...settings, [field]: DEFAULTS[field] });
                            setStatus("idle");
                          }}
                        >
                          ↺
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="xa-panel px-5 py-3 -mt-px text-[12px] text-[#6c6c74] font-mono">
                    Fixed: Shift sprint · Mouse L fire · Mouse R aim · 1/2/3/wheel weapons · Q last weapon · Tab scoreboard · Esc menu
                  </div>
                  {bindError && <p className="text-red-400 text-xs font-mono mt-3">{bindError}</p>}

                  <div className="pt-6 flex items-center gap-4">
                    <button onClick={save} disabled={status === "saving"} className="xa-btn-primary px-6 py-2.5 text-sm disabled:opacity-50">
                      {status === "saving" ? "SAVING..." : "SAVE CONTROLS"}
                    </button>
                    <span className="text-xs font-mono text-[#8a8a90]">
                      {status === "saved" && "✓ Saved"}
                      {status === "error" && <span className="text-red-400">Could not save — try again</span>}
                      {status === "idle" && isGuest && "Playing as guest — saved on this device"}
                    </span>
                  </div>
                </>
              )}

              {tab === "Audio" && <AudioSettingsPanel />}
              {tab === "Video" && <VideoSettingsPanel />}
              {tab === "Crosshair" && <CrosshairSettingsPanel />}

              {tab !== "Controls" && (
                <div className="flex items-center justify-between pt-5">
                  <span className="text-xs font-mono text-[#6c6c74]">Changes apply instantly (even mid-match) and are saved on this device.</span>
                  <button
                    className="text-xs text-[#8a8a90] hover:text-white"
                    onClick={() => {
                      const keys = {
                        Audio: ["masterVolume", "weaponVolume", "playerVolume", "uiVolume", "muteWhenUnfocused"],
                        Video: ["fov", "quality", "renderScale", "shadows", "showFps", "showPing", "screenShake", "viewBob"],
                        Crosshair: ["crosshairStyle", "crosshairColor", "crosshairSize", "crosshairDynamic", "hitMarkers", "damageNumbers"],
                      }[tab] as Parameters<typeof resetClientSettings>[0];
                      resetClientSettings(keys);
                    }}
                  >
                    ↺ Reset {tab.toLowerCase()}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function pick(src: Partial<Settings> | null | undefined): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (!src) return out;
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const v = src[k];
    if (v !== undefined && v !== null) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function pickKeys(src: Settings) {
  const out: Partial<Settings> = {};
  for (const { field } of KEY_LABELS) out[field] = src[field];
  return out;
}

function TabIcon({ tab, active }: { tab: string; active: boolean }) {
  const color = active ? "#0a0a0a" : "#8a8a90";
  const common = { width: 16, height: 16, fill: "none", stroke: color, strokeWidth: 2 } as const;
  if (tab === "Crosshair")
    return (
      <svg {...common} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="7" />
        <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
      </svg>
    );
  if (tab === "Controls")
    return (
      <svg {...common} viewBox="0 0 24 24">
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
      </svg>
    );
  if (tab === "Video")
    return (
      <svg {...common} viewBox="0 0 24 24">
        <rect x="2" y="4" width="20" height="14" rx="1" />
        <path d="M8 21h8M12 18v3" />
      </svg>
    );
  return (
    <svg {...common} viewBox="0 0 24 24">
      <path d="M3 10v4h4l5 5V5L7 10H3Z" />
      <path d="M16 8a5 5 0 0 1 0 8" />
    </svg>
  );
}

function formatKeyCode(code: string): string {
  if (code === "Space") return "Space";
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Arrow")) return code.slice(5) + " Arrow";
  return code;
}
