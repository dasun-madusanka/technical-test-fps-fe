"use client";

import { useEffect, useState } from "react";

/** Live player count from the game server (polled every 10 s, paused in background tabs). */
export default function OnlinePlayerCount({ compact = false }: { compact?: boolean }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchCount = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/online-players", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && typeof data.onlinePlayers === "number") setCount(data.onlinePlayers);
        }
      } catch {
        /* keep previous value */
      }
    };
    fetchCount();
    const interval = setInterval(fetchCount, 10000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return (
    <span className="inline-flex items-center gap-2">
      <span className="relative flex h-2 w-2">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
      </span>
      <span className={compact ? "text-white" : "ui-font text-white text-xl"}>{count ?? "--"}</span>
    </span>
  );
}
