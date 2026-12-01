"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import AuthShell from "@/app/components/ui/AuthShell";
import { Button } from "@/app/components/ui/ui";
import { useViewer, refreshViewer } from "@/app/components/ui/useViewer";
import { clearClientGuestToken, guestHeaders } from "@/lib/tabSession";
import { disconnectGameSocket } from "@/lib/gameSocket";

function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { viewer } = useViewer();
  const guestHasProgress = !!viewer?.isGuest && (viewer.xp > 0 || viewer.kills > 0);
  const [form, setForm] = useState({ identifier: "", password: "" });
  const [merge, setMerge] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...guestHeaders() },
        body: JSON.stringify({ ...form, mergeGuest: merge }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      if (merge) clearClientGuestToken();
      disconnectGameSocket(); // reconnect with the account identity
      await refreshViewer();
      router.push(next);
      router.refresh();
    } catch {
      setError("Network error — try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Log in">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="bg-red-500/15 text-red-300 text-sm px-3 py-2 border-l-2 border-red-400">{error}</div>}
        <label className="block">
          <span className="hud-label">EMAIL OR USERNAME</span>
          <input
            type="text"
            autoComplete="username"
            required
            className="ui-input mt-1"
            value={form.identifier}
            onChange={(e) => setForm({ ...form, identifier: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="hud-label">PASSWORD</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            className="ui-input mt-1"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>
        {guestHasProgress && (
          <label className="flex items-start gap-2 text-sm text-white/75 cursor-pointer select-none">
            <input type="checkbox" className="mt-1 accent-[#ffc02e]" checked={merge} onChange={(e) => setMerge(e.target.checked)} />
            <span>
              Add this device&apos;s guest progress ({viewer?.kills} kills, {viewer?.xp} XP) to my account
            </span>
          </label>
        )}
        <Button type="submit" variant="primary" disabled={loading} className="w-full">
          {loading ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <p className="text-white/50 text-sm text-center mt-5">
        New here?{" "}
        <Link href={`/register${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-[#ffc02e] hover:underline">
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
