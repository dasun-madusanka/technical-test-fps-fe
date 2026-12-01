"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useViewer } from "@/app/components/ui/useViewer";
import { Badge, LinkButton, Panel, ProgressBar, SectionTitle, StatTile } from "@/app/components/ui/ui";
import { LoadMore, MatchRowView, useHistory } from "@/app/components/RecentMatches";
import { rankTitle } from "@/lib/progression";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "arena", label: "Arena" },
  { key: "duel", label: "Ranked" },
  { key: "private", label: "Private" },
] as const;

const RANK_STEPS = [0, 1000, 1120, 1250, 1400, 1600];

function Career() {
  const params = useSearchParams();
  const welcome = params.get("welcome") === "1";
  const { viewer, loading } = useViewer();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const { matches, summary, loading: histLoading, hasMore, loadMore } = useHistory(15, filter);
  const isGuest = !viewer || viewer.isGuest;

  if (loading) return <div className="h-64 ui-skeleton" />;

  const kd = summary ? (summary.deaths ? summary.kills / summary.deaths : summary.kills) : 0;
  const winRate = summary && summary.matches ? (summary.wins / summary.matches) * 100 : 0;
  const hsRate = summary && summary.kills ? (summary.headshots / summary.kills) * 100 : 0;
  const rank = rankTitle(viewer?.rating ?? 1000);
  const nextRankAt = RANK_STEPS.find((s) => s > (viewer?.rating ?? 1000));

  return (
    <div className="space-y-6 ui-stagger">
      {welcome && (
        <Panel accent className="p-4 text-sm text-white/80">
          🎉 Account created — welcome to the squad, <b className="text-white">{viewer?.username}</b>. Ranked, lobbies and loadouts are now unlocked.
        </Panel>
      )}

      {/* ---------- player header ---------- */}
      <Panel accent className="p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center gap-6">
          <span
            className="ui-display w-24 h-24 flex items-center justify-center text-5xl text-black shrink-0"
            style={{
              background: isGuest ? "#8a96a3" : "#ffc02e",
              clipPath: "polygon(25% 0,100% 0,100% 75%,75% 100%,0 100%,0 25%)",
            }}
          >
            {viewer?.level ?? 1}
          </span>
          <div className="flex-1 min-w-0">
            <div className="ui-eyebrow">{isGuest ? "Guest career · this device" : "Career"}</div>
            <h1 className="ui-display text-white text-4xl truncate">{viewer?.username ?? "New player"}</h1>
            <div className="flex flex-wrap gap-2 mt-2">
              {isGuest ? (
                <Badge color="#8a96a3">GUEST</Badge>
              ) : (
                <Badge color={rank.color}>
                  {rank.name} · {viewer?.rating} SR
                </Badge>
              )}
              {viewer && (
                <Badge color="#9fdcff">MEMBER SINCE {new Date(viewer.createdAt).toLocaleDateString()}</Badge>
              )}
            </div>
            <div className="mt-4 max-w-md">
              <div className="flex justify-between text-[11px] font-mono text-white/50 mb-1">
                <span>LEVEL {viewer?.level ?? 1} → {(viewer?.level ?? 1) + 1}</span>
                <span>
                  {viewer?.xpIntoLevel ?? 0} / {viewer?.xpForNext ?? 120} XP
                </span>
              </div>
              <ProgressBar pct={viewer?.levelPct ?? 0} height={8} color={isGuest ? "#8a96a3" : "#ffc02e"} />
            </div>
          </div>
          {!isGuest && nextRankAt && (
            <div className="md:w-56">
              <div className="hud-label">NEXT RANK</div>
              <div className="ui-font text-white text-lg">{rankTitle(nextRankAt).name}</div>
              <div className="text-xs text-white/50 font-mono">{nextRankAt - (viewer?.rating ?? 0)} SR to go · ranked 1v1</div>
            </div>
          )}
        </div>
        {isGuest && (
          <div className="mt-6 flex flex-col sm:flex-row sm:items-center gap-3 bg-[#ffc02e]/10 px-4 py-3 border-l-2 border-[#ffc02e]">
            <p className="text-sm text-white/80 flex-1">
              This history is saved on <b>this device</b>. Create a free account to keep it everywhere and unlock ranked play.
            </p>
            <LinkButton href="/register" variant="primary" size="sm">
              Save my progress
            </LinkButton>
          </div>
        )}
      </Panel>

      {/* ---------- lifetime stats ---------- */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        <StatTile label="MATCHES" value={summary?.matches ?? 0} />
        <StatTile label="WINS" value={summary?.wins ?? 0} sub={`${winRate.toFixed(0)}% win rate`} tone="#4dff7c" />
        <StatTile label="KILLS" value={summary?.kills ?? 0} />
        <StatTile label="DEATHS" value={summary?.deaths ?? 0} tone="#c9c9cf" />
        <StatTile label="K/D" value={kd.toFixed(2)} tone="#ffc02e" />
        <StatTile label="HEADSHOTS" value={summary?.headshots ?? 0} sub={`${hsRate.toFixed(0)}% of kills`} tone="#ff8b8b" />
        <StatTile label="BEST STREAK" value={summary?.bestStreak ?? 0} tone="#5fd4ff" />
        <StatTile label="MOST KILLS" value={summary?.mostKills ?? 0} />
      </div>

      {/* ---------- history ---------- */}
      <Panel className="p-5 md:p-6">
        <SectionTitle
          eyebrow="Match history"
          title="Recent games"
          right={
            <div className="flex gap-1">
              {FILTERS.map((f) => (
                <button key={f.key} onClick={() => setFilter(f.key)} className={`ui-tab ${filter === f.key ? "ui-tab-active" : ""}`}>
                  {f.label}
                </button>
              ))}
            </div>
          }
        />
        {matches.length === 0 && !histLoading ? (
          <div className="text-center py-10">
            <div className="ui-font text-white/70 tracking-[0.2em]">NO MATCHES HERE YET</div>
            <LinkButton href="/arena" variant="primary" size="sm" className="mt-4">
              Play a match
            </LinkButton>
          </div>
        ) : (
          <div className="space-y-1.5">
            {matches.map((m) => (
              <MatchRowView key={m.id} m={m} />
            ))}
            {histLoading && matches.length === 0 && Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 ui-skeleton" />)}
          </div>
        )}
        {hasMore && <LoadMore onClick={loadMore} loading={histLoading} />}
      </Panel>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense>
      <Career />
    </Suspense>
  );
}
