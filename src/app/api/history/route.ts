import { NextRequest, NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Match history for the current player (account or this device's guest). */
export async function GET(req: NextRequest) {
  const viewer = await getViewer(req.headers.get("x-guest-token"));
  if (!viewer) return NextResponse.json({ matches: [], summary: null, nextCursor: null });

  const take = Math.min(50, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 15));
  const cursor = req.nextUrl.searchParams.get("cursor");
  const mode = req.nextUrl.searchParams.get("mode");

  const where = { userId: viewer.id, ...(mode && mode !== "all" ? { mode } : {}) };
  const rows = await prisma.matchResult.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const hasMore = rows.length > take;
  const matches = rows.slice(0, take);

  const agg = await prisma.matchResult.aggregate({
    where: { userId: viewer.id },
    _count: { _all: true },
    _sum: { kills: true, deaths: true, headshots: true, damage: true },
    _max: { bestStreak: true, kills: true },
  });
  const wins = await prisma.matchResult.count({ where: { userId: viewer.id, won: true } });

  return NextResponse.json({
    matches,
    nextCursor: hasMore ? matches[matches.length - 1].id : null,
    summary: {
      matches: agg._count._all,
      wins,
      kills: agg._sum.kills ?? 0,
      deaths: agg._sum.deaths ?? 0,
      headshots: agg._sum.headshots ?? 0,
      damage: agg._sum.damage ?? 0,
      bestStreak: agg._max.bestStreak ?? 0,
      mostKills: agg._max.kills ?? 0,
    },
  });
}
