"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GAME_NAME } from "@/lib/brand";
import { useViewer, refreshViewer } from "@/app/components/ui/useViewer";
import { LockIcon, ProgressBar } from "@/app/components/ui/ui";
import { disconnectGameSocket } from "@/lib/gameSocket";

const NAV_LINKS = [
  { href: "/", label: "Play" },
  { href: "/profile", label: "Career" },
  { href: "/loadout", label: "Loadout", members: true },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/settings", label: "Settings" },
];

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`ui-display select-none text-white leading-none ${className}`}>
      <span className="text-[#ffc02e]">VOX</span>
      {GAME_NAME.replace(/^VOX/, "")}
    </span>
  );
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { viewer, loading } = useViewer();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const isGuest = !viewer || viewer.isGuest;

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    disconnectGameSocket();
    setMenuOpen(false);
    await refreshViewer();
    router.push("/");
    router.refresh();
  };

  const linkEls = NAV_LINKS.map((link) => {
    const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
    return (
      <Link
        key={link.href}
        href={link.href}
        onClick={() => setMobileOpen(false)}
        className={`ui-font relative flex items-center gap-1.5 text-sm tracking-[0.18em] uppercase py-2 transition ${
          active ? "text-white" : "text-white/55 hover:text-white"
        }`}
      >
        {link.label}
        {link.members && isGuest && <LockIcon className="w-3 h-3 text-[#ffc02e]" />}
        <span
          className={`absolute left-0 right-0 -bottom-[17px] h-[3px] bg-[#ffc02e] transition-transform origin-left ${
            active ? "scale-x-100" : "scale-x-0"
          } hidden md:block`}
        />
      </Link>
    );
  });

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#07090d]/80 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-10">
          <Link href="/" aria-label={`${GAME_NAME} home`}>
            <Logo className="text-2xl" />
          </Link>
          <nav className="hidden md:flex items-center gap-7">{linkEls}</nav>
        </div>

        <div className="flex items-center gap-3">
          {!loading && isGuest && (
            <Link href="/register" className="ui-btn ui-btn-primary ui-btn-sm hidden sm:inline-flex">
              Sign up · save progress
            </Link>
          )}

          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((o) => !o)}
              className="flex items-center gap-2.5 pl-1.5 pr-3 py-1.5 bg-white/5 hover:bg-white/10 transition"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <span
                className="ui-font w-8 h-8 flex items-center justify-center text-sm text-black"
                style={{ background: isGuest ? "#8a96a3" : "#ffc02e", clipPath: "polygon(25% 0,100% 0,100% 75%,75% 100%,0 100%,0 25%)" }}
              >
                {loading ? "…" : viewer?.level ?? 1}
              </span>
              <span className="hidden sm:flex flex-col items-start w-28">
                <span className="text-sm text-white truncate max-w-full leading-tight">
                  {loading ? "Loading…" : viewer?.username ?? "New player"}
                </span>
                <span className="w-full mt-1">
                  <ProgressBar pct={viewer?.levelPct ?? 0} height={3} color={isGuest ? "#8a96a3" : "#ffc02e"} />
                </span>
              </span>
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-2 w-60 ui-panel p-2 ui-page-in" role="menu">
                <div className="px-3 py-2">
                  <div className="text-white text-sm">{viewer?.username ?? "New player"}</div>
                  <div className="text-[11px] text-white/50 font-mono">
                    {isGuest ? "Guest on this device" : `Level ${viewer?.level} · ${viewer?.rank.name}`}
                  </div>
                </div>
                <div className="h-px bg-white/10 my-1" />
                <Link href="/profile" className="block px-3 py-2 text-sm text-white/80 hover:bg-white/5 hover:text-white" onClick={() => setMenuOpen(false)}>
                  Career & match history
                </Link>
                <Link href="/settings" className="block px-3 py-2 text-sm text-white/80 hover:bg-white/5 hover:text-white" onClick={() => setMenuOpen(false)}>
                  Settings
                </Link>
                {isGuest ? (
                  <>
                    <Link href="/register" className="block px-3 py-2 text-sm text-[#ffc02e] hover:bg-white/5" onClick={() => setMenuOpen(false)}>
                      Create account
                    </Link>
                    <Link href="/login" className="block px-3 py-2 text-sm text-white/80 hover:bg-white/5 hover:text-white" onClick={() => setMenuOpen(false)}>
                      Log in
                    </Link>
                  </>
                ) : (
                  <button onClick={logout} className="w-full text-left px-3 py-2 text-sm text-red-300 hover:bg-white/5">
                    Log out
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            className="md:hidden w-10 h-10 flex items-center justify-center bg-white/5 text-white"
            aria-label="Menu"
            onClick={() => setMobileOpen((o) => !o)}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              {mobileOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>
      {mobileOpen && <nav className="md:hidden px-4 pb-3 flex flex-col gap-1 border-t border-white/10">{linkEls}</nav>}
    </header>
  );
}
