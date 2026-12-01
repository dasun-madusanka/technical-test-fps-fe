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

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { viewer } = useViewer();
  const [form, setForm] = useState({ username: "", email: "", password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const usernameOk = /^[A-Za-z0-9_]{3,16}$/.test(form.username);
  const pwOk = form.password.length >= 8;
  const matchOk = form.password === form.confirmPassword && form.confirmPassword.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...guestHeaders() },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      clearClientGuestToken();
      disconnectGameSocket();
      await refreshViewer();
      router.push(next === "/" ? "/profile?welcome=1" : next);
      router.refresh();
    } catch {
      setError("Network error — try again.");
    } finally {
      setLoading(false);
    }
  };

  const hint = (ok: boolean, text: string, show: boolean) =>
    show ? <span className={`text-[11px] font-mono ${ok ? "text-emerald-300" : "text-white/40"}`}>{ok ? "✓ " : ""}{text}</span> : null;

  return (
    <AuthShell title="Create your account" subtitle="Free · takes 20 seconds">
      {viewer?.isGuest && (viewer.xp > 0 || viewer.kills > 0) && (
        <div className="bg-[#ffc02e]/10 border-l-2 border-[#ffc02e] text-sm text-white/80 px-3 py-2 mb-4">
          Your guest progress — <b>{viewer.kills} kills</b>, <b>{viewer.xp} XP</b> and all match history — moves into this account.
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="bg-red-500/15 text-red-300 text-sm px-3 py-2 border-l-2 border-red-400">{error}</div>}
        <label className="block">
          <span className="hud-label">USERNAME</span>
          <input
            type="text"
            autoComplete="username"
            required
            maxLength={16}
            className="ui-input mt-1"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
          {hint(usernameOk, "3–16 letters, numbers or _", form.username.length > 0)}
        </label>
        <label className="block">
          <span className="hud-label">EMAIL</span>
          <input
            type="email"
            autoComplete="email"
            required
            className="ui-input mt-1"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="hud-label">PASSWORD</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              className="ui-input mt-1"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
            {hint(pwOk, "8+ characters", form.password.length > 0)}
          </label>
          <label className="block">
            <span className="hud-label">CONFIRM</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              className="ui-input mt-1"
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
            />
            {hint(matchOk, "matches", form.confirmPassword.length > 0)}
          </label>
        </div>
        <Button type="submit" variant="primary" disabled={loading || !usernameOk || !pwOk || !matchOk} className="w-full">
          {loading ? "Creating…" : "Create account"}
        </Button>
      </form>
      <p className="text-white/50 text-sm text-center mt-5">
        Already have one?{" "}
        <Link href={`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-[#ffc02e] hover:underline">
          Log in
        </Link>
      </p>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
