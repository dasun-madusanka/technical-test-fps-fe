"use client";

import { useEffect, useState } from "react";
import { useViewer } from "@/app/components/ui/useViewer";
import { Badge, EmptyState, LinkButton, Panel, SectionTitle } from "@/app/components/ui/ui";
import { rankTitle } from "@/lib/progression";

interface LeaderboardPlayer {
  username: string;
  rating: number;
  level?: number;
  kills: number;
  deaths: number;
  kd: number;
  matches?: number;
}

const PERIODS = [
  { key: "daily", label: "Today" },
  { key: "weekly", label: "This week" },
  { key: "all-time", label: "All time" },
] as const;

const PODIUM = [
  { place: 2, h: "h-28", color: "#cfd6de" },
  { place: 1, h: "h-36", color: "#ffc02e" },
  { place: 3, h: "h-24", color: "#d08a4e" },
];

export default function LeaderboardPage() {
  const { viewer } = useViewer();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["key"]>("weekly");
  const [sort, setSort] = useState<"kills" | "rating">("kills");
  const [players, setPlayers] = useState<LeaderboardPlayer[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/leaderboard?period=${period}&sort=${sort}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => !cancelled && setPlayers(data.players ?? []))
      .catch(() => !cancelled && setPlayers([]));
    return () => {
      cancelled = true;
    };
  }, [period, sort]);

  const loading = players === null;
  const top = (players ?? []).slice(0, 3);
  const myIndex = players?.findIndex((p) => p.username === viewer?.username) ?? -1;

  return (
    <div className="space-y-6 ui-stagger">
      <SectionTitle
        eyebrow="Global rankings"
        title="Leaderboard"
        right={
          <div className="flex flex-wrap gap-1 justify-end">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => {
                  setPlayers(null);
                  setPeriod(p.key);
                }}
                className={`ui-tab ${period === p.key ? "ui-tab-active" : ""}`}
              >
                {p.label}
              </button>
            ))}
            <span className="w-2" />
            {(["kills", "rating"] as const).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setPlayers(null);
                  setSort(s);
                }}
                className={`ui-tab ${sort === s ? "ui-tab-active" : ""}`}
              >
                {s === "kills" ? "Most kills" : "Ranked SR"}
              </button>
            ))}
          </div>
        }
      />

      {viewer?.isGuest && (
        <Panel className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="text-sm text-white/75 flex-1">Guests don&apos;t appear on the leaderboard. Create an account to get ranked — your guest kills count.</p>
          <LinkButton href="/register?next=/leaderboard" variant="primary" size="sm">
            Get ranked
          </LinkButton>
        </Panel>
      )}

      {/* podium */}
      {!loading && top.length > 0 && (
        <div className="grid grid-cols-3 gap-3 items-end max-w-3xl mx-auto">
          {PODIUM.map(({ place, h, color }) => {
            const p = top[place - 1];
            if (!p) return <div key={place} />;
            return (
              <div key={place} className="flex flex-col items-center text-center">
                <div className="ui-display text-white text-lg truncate max-w-full">{p.username}</div>
                <div className="ui-font text-sm mb-2" style={{ color }}>
                  {sort === "kills" ? `${p.kills} kills` : `${p.rating} SR`}
                </div>
                <div className={`w-full ${h} ui-panel flex items-start justify-center pt-3`} style={{ boxShadow: `inset 0 3px 0 ${color}` }}>
                  <span className="ui-display text-5xl" style={{ color }}>
                    {place}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Panel className="p-0 overflow-hidden">
        <div className="grid grid-cols-[52px_1fr_70px_70px_70px_110px] px-5 py-3 hud-label border-b border-white/10">
          <span>#</span>
          <span>PLAYER</span>
          <span className="text-right">K</span>
          <span className="text-right">D</span>
          <span className="text-right">K/D</span>
          <span className="text-right">RANK</span>
        </div>
        {loading ? (
          <div className="p-5 space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 ui-skeleton" />
            ))}
          </div>
        ) : players!.length === 0 ? (
          <EmptyState title="NO RANKED PLAYERS YET">Win a few fights and your name goes here.</EmptyState>
        ) : (
          players!.map((p, i) => {
            const r = rankTitle(p.rating);
            const isMe = i === myIndex;
            return (
              <div
                key={p.username}
                className={`grid grid-cols-[52px_1fr_70px_70px_70px_110px] px-5 py-2.5 items-center border-t border-white/5 transition ${
                  isMe ? "bg-[#ffc02e]/15" : "hover:bg-white/[0.04]"
                }`}
              >
                <span className="ui-font" style={{ color: i < 3 ? PODIUM.find((x) => x.place === i + 1)?.color : "rgba(255,255,255,0.45)" }}>
                  {i + 1}
                </span>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="ui-font text-xs w-7 h-7 flex items-center justify-center bg-white/10 text-white shrink-0">{p.level ?? 1}</span>
                  <span className="truncate text-white">{p.username}</span>
                  {isMe && <Badge>YOU</Badge>}
                </span>
                <span className="text-right ui-font text-white">{p.kills}</span>
                <span className="text-right ui-font text-white/55">{p.deaths}</span>
                <span className="text-right font-mono text-sm text-white/85">{Number(p.kd).toFixed(2)}</span>
                <span className="text-right">
                  <span className="ui-font text-xs tracking-widest" style={{ color: r.color }}>
                    {r.name}
                  </span>
                </span>
              </div>
            );
          })
        )}
      </Panel>
    </div>
  );
}
