import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function getWindowStart(period: string): Date | null {
  const now = new Date();
  if (period === "daily") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (period === "weekly") {
    const start = new Date(now);
    start.setDate(start.getDate() - 7);
    return start;
  }
  return null; // all-time
}

export async function GET(req: NextRequest) {
  const period = req.nextUrl.searchParams.get("period") || "all-time";
  const windowStart = getWindowStart(period);
  const sort = req.nextUrl.searchParams.get("sort") === "rating" ? "rating" : "kills";

  if (!windowStart) {
    const players = await prisma.user.findMany({
      where: {
        isGuest: false,
        OR: [
          { kills: { gt: 0 } },
          { deaths: { gt: 0 } },
          { wins: { gt: 0 } },
          { losses: { gt: 0 } },
        ],
      },
      orderBy: sort === "rating" ? [{ rating: "desc" }, { kills: "desc" }] : [{ kills: "desc" }, { rating: "desc" }],
      take: 50,
      select: { username: true, rating: true, wins: true, losses: true, kills: true, deaths: true, level: true },
    });
    const finalPlayers =
      players.length > 0
        ? players
        : await prisma.user.findMany({
            where: { isGuest: false },
            orderBy: { rating: "desc" },
            take: 20,
            select: { username: true, rating: true, wins: true, losses: true, kills: true, deaths: true, level: true },
          });
    return NextResponse.json({
      players: finalPlayers.map((p) => ({
        username: p.username,
        rating: p.rating,
        level: p.level,
        wins: p.wins,
        kills: p.kills,
        deaths: p.deaths,
        kd: p.deaths > 0 ? Number((p.kills / p.deaths).toFixed(2)) : p.kills,
      })),
    });
  }

  const grouped = await prisma.matchResult.groupBy({
    by: ["userId"],
    where: { createdAt: { gte: windowStart }, user: { isGuest: false } },
    _sum: { kills: true, deaths: true },
    _count: { _all: true },
  });

  const userIds = grouped.map((g) => g.userId);
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, username: true, rating: true, level: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));

  const players = grouped
    .map((g) => {
      const user = userMap.get(g.userId);
      const kills = g._sum.kills ?? 0;
      const deaths = g._sum.deaths ?? 0;
      return {
        username: user?.username ?? "Unknown",
        rating: user?.rating ?? 0,
        level: user?.level ?? 1,
        wins: 0,
        matches: g._count._all,
        kills,
        deaths,
        kd: deaths > 0 ? kills / deaths : kills,
      };
    })
    .sort((a, b) => (sort === "rating" ? b.rating - a.rating : b.kills - a.kills))
    .slice(0, 50);

  return NextResponse.json({ players });
}