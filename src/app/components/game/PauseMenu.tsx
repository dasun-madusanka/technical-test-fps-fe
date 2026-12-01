"use client";

import { useState } from "react";
import {
  AimSettingsPanel,
  AudioSettingsPanel,
  CrosshairSettingsPanel,
  VideoSettingsPanel,
} from "./SettingsControls";

const TABS = ["Aim", "Audio", "Video", "Crosshair", "Controls"] as const;
type Tab = (typeof TABS)[number];

export interface PauseMenuProps {
  title: string;
  subtitle?: string;
  mouseSens: number;
  aimSens: number;
  bindings: { label: string; key: string }[];
  onControlsChange: (patch: { mouseSens?: number; aimSens?: number }) => void;
  onResume: () => void;
  onLeave: () => void;
}

function formatKey(code: string) {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Arrow")) return code.slice(5) + " ↑";
  return code.replace("Left", " L").replace("Right", " R");
}

export default function PauseMenu(props: PauseMenuProps) {
  const [view, setView] = useState<"main" | "settings">("main");
  const [tab, setTab] = useState<Tab>("Aim");

  return (
    <div className="absolute inset-0 z-40 menu-overlay flex items-center justify-center p-4" onMouseDown={(e) => e.stopPropagation()}>
      <div className="w-full max-w-4xl flex flex-col md:flex-row gap-6 max-h-[92vh]">
        {/* left column */}
        <div className="md:w-64 shrink-0 flex flex-col">
          <div className="mb-6">
            <div className="hud-font text-[11px] tracking-[0.4em] text-[#ffc02e]">PAUSED · MATCH STILL LIVE</div>
            <h2 className="hud-announce-title text-white text-4xl mt-1" style={{ animation: "none" }}>
              {props.title}
            </h2>
            {props.subtitle && <p className="text-white/60 text-sm mt-1">{props.subtitle}</p>}
          </div>
          <button className="menu-btn menu-btn-primary" onClick={props.onResume}>
            ▶ Resume
          </button>
          <button
            className={`menu-btn ${view === "settings" ? "menu-btn-active" : ""}`}
            onClick={() => setView(view === "settings" ? "main" : "settings")}
          >
            ⚙ Settings
          </button>
          <button className="menu-btn hover:!text-red-400" onClick={props.onLeave}>
            ⎋ Leave match
          </button>
          <p className="text-white/35 text-[11px] font-mono mt-6 leading-relaxed">
            Click Resume (or the game) to re-lock the mouse. Hold TAB in-game for the scoreboard.
          </p>
        </div>

        {/* right column */}
        <div className="flex-1 min-w-0 overflow-y-auto">
          {view === "main" ? (
            <div className="hud-panel p-5">
              <div className="hud-font text-sm tracking-[0.3em] text-white/60 mb-3">CONTROLS</div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {[
                  ...props.bindings,
                  { label: "Sprint", key: "ShiftLeft" },
                  { label: "Fire", key: "Mouse L" },
                  { label: "Aim down sights", key: "Mouse R" },
                  { label: "Switch weapon", key: "1 / 2 / 3 · Wheel" },
                  { label: "Last weapon", key: "KeyQ" },
                  { label: "Scoreboard", key: "Tab" },
                ].map((b) => (
                  <div key={b.label} className="flex justify-between border-b border-white/5 py-1">
                    <span className="text-white/70">{b.label}</span>
                    <span className="font-mono text-[#ffc02e]">{formatKey(b.key)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap gap-1 mb-3">
                {TABS.map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`hud-font text-xs tracking-[0.2em] px-4 py-2 uppercase ${
                      tab === t ? "bg-[#ffc02e] text-black" : "bg-white/5 text-white/60 hover:text-white"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {tab === "Aim" && (
                <AimSettingsPanel mouseSens={props.mouseSens} aimSens={props.aimSens} onChange={props.onControlsChange} />
              )}
              {tab === "Audio" && <AudioSettingsPanel />}
              {tab === "Video" && <VideoSettingsPanel inGame />}
              {tab === "Crosshair" && <CrosshairSettingsPanel />}
              {tab === "Controls" && (
                <div className="hud-panel p-5 text-sm text-white/70">
                  Key bindings can be changed on the Settings page (from the main menu). Current bindings:
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    {props.bindings.map((b) => (
                      <div key={b.label} className="flex justify-between border-b border-white/5 py-1">
                        <span>{b.label}</span>
                        <span className="font-mono text-[#ffc02e]">{formatKey(b.key)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-white/35 text-[11px] font-mono mt-3">Changes apply instantly and are saved automatically.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
