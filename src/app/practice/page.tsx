"use client";

import { useEffect, useMemo, useState } from "react";
import GameScreen from "@/app/components/game/GameScreen";
import MenuChrome from "@/app/components/ui/MenuChrome";
import { Badge, Button, Panel, SectionTitle } from "@/app/components/ui/ui";
import { BotDifficulty, DEFAULT_PRACTICE, PracticeOptions } from "@/game/practice/LocalGameServer";

const DIFFS: { key: BotDifficulty; label: string; desc: string; color: string }[] = [
  { key: "easy", label: "Recruit", desc: "Slow reactions, loose aim. Learn the map.", color: "#4dff7c" },
  { key: "normal", label: "Soldier", desc: "Fair fights. Bots strafe and punish mistakes.", color: "#ffc02e" },
  { key: "hard", label: "Veteran", desc: "Fast, accurate and they love headshots.", color: "#ff4d4d" },
];

const STORAGE_KEY = "vf_practice_opts";

function loadOpts(): PracticeOptions {
  if (typeof window === "undefined") return DEFAULT_PRACTICE;
  try {
    return { ...DEFAULT_PRACTICE, ...JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    return DEFAULT_PRACTICE;
  }
}

/** Offline Bot Training — same engine, map and HUD as online play. */
export default function PracticePage() {
  const [opts, setOpts] = useState<PracticeOptions>(DEFAULT_PRACTICE);
  const [started, setStarted] = useState(false);
  // restore last setup after hydration (localStorage is client-only)
  useEffect(() => {
    setOpts(loadOpts()); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  // stable object so the game doesn't reboot on every render
  const frozen = useMemo(() => ({ ...opts }), [started]); // eslint-disable-line react-hooks/exhaustive-deps

  if (started) return <GameScreen mode="practice" practice={frozen} />;

  const set = (patch: Partial<PracticeOptions>) => setOpts((o) => ({ ...o, ...patch }));
  const start = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(opts));
    } catch {
      /* ignore */
    }
    setStarted(true);
  };

  return (
    <MenuChrome>
      <div className="max-w-5xl mx-auto space-y-6 ui-stagger">
        <SectionTitle eyebrow="Offline · no stats affected" title="Bot Training" right={<Badge color="#5fd4ff">SAME MAP · SAME RULES</Badge>} />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {DIFFS.map((d) => (
            <button
              key={d.key}
              onClick={() => set({ difficulty: d.key })}
              className={`ui-panel ui-card-hover p-5 text-left ${opts.difficulty === d.key ? "ui-panel-accent" : ""}`}
              style={opts.difficulty === d.key ? { boxShadow: `inset 0 0 0 1px ${d.color}` } : undefined}
            >
              <div className="ui-font text-xs tracking-[0.3em]" style={{ color: d.color }}>
                {d.key.toUpperCase()}
              </div>
              <div className="ui-display text-2xl text-white mt-1">{d.label}</div>
              <p className="text-white/55 text-sm mt-2">{d.desc}</p>
            </button>
          ))}
        </div>

        <Panel className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <Choice label="BOTS" value={opts.bots} options={[1, 2, 3, 4, 5, 7]} onChange={(v) => set({ bots: v })} />
          <Choice label="KILLS TO WIN" value={opts.scoreLimit} options={[10, 20, 30]} onChange={(v) => set({ scoreLimit: v })} />
          <Choice label="MINUTES" value={opts.roundMinutes} options={[3, 5, 10]} onChange={(v) => set({ roundMinutes: v })} />
        </Panel>

        <div className="flex flex-col sm:flex-row gap-3 items-center">
          <Button variant="primary" size="lg" className="min-w-[280px]" onClick={start}>
            ▶ Start training
          </Button>
          <p className="text-white/45 text-sm">Tip: hold right-click to aim, Shift to sprint, and the shotgun (3) wins close fights.</p>
        </div>
      </div>
    </MenuChrome>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: number; options: number[]; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="hud-label mb-2">{label}</div>
      <div className="flex gap-1">
        {options.map((o) => (
          <button key={o} onClick={() => onChange(o)} className={`ui-tab flex-1 !text-base ${value === o ? "ui-tab-active" : ""}`}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
