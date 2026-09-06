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

  const body = await req.json();
  const { won = false, kills = 0, deaths = 0, weapons, userId: reportUserId } = body;

  const targetUserId =
    typeof reportUserId === "string" && reportUserId.includes(":")
      ? reportUserId.split(":")[0]
      : user.id;

  const targetUser =
    (await prisma.user.findUnique({
      where: { id: targetUserId },
    })) ?? user;

  if (typeof kills !== "number" || typeof deaths !== "number") {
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
      if (!w.weaponKey || !w.kills) continue;
      const weapon = await prisma.weapon.findUnique({
        where: { key: w.weaponKey },
      });
      if (!weapon) continue;
      await prisma.playerWeaponStat.upsert({
        where: { userId_weaponId: { userId: user.id, weaponId: weapon.id } },
        update: {
          kills: { increment: w.kills },
          headshots: { increment: w.headshots ?? 0 },
        },
        create: {
          userId: user.id,
          weaponId: weapon.id,
          kills: w.kills,
          headshots: w.headshots ?? 0,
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
