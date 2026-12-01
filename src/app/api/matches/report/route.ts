import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserOrGuestWithTab } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const RATING_WIN = 25;
const RATING_LOSS = -18;
const XP_PER_KILL = 10;
const XP_WIN_BONUS = 50;

export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const guestTokenHeader =
    url.searchParams.get("guestToken") || req.headers.get("x-guest-token");
  const tabId =
    url.searchParams.get("tabId") || req.headers.get("x-tab-id");

  const { user } = await getCurrentUserOrGuestWithTab(tabId, guestTokenHeader);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid match report." }, { status: 400 });
  }
  const { won = false, weapons } = body;
  // Stats are only ever written to the caller's own account, and clamped to
  // sane per-match values so a tampered client cannot inflate the leaderboard.
  const clampInt = (v: unknown, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : NaN;
  const kills = clampInt(body.kills ?? 0, 60);
  const deaths = clampInt(body.deaths ?? 0, 200);
  const targetUser = user;

  if (Number.isNaN(kills) || Number.isNaN(deaths)) {
    return NextResponse.json(
      { error: "Invalid match report." },
      { status: 400 },
    );
  }

  const isWin = Boolean(won);
  const ratingDelta = isWin
    ? RATING_WIN
    : kills > deaths
    ? Math.max(5, (kills - deaths) * 2)
    : deaths > kills
    ? Math.min(-5, -(deaths - kills) * 2)
    : 0;
  const xpGained = kills * XP_PER_KILL + (isWin ? XP_WIN_BONUS : 0);

  const updated = await prisma.user.update({
    where: { id: targetUser.id },
    data: {
      wins: { increment: isWin ? 1 : 0 },
      losses: { increment: isWin ? 0 : deaths > kills ? 1 : 0 },
      kills: { increment: kills },
      deaths: { increment: deaths },
      rating: { increment: ratingDelta },
      xp: { increment: xpGained },
    },
  });

  await prisma.matchResult.create({
    data: { userId: targetUser.id, won: isWin, kills, deaths },
  });

  if (Array.isArray(weapons)) {
    for (const w of weapons) {
      if (!w || typeof w.weaponKey !== "string" || typeof w.kills !== "number" || w.kills <= 0) continue;
      const wKills = Math.min(60, Math.floor(w.kills));
      const wHeadshots = typeof w.headshots === "number" ? Math.max(0, Math.min(wKills, Math.floor(w.headshots))) : 0;
      const weapon = await prisma.weapon.findUnique({
        where: { key: w.weaponKey },
      });
      if (!weapon) continue;
      await prisma.playerWeaponStat.upsert({
        where: { userId_weaponId: { userId: user.id, weaponId: weapon.id } },
        update: {
          kills: { increment: wKills },
          headshots: { increment: wHeadshots },
        },
        create: {
          userId: user.id,
          weaponId: weapon.id,
          kills: wKills,
          headshots: wHeadshots,
        },
      });
    }
  }

  return NextResponse.json({
    rating: updated.rating,
    xp: updated.xp,
    ratingDelta,
    xpGained,
  });
}
