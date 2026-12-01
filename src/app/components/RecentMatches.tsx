"use client";

import { useCallback, useEffect, useState } from "react";
import { guestHeaders } from "@/lib/tabSession";
import { Button, EmptyState } from "@/app/components/ui/ui";

export interface MatchRow {
  id: string;
  mode: string;
  won: boolean;
  kills: number;
  deaths: number;
  headshots: number;
  bestStreak: number;
  damage: number;
  placement: number | null;
  xpGained: number;
  ratingDelta: number;
  createdAt: string;
}

export interface HistorySummary {
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  headshots: number;
  damage: number;
  bestStreak: number;
  mostKills: number;
}

const MODE_LABEL: Record<string, { label: string; color: string }> = {
  arena: { label: "ARENA", color: "#ffc02e" },
  duel: { label: "RANKED", color: "#ff4d4d" },
  private: { label: "PRIVATE", color: "#b48cff" },
};

export function timeAgo(iso: string) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString();
}

export function useHistory(limit: number, mode = "all") {
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      const q = new URLSearchParams({ limit: String(limit), mode });
      if (after) q.set("cursor", after);
      try {
        const res = await fetch(`/api/history?${q}`, { headers: guestHeaders(), cache: "no-store" });
        const data = await res.json();
        setMatches((prev) => (after ? [...prev, ...data.matches] : data.matches));
        setSummary(data.summary);
        setCursor(data.nextCursor);
      } catch {
        /* leave what we have */
      } finally {
        setLoading(false);
      }
    },
    [limit, mode],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(null);
  }, [load]);

  return { matches, summary, loading, hasMore: !!cursor, loadMore: () => load(cursor) };
}

export function MatchRowView({ m, compact = false }: { m: MatchRow; compact?: boolean }) {
  const mode = MODE_LABEL[m.mode] ?? MODE_LABEL.arena;
  const result = m.won ? "WIN" : m.mode === "arena" ? (m.placement ? `#${m.placement}` : "—") : "LOSS";
  return (
    <div
      className={`flex items-center gap-3 bg-white/[0.03] hover:bg-white/[0.06] transition px-3 ${compact ? "py-2" : "py-3"} border-l-2`}
      style={{ borderColor: m.won ? "#4dff7c" : m.mode === "arena" ? mode.color : "#ff4d4d" }}
    >
      <div className="w-14 shrink-0">
        <div className={`ui-font text-lg leading-none ${m.won ? "text-emerald-300" : "text-white/80"}`}>{result}</div>
        <div className="text-[9px] ui-font tracking-[0.2em] mt-1" style={{ color: mode.color }}>
          {mode.label}
        </div>
      </div>
      <div className="flex-1 grid grid-cols-3 gap-2 text-center">
        <div>
          <div className="ui-font text-white">{m.kills}</div>
          <div className="text-[9px] text-white/40 ui-font tracking-widest">KILLS</div>
        </div>
        <div>
          <div className="ui-font text-white/70">{m.deaths}</div>
          <div className="text-[9px] text-white/40 ui-font tracking-widest">DEATHS</div>
        </div>
        <div>
          <div className="ui-font text-[#ff8b8b]">{m.headshots}</div>
          <div className="text-[9px] text-white/40 ui-font tracking-widest">HS</div>
        </div>
      </div>
      {!compact && (
        <div className="hidden sm:block w-24 text-right">
          <div className="ui-font text-[#ffc02e]">+{m.xpGained} XP</div>
          {m.ratingDelta !== 0 && (
            <div className={`text-xs font-mono ${m.ratingDelta > 0 ? "text-emerald-300" : "text-red-300"}`}>
              {m.ratingDelta > 0 ? "+" : ""}
              {m.ratingDelta} SR
            </div>
          )}
        </div>
      )}
      <div className="w-16 text-right text-[11px] font-mono text-white/40">{timeAgo(m.createdAt)}</div>
    </div>
  );
}

export default function RecentMatches({ limit = 5, compact = false }: { limit?: number; compact?: boolean }) {
  const { matches, loading } = useHistory(limit);
  if (loading && matches.length === 0) {
    return (
      <div className="space-y-2">
        {Array.from({ length: Math.min(limit, 3) }).map((_, i) => (
          <div key={i} className="h-12 ui-skeleton" />
        ))}
      </div>
    );
  }
  if (matches.length === 0) return <EmptyState title="NO MATCHES YET">Play a round and it will show up here.</EmptyState>;
  return (
    <div className="space-y-1.5">
      {matches.map((m) => (
        <MatchRowView key={m.id} m={m} compact={compact} />
      ))}
    </div>
  );
}

export function LoadMore({ onClick, loading }: { onClick: () => void; loading: boolean }) {
  return (
    <div className="flex justify-center mt-4">
      <Button onClick={onClick} disabled={loading} size="sm">
        {loading ? "Loading…" : "Load more"}
      </Button>
    </div>
  );
}
