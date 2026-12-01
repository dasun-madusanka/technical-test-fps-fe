"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getGameSocket } from "@/lib/gameSocket";
import { fetchGameToken } from "@/lib/tabSession";

export default function CreateRoomButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleCreate = async () => {
    setLoading(true);

    const [tokenRes, weaponRes] = await Promise.all([
      fetchGameToken(),
      fetch("/api/loadout/inventory"),
    ]);

    if (!tokenRes.ok) {
      alert("Failed to acquire session token.");
      setLoading(false);
      return;
    }
    const { token } = await tokenRes.json();
    const inv = weaponRes.ok ? await weaponRes.json() : null;

    const socket = getGameSocket(token);

    const handleRoomCreated = (data: { roomCode: string }) => {
      socket.off("room:created", handleRoomCreated);
      router.push(`/lobby/${data.roomCode}`);
    };
    socket.on("room:created", handleRoomCreated);

    const sendCreate = () => {
      socket.emit("room:create", {
        inventory: inv
          ? [inv.primary?.key, inv.secondary?.key, inv.melee?.key].map((key: string | undefined) => ({ key: key ?? "" }))
          : undefined,
      });
    };

    if (socket.connected) {
      sendCreate();
    } else {
      socket.once("connect", sendCreate);
    }
  };

  return (
    <button
      onClick={handleCreate}
      disabled={loading}
      className="xa-btn-secondary px-8 py-3 text-sm disabled:opacity-50"
    >
      {loading ? "CREATING..." : "PRIVATE LOBBY"}
    </button>
  );
}