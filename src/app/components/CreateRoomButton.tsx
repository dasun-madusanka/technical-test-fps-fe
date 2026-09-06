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
      fetch("/api/loadout/equipped"),
    ]);

    if (!tokenRes.ok) {
      alert("Failed to acquire session token.");
      setLoading(false);
      return;
    }
    const { token } = await tokenRes.json();
    const weapon = weaponRes.ok ? await weaponRes.json() : null;

    const socket = getGameSocket(token);

    const handleRoomCreated = (data: { roomCode: string }) => {
      socket.off("room:created", handleRoomCreated);
      router.push(`/lobby/${data.roomCode}`);
    };
    socket.on("room:created", handleRoomCreated);

    const sendCreate = () => {
      socket.emit("room:create", {
        weapon: weapon
          ? {
              damage: weapon.damage,
              fireRate: weapon.fireRate,
              magazineSize: weapon.magazineSize,
            }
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