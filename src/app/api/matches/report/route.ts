import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserOrGuestWithTab } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { levelForXp } from "@/lib/progression";

const RATING_WIN = 25;
const RATING_LOSS = -18;
const MODES = new Set(["arena", "duel", "private"]);

const clampInt = (v: unknown, max: number, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : fallback;

/**
 * Records one finished match (or a partial arena session) for the caller.
 * Stats only ever go to the caller's own account / device guest and are
 * clamped so a tampered client can't inflate the leaderboard.
 */
export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const guestToken = req.headers.get("x-guest-token") || url.searchParams.get("guestToken");
  const { user } = await getCurrentUserOrGuestWithTab(null, guestToken);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid match report." }, { status: 400 });
  }

  const mode = MODES.has(body.mode) ? (body.mode as string) : "arena";
  const won = Boolean(body.won);
  const kills = clampInt(body.kills, 60);
  const deaths = clampInt(body.deaths, 200);
  const headshots = Math.min(kills, clampInt(body.headshots, 60));
  const bestStreak = Math.min(kills, clampInt(body.bestStreak, 60));
  const damage = clampInt(body.damage, 20000);
  const placement = body.placement === undefined ? null : clampInt(body.placement, 16, 0) || null;
  const partial = Boolean(body.partial);

  // XP: everyone earns it (guests keep it when they sign up)
  let xpGained = kills * 10 + headshots * 5 + (partial ? 0 : 15);
  if (won) xpGained += 60;
  else if (mode === "arena" && placement && placement <= 3) xpGained += 30 - (placement - 1) * 10;

  // Rating: ranked 1v1 only, members only
  let ratingDelta = 0;
  if (mode === "duel" && !user.isGuest && !partial) ratingDelta = won ? RATING_WIN : RATING_LOSS;

  const newXp = user.xp + xpGained;
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      wins: { increment: won ? 1 : 0 },
      losses: { increment: !won && !partial && mode !== "arena" ? 1 : 0 },
      kills: { increment: kills },
      deaths: { increment: deaths },
      rating: { increment: ratingDelta },
      xp: newXp,
      level: levelForXp(newXp),
    },
  });

  await prisma.matchResult.create({
    data: {
      userId: user.id,
      won,
      kills,
      deaths,
      mode,
      headshots,
      bestStreak,
      damage,
      placement,
      xpGained,
      ratingDelta,
    },
  });

  if (Array.isArray(body.weapons)) {
    for (const w of body.weapons.slice(0, 3)) {
      if (!w || typeof w.weaponKey !== "string" || typeof w.kills !== "number" || w.kills <= 0) continue;
      const wKills = Math.min(60, Math.floor(w.kills));
      const wHeadshots = typeof w.headshots === "number" ? Math.max(0, Math.min(wKills, Math.floor(w.headshots))) : 0;
      const weapon = await prisma.weapon.findUnique({ where: { key: w.weaponKey } });
      if (!weapon) continue;
      await prisma.playerWeaponStat.upsert({
        where: { userId_weaponId: { userId: user.id, weaponId: weapon.id } },
        update: { kills: { increment: wKills }, headshots: { increment: wHeadshots } },
        create: { userId: user.id, weaponId: weapon.id, kills: wKills, headshots: wHeadshots },
      });
    }
  }

  return NextResponse.json({
    rating: updated.rating,
    xp: updated.xp,
    level: updated.level,
    leveledUp: updated.level > user.level,
    ratingDelta,
    xpGained,
    isGuest: user.isGuest,
  });
}
