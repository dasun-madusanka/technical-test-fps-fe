import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  verifyPassword,
  signToken,
  setSessionCookie,
  getGuestFromToken,
  clearGuestSessionCookie,
  GUEST_COOKIE_NAME,
} from "@/lib/auth";
import { levelForXp } from "@/lib/progression";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const identifier = String(body.identifier ?? "").trim();
  const password = String(body.password ?? "");
  const mergeGuest = body.mergeGuest !== false;

  if (!identifier || !password) {
    return NextResponse.json({ error: "Email/username and password are required." }, { status: 400 });
  }

  const user = await prisma.user.findFirst({
    where: {
      isGuest: false,
      OR: [{ email: identifier.toLowerCase() }, { username: { equals: identifier, mode: "insensitive" } }],
    },
  });

  if (!user || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  let merged = 0;
  if (mergeGuest) {
    const guestToken = req.headers.get("x-guest-token") || req.cookies.get(GUEST_COOKIE_NAME)?.value;
    const guest = await getGuestFromToken(guestToken);
    if (guest && guest.id !== user.id) merged = await mergeGuestInto(guest.id, user.id);
  }

  await setSessionCookie(signToken({ userId: user.id }));
  await clearGuestSessionCookie();

  return NextResponse.json({ id: user.id, username: user.username, mergedMatches: merged });
}

/** Move a device guest's history + totals into a real account, then remove the guest. */
async function mergeGuestInto(guestId: string, userId: string): Promise<number> {
  const guest = await prisma.user.findUnique({ where: { id: guestId } });
  if (!guest || !guest.isGuest) return 0;
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return 0;
  const guestStats = await prisma.playerWeaponStat.findMany({ where: { userId: guestId } });
  const xp = target.xp + guest.xp;

  return prisma.$transaction(async (tx) => {
    const moved = await tx.matchResult.updateMany({ where: { userId: guestId }, data: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: {
        kills: { increment: guest.kills },
        deaths: { increment: guest.deaths },
        wins: { increment: guest.wins },
        losses: { increment: guest.losses },
        xp,
        level: levelForXp(xp),
      },
    });
    for (const s of guestStats) {
      await tx.playerWeaponStat.upsert({
        where: { userId_weaponId: { userId, weaponId: s.weaponId } },
        update: { kills: { increment: s.kills }, headshots: { increment: s.headshots } },
        create: { userId, weaponId: s.weaponId, kills: s.kills, headshots: s.headshots },
      });
    }
    await tx.playerWeaponStat.deleteMany({ where: { userId: guestId } });
    await tx.userSettings.deleteMany({ where: { userId: guestId } });
    await tx.user.delete({ where: { id: guestId } });
    return moved.count;
  });
}
