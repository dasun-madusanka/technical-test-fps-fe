"use client";

import { useParams } from "next/navigation";
import GameScreen from "@/app/components/game/GameScreen";

/** Private lobby match (started by the host from /lobby/[code]). */
export default function MatchPage() {
  const params = useParams<{ code: string }>();
  return <GameScreen mode="private" roomCode={params.code} />;
}
