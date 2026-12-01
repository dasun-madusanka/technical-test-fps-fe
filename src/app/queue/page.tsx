"use client";

import GameScreen from "@/app/components/game/GameScreen";
import MenuChrome from "@/app/components/ui/MenuChrome";
import { MembersOnly } from "@/app/components/ui/ui";
import { useViewer } from "@/app/components/ui/useViewer";

/** Ranked 1v1 matchmaking (members only — rating needs a real account). */
export default function QueuePage() {
  const { viewer, loading } = useViewer();
  if (loading) return <div className="fixed inset-0 bg-[#07090d]" />;
  if (!viewer || viewer.isGuest) {
    return (
      <MenuChrome>
        <MembersOnly
          title="Ranked 1v1"
          description="Ranked duels change your Skill Rating and climb you from Bronze to Legend, so they need an account. It's free, and your guest progress comes with you."
          next="/queue"
        />
      </MenuChrome>
    );
  }
  return <GameScreen mode="duel" />;
}
