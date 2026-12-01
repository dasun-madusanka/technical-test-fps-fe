import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  hashPassword,
  signToken,
  setSessionCookie,
  getGuestFromToken,
  clearGuestSessionCookie,
  GUEST_COOKIE_NAME,
} from "@/lib/auth";

const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const username = String(body.username ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const confirmPassword = String(body.confirmPassword ?? "");

  if (!username || !email || !password || !confirmPassword) {
    return NextResponse.json({ error: "All fields are required." }, { status: 400 });
  }
  if (!USERNAME_RE.test(username)) {
    return NextResponse.json({ error: "Username: 3–16 letters, numbers or _." }, { status: 400 });
  }
  if (/^guest_/i.test(username)) {
    return NextResponse.json({ error: "Usernames can't start with Guest_." }, { status: 400 });
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (password !== confirmPassword) {
    return NextResponse.json({ error: "Passwords do not match." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username: { equals: username, mode: "insensitive" } }] },
  });
  if (existing) {
    return NextResponse.json({ error: "Username or email already in use." }, { status: 409 });
  }

  const passwordHash = await hashPassword(password);

  // Upgrade this device's guest in place so its matches, XP and stats carry over.
  const guestToken = req.headers.get("x-guest-token") || req.cookies.get(GUEST_COOKIE_NAME)?.value;
  const guest = await getGuestFromToken(guestToken);

  const user = guest
    ? await prisma.user.update({
        where: { id: guest.id },
        data: { username, email, passwordHash, isGuest: false },
      })
    : await prisma.user.create({ data: { username, email, passwordHash } });

  await setSessionCookie(signToken({ userId: user.id }));
  await clearGuestSessionCookie();

  return NextResponse.json({ id: user.id, username: user.username, carriedOver: !!guest });
}
