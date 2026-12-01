"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getGameSocket } from "@/lib/gameSocket";
import { fetchGameToken } from "@/lib/tabSession";
import { useViewer } from "@/app/components/ui/useViewer";
import { Button, LockIcon } from "@/app/components/ui/ui";

/** Creates a private lobby (members only) and jumps into it. */
export default function CreateRoomButton() {
  const router = useRouter();
  const { viewer, loading: viewerLoading } = useViewer();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const isGuest = !viewer || viewer.isGuest;

  const handleCreate = async () => {
    if (isGuest) {
      router.push("/register?next=/");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [tokenRes, invRes] = await Promise.all([fetchGameToken(), fetch("/api/loadout/inventory")]);
      if (!tokenRes.ok) throw new Error("token");
      const { token } = await tokenRes.json();
      const inv = invRes.ok ? await invRes.json() : null;
      const socket = getGameSocket(token);

      const timeout = setTimeout(() => {
        socket.off("room:created", onCreated);
        setError("Game server didn't answer. Try again.");
        setLoading(false);
      }, 12000);
      const onCreated = (data: { roomCode: string }) => {
        clearTimeout(timeout);
        socket.off("room:created", onCreated);
        router.push(`/lobby/${data.roomCode}`);
      };
      socket.on("room:created", onCreated);
      const send = () =>
        socket.emit("room:create", {
          inventory: inv
            ? [inv.primary?.key, inv.secondary?.key, inv.melee?.key].map((key: string | undefined) => ({ key: key ?? "" }))
            : undefined,
        });
      if (socket.connected) send();
      else socket.once("connect", send);
    } catch {
      setError("Couldn't create a lobby. Try again.");
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-stretch gap-1">
      <Button variant="primary" onClick={handleCreate} disabled={loading || viewerLoading}>
        {isGuest && !viewerLoading && <LockIcon className="w-4 h-4" />}
        {loading ? "Creating…" : "Create lobby"}
      </Button>
      {error && <span className="text-[11px] text-red-400 font-mono">{error}</span>}
    </div>
  );
}
