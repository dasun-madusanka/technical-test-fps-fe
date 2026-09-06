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

  const { passwordHash, ...safeUser } = user;
  return safeUser;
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
      maxAge: 60 * 60 * 24 * 30, // 30 days
    });
  } catch {
    // In read-only Server Components, setting cookies is ignored gracefully
  }
}

export async function getCurrentUserOrGuestWithTab(
  tabId?: string | null,
  clientGuestToken?: string | null,
) {
  const user = await getCurrentUser();
  if (user) return { user: { ...user, isGuest: false }, guestToken: null };

  // Check client guest token first (for per-tab isolation)
  if (clientGuestToken) {
    const payload = verifyToken(clientGuestToken);
    if (payload?.userId) {
      const guestUser = await prisma.user.findUnique({
        where: { id: payload.userId },
      });
      if (guestUser) {
        const { passwordHash, ...safeGuest } = guestUser;
        return {
          user: { ...safeGuest, isGuest: true },
          guestToken: clientGuestToken,
        };
      }
    }
  }

  // Next check cookie if no tabId specified (fallback for single tab)
  if (!tabId) {
    const cookieStore = await cookies();
    const guestToken = cookieStore.get(GUEST_COOKIE_NAME)?.value;
    if (guestToken) {
      const payload = verifyToken(guestToken);
      if (payload?.userId) {
        const guestUser = await prisma.user.findUnique({
          where: { id: payload.userId },
        });
        if (guestUser) {
          const { passwordHash, ...safeGuest } = guestUser;
          return {
            user: { ...safeGuest, isGuest: true },
            guestToken,
          };
        }
      }
    }
  }

  // Generate a distinct guest User in the database
  const randNum = Math.floor(1000 + Math.random() * 9000);
  const randSuffix = Math.random().toString(36).substring(2, 6);
  const username = `Guest_${randNum}`;
  const email = `guest_${Date.now()}_${randSuffix}@xarena.guest`;

  const newGuest = await prisma.user.create({
    data: {
      username,
      email,
      passwordHash: "",
      rating: 1000,
    },
  });

  const token = signToken({ userId: newGuest.id });
  await setGuestSessionCookie(token);

  const { passwordHash, ...safeGuest } = newGuest;
  return {
    user: { ...safeGuest, isGuest: true },
    guestToken: token,
  };
}

export async function getCurrentUserOrGuest() {
  const result = await getCurrentUserOrGuestWithTab();
  return result.user;
}