"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GAME_TAGLINE } from "@/lib/brand";
import { Logo } from "@/app/components/Navbar";
import { useViewer } from "@/app/components/ui/useViewer";
import { Badge, Button, LinkButton, LockIcon, Panel, ProgressBar } from "@/app/components/ui/ui";
import OnlinePlayerCount from "@/app/components/OnlinePlayerCount";
import CreateRoomButton from "@/app/components/CreateRoomButton";
import RecentMatches from "@/app/components/RecentMatches";

const MODES = [
  {
    key: "arena",
    href: "/arena",
    title: "Public Arena",
    tag: "8-PLAYER FFA",
    desc: "Drop straight into a free-for-all. First to 30 kills or top of the board after 5 minutes.",
    color: "#ffc02e",
    icon: "M12 2 3 7v6c0 5 4 8 9 9 5-1 9-4 9-9V7z",
  },
  {
    key: "duel",
    href: "/queue",
    title: "Ranked 1v1",
    tag: "RATED",
    desc: "Matchmade duels. First to 10 kills. Win to climb from Bronze to Legend.",
    color: "#ff4d4d",
    icon: "M4 20 20 4M14 4h6v6M10 20H4v-6",
    members: true,
  },
  {
    key: "practice",
    href: "/practice",
    title: "Bot Training",
    tag: "OFFLINE",
    desc: "Warm up against AI bots on the same map. Pick the difficulty and squad size.",
    color: "#5fd4ff",
    icon: "M9 3h6v4H9zM5 9h14v12H5zM9 13h.01M15 13h.01M9 17h6",
  },
] as const;

export default function Home() {
  const router = useRouter();
  const { viewer, loading } = useViewer();
  const isGuest = !viewer || viewer.isGuest;
  const [code, setCode] = useState("");

  // warm the arena route so PLAY feels instant
  useEffect(() => {
    router.prefetch("/arena");
  }, [router]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8 ui-stagger">
      {/* ------------------------------------------------ hero + modes */}
      <section className="flex flex-col gap-8">
        <div className="pt-2 md:pt-8">
          <div className="flex items-center gap-3 mb-4">
            <Badge>SEASON 1 · LIVE</Badge>
            <span className="flex items-center gap-2 text-xs text-white/60 font-mono">
              <OnlinePlayerCount compact /> players online
            </span>
          </div>
          <Logo className="block text-[clamp(56px,10vw,120px)]" />
          <p className="text-white/70 text-lg mt-3 max-w-xl">{GAME_TAGLINE}</p>
          <div className="flex flex-wrap gap-3 mt-7">
            <LinkButton href="/arena" variant="primary" size="lg" className="min-w-[240px]">
              ▶ Play now
            </LinkButton>
            <LinkButton href="/practice" variant="secondary" size="lg">
              Bot training
            </LinkButton>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {MODES.map((m) => {
            const locked = "members" in m && m.members && isGuest && !loading;
            return (
              <Link
                key={m.key}
                href={locked ? `/register?next=${encodeURIComponent(m.href)}` : m.href}
                className="group ui-panel ui-card-hover p-5 flex flex-col min-h-[190px]"
              >
                <div className="flex items-start justify-between">
                  <span
                    className="w-11 h-11 flex items-center justify-center"
                    style={{ background: `${m.color}22`, color: m.color }}
                  >
                    <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d={m.icon} />
                    </svg>
                  </span>
                  {locked ? (
                    <Badge color="#ffc02e">
                      <LockIcon className="w-3 h-3" /> MEMBERS
                    </Badge>
                  ) : (
                    <Badge color={m.color}>{m.tag}</Badge>
                  )}
                </div>
                <div className="ui-display text-xl text-white mt-4">{m.title}</div>
                <p className="text-white/55 text-sm mt-1.5 leading-relaxed flex-1">{m.desc}</p>
                <div className="ui-font text-xs tracking-[0.2em] mt-3 transition-colors" style={{ color: m.color }}>
                  {locked ? "SIGN UP TO UNLOCK →" : "PLAY →"}
                </div>
              </Link>
            );
          })}
        </div>

        {/* private lobby strip */}
        <Panel className="p-5 flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex-1">
            <div className="ui-eyebrow">Play with a friend</div>
            <div className="ui-display text-white text-xl mt-1">Private lobby</div>
            <p className="text-white/55 text-sm mt-1">
              Create a room and share the 5-letter code, or join one you were sent.
            </p>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const c = code.trim().toUpperCase();
              if (c.length === 5) router.push(`/lobby/${c}`);
            }}
          >
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase())}
              placeholder="CODE"
              maxLength={5}
              aria-label="Room code"
              className="ui-input ui-font tracking-[0.4em] text-center w-32 uppercase"
            />
            <Button type="submit" disabled={code.trim().length !== 5}>
              Join
            </Button>
          </form>
          <div className="hidden md:block w-px self-stretch bg-white/10" />
          <CreateRoomButton />
        </Panel>
      </section>

      {/* ------------------------------------------------ player column */}
      <aside className="flex flex-col gap-4">
        <Panel accent className="p-5">
          {loading ? (
            <div className="h-28 ui-skeleton" />
          ) : (
            <>
              <div className="flex items-center gap-3">
                <span
                  className="ui-display w-14 h-14 flex items-center justify-center text-2xl text-black shrink-0"
                  style={{
                    background: isGuest ? "#8a96a3" : "#ffc02e",
                    clipPath: "polygon(25% 0,100% 0,100% 75%,75% 100%,0 100%,0 25%)",
                  }}
                >
                  {viewer?.level ?? 1}
                </span>
                <div className="min-w-0">
                  <div className="text-white text-lg truncate">{viewer?.username ?? "New player"}</div>
                  {isGuest ? (
                    <Badge color="#8a96a3">GUEST · THIS DEVICE</Badge>
                  ) : (
                    <Badge color={viewer!.rank.color}>
                      {viewer!.rank.name} · {viewer!.rating}
                    </Badge>
                  )}
                </div>
              </div>
              <div className="mt-4">
                <div className="flex justify-between text-[11px] font-mono text-white/50 mb-1">
                  <span>LEVEL {viewer?.level ?? 1}</span>
                  <span>
                    {viewer?.xpIntoLevel ?? 0} / {viewer?.xpForNext ?? 120} XP
                  </span>
                </div>
                <ProgressBar pct={viewer?.levelPct ?? 0} color={isGuest ? "#8a96a3" : "#ffc02e"} />
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                {[
                  ["KILLS", viewer?.kills ?? 0],
                  ["WINS", viewer?.wins ?? 0],
                  ["K/D", viewer ? (viewer.deaths ? viewer.kills / viewer.deaths : viewer.kills).toFixed(2) : "0.00"],
                ].map(([l, v]) => (
                  <div key={l as string} className="bg-white/5 py-2">
                    <div className="hud-label">{l}</div>
                    <div className="ui-font text-xl text-white">{v}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Panel>

        {isGuest && !loading && (
          <Panel className="p-5">
            <div className="ui-eyebrow mb-2">Unlock with a free account</div>
            <ul className="space-y-1.5 text-sm text-white/75">
              {[
                "Ranked 1v1 with rating & rank tiers",
                "Create private lobbies for friends",
                "Weapon loadouts & unlockable skins",
                "Global leaderboard placement",
                "Progress & settings on every device",
              ].map((t) => (
                <li key={t} className="flex gap-2">
                  <span className="text-[#ffc02e]">✦</span>
                  {t}
                </li>
              ))}
            </ul>
            <div className="flex gap-2 mt-4">
              <LinkButton href="/register" variant="primary" size="sm" className="flex-1">
                Sign up
              </LinkButton>
              <LinkButton href="/login" variant="secondary" size="sm" className="flex-1">
                Log in
              </LinkButton>
            </div>
            <p className="text-[11px] text-white/40 mt-3">Your guest XP and match history carry over.</p>
          </Panel>
        )}

        <Panel className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="ui-eyebrow">Recent matches</div>
            <Link href="/profile" className="text-xs text-white/50 hover:text-white font-mono">
              ALL →
            </Link>
          </div>
          <RecentMatches limit={4} compact />
        </Panel>
      </aside>
    </div>
  );
}
