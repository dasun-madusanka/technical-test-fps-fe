import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import { getCurrentUserOrGuestWithTab } from "@/lib/auth";

const GAME_SERVER_SECRET = process.env.JWT_SECRET as string;

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const tabId = url.searchParams.get("tabId") || req.headers.get("x-tab-id");
  const clientGuestToken =
    url.searchParams.get("guestToken") || req.headers.get("x-guest-token");

  const { user, guestToken } = await getCurrentUserOrGuestWithTab(
    tabId,
    clientGuestToken,
  );

  // For logged-in users running multiple tabs on same browser, append tabId to prevent socket clash
  const userId =
    tabId && !user.isGuest ? `${user.id}:${tabId}` : user.id;
  const username = user.username;

  const token = jwt.sign(
    { userId, username },
    GAME_SERVER_SECRET,
    { expiresIn: "60m" }
  );

  return NextResponse.json({
    token,
    userId,
    username,
    isGuest: user.isGuest,
    guestToken,
  });
}