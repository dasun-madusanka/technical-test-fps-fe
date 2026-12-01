import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import { getCurrentUserOrGuestWithTab } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const GAME_SERVER_SECRET = process.env.JWT_SECRET as string;

/**
 * Issues the short-lived token the game server checks on connect.
 * accountId = the player's account (or device guest). userId on the socket is
 * accountId:tabId so two tabs on one device are two separate seats.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const tabId = (url.searchParams.get("tabId") || req.headers.get("x-tab-id") || "").slice(0, 32);
  const clientGuestToken = req.headers.get("x-guest-token") || url.searchParams.get("guestToken");

  const { user, guestToken } = await getCurrentUserOrGuestWithTab(tabId, clientGuestToken);

  prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } }).catch(() => {});

  const userId = tabId ? `${user.id}:${tabId}` : user.id;
  const token = jwt.sign(
    { userId, username: user.username, isGuest: user.isGuest },
    GAME_SERVER_SECRET,
    { expiresIn: "60m" },
  );

  return NextResponse.json({
    token,
    userId,
    accountId: user.id,
    username: user.username,
    isGuest: user.isGuest,
    guestToken,
  });
}
