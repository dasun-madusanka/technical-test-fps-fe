import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { cookies } from "next/headers";
import { prisma } from "./prisma";

const JWT_SECRET = process.env.JWT_SECRET as string;
const COOKIE_NAME = "session";

export interface TokenPayload {
  userId: string;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
}

export async function getCurrentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = verifyToken(token);
  if (!payload) return null;

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
  });
  if (!user) return null;

  return stripHash(user);
}

export const GUEST_COOKIE_NAME = "guest_session";

export async function setGuestSessionCookie(token: string) {
  try {
    const cookieStore = await cookies();
    cookieStore.set(GUEST_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365, // device identity lasts a year
    });
  } catch {
    // In read-only Server Components, setting cookies is ignored gracefully
  }
}

type SafeUser = Omit<NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>, "passwordHash">;

function stripHash<T extends { passwordHash: string }>(u: T): Omit<T, "passwordHash"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordHash, ...safe } = u;
  return safe;
}

/** Resolve a device-guest token (header or cookie) to a guest row. Never creates one. */
export async function getGuestFromToken(token?: string | null): Promise<SafeUser | null> {
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload?.userId) return null;
  const guest = await prisma.user.findUnique({ where: { id: payload.userId } });
  // A converted guest (now a real account) must not be reachable via the old guest token.
  if (!guest || !guest.isGuest) return null;
  return stripHash(guest);
}

async function getGuestFromCookie(): Promise<SafeUser | null> {
  try {
    const cookieStore = await cookies();
    return getGuestFromToken(cookieStore.get(GUEST_COOKIE_NAME)?.value);
  } catch {
    return null;
  }
}

export async function clearGuestSessionCookie() {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(GUEST_COOKIE_NAME);
  } catch {
    /* read-only context */
  }
}

/**
 * Who is looking at this page: the logged-in player, else this device's guest,
 * else null. Read-only — never creates a guest.
 */
export async function getViewer(clientGuestToken?: string | null) {
  const user = await getCurrentUser();
  if (user) return { ...user, isGuest: false as const };
  const guest = (await getGuestFromToken(clientGuestToken)) ?? (await getGuestFromCookie());
  return guest ? { ...guest, isGuest: true as const } : null;
}

async function createGuest() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
    try {
      return await prisma.user.create({
        data: {
          username: `Guest_${suffix}`,
          email: `guest_${Date.now()}_${suffix.toLowerCase()}@xarena.guest`,
          passwordHash: "",
          isGuest: true,
          rating: 1000,
        },
      });
    } catch (err) {
      // unique username collision — try another suffix
      if (attempt === 4) throw err;
    }
  }
  throw new Error("could not create guest");
}

/**
 * The player for gameplay purposes. Logged-in user first, then the device
 * guest (localStorage token or cookie). A new device guest is created only
 * when neither exists, so the same device keeps one identity and history.
 * (tabId is accepted for backwards compatibility; tabs are now separated at
 * the game-socket level instead of by creating extra guest accounts.)
 */
export async function getCurrentUserOrGuestWithTab(
  _tabId?: string | null,
  clientGuestToken?: string | null,
) {
  const user = await getCurrentUser();
  if (user) return { user: { ...user, isGuest: false }, guestToken: null };

  const fromHeader = await getGuestFromToken(clientGuestToken);
  if (fromHeader) return { user: { ...fromHeader, isGuest: true }, guestToken: clientGuestToken! };

  const cookieStore = await cookies().catch(() => null);
  const cookieToken = cookieStore?.get(GUEST_COOKIE_NAME)?.value;
  const fromCookie = await getGuestFromToken(cookieToken);
  if (fromCookie && cookieToken) return { user: { ...fromCookie, isGuest: true }, guestToken: cookieToken };

  const newGuest = await createGuest();
  const token = jwt.sign({ userId: newGuest.id }, JWT_SECRET, { expiresIn: "365d" });
  await setGuestSessionCookie(token);
  return { user: { ...stripHash(newGuest), isGuest: true }, guestToken: token };
}

export async function getCurrentUserOrGuest() {
  const result = await getCurrentUserOrGuestWithTab();
  return result.user;
}
