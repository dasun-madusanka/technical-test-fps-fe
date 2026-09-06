import { NextResponse } from "next/server";

const GAME_SERVER_URL =
  process.env.NEXT_PUBLIC_GAME_SERVER_URL ||
  "http://localhost:4000";

export async function GET() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const res = await fetch(`${GAME_SERVER_URL}/stats`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      return NextResponse.json({
        onlinePlayers: typeof data.onlinePlayers === "number" ? data.onlinePlayers : 0,
        activeRooms: typeof data.activeRooms === "number" ? data.activeRooms : 0,
      });
    }
  } catch {
    // If server is warming up or unreachable, fallback gracefully
  }

  return NextResponse.json({
    onlinePlayers: 0,
    activeRooms: 0,
  });
}
