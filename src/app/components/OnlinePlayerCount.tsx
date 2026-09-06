"use client";

import { useEffect, useState } from "react";

export default function OnlinePlayerCount() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchCount() {
      try {
        const res = await fetch("/api/online-players", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && typeof data.onlinePlayers === "number") {
            setCount(data.onlinePlayers);
          }
        }
      } catch {
        // keep previous or 0
      }
    }

    fetchCount();
    const interval = setInterval(fetchCount, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="flex items-center justify-center gap-2">
      <span className="relative flex h-2.5 w-2.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
      </span>
      <span className="text-white text-xl font-bold">
        {count !== null ? count : "--"}
      </span>
    </div>
  );
}
