import { NextRequest, NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { levelProgress, rankTitle } from "@/lib/progression";

/** Lightweight "who am I" for menus: account, device guest, or nobody yet. */
export async function GET(req: NextRequest) {
  const viewer = await getViewer(req.headers.get("x-guest-token"));
  if (!viewer) return NextResponse.json({ viewer: null });
  const lp = levelProgress(viewer.xp);
  return NextResponse.json({
    viewer: {
      id: viewer.id,
      username: viewer.username,
      isGuest: viewer.isGuest,
      level: lp.level,
      xp: viewer.xp,
      levelPct: lp.pct,
      xpIntoLevel: lp.current,
      xpForNext: lp.needed,
      rating: viewer.rating,
      rank: rankTitle(viewer.rating),
      kills: viewer.kills,
      deaths: viewer.deaths,
      wins: viewer.wins,
      losses: viewer.losses,
      createdAt: viewer.createdAt,
    },
  });
}
