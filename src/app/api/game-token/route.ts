import { NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import { getCurrentUser } from "@/lib/auth";

const GAME_SERVER_SECRET = process.env.JWT_SECRET as string;

export async function GET() {
  const user = await getCurrentUser();
  const userId = user ? user.id : `guest_${Math.random().toString(36).substring(2, 9)}`;
  const username = user ? user.username : `Guest_${Math.floor(1000 + Math.random() * 9000)}`;

  const token = jwt.sign(
    { userId, username },
    GAME_SERVER_SECRET,
    { expiresIn: "60m" }
  );

  return NextResponse.json({
    token,
    userId,
    username,
    isGuest: !user,
  });
}