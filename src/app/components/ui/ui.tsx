"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

function btnClass(variant: Variant = "secondary", size: Size = "md", extra = "") {
  return `ui-btn ui-btn-${variant} ${size === "lg" ? "ui-btn-lg" : size === "sm" ? "ui-btn-sm" : ""} ${extra}`;
}

export function Button({
  variant,
  size,
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type="button" className={btnClass(variant, size, className)} {...props} />;
}

export function LinkButton({
  variant,
  size,
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={btnClass(variant, size, className)} {...props} />;
}

export function Panel({
  children,
  className = "",
  accent = false,
  ...rest
}: { children: ReactNode; className?: string; accent?: boolean } & ComponentProps<"div">) {
  return (
    <div className={`ui-panel ${accent ? "ui-panel-accent" : ""} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function SectionTitle({ eyebrow, title, right }: { eyebrow?: string; title: string; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-4">
      <div>
        {eyebrow && <div className="ui-eyebrow mb-1">{eyebrow}</div>}
        <h2 className="ui-display text-white text-2xl md:text-3xl leading-none">{title}</h2>
      </div>
      {right}
    </div>
  );
}

export function StatTile({ label, value, tone = "white", sub }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode }) {
  return (
    <div className="ui-panel px-4 py-3">
      <div className="hud-label">{label}</div>
      <div className="ui-font text-3xl leading-tight tabular-nums" style={{ color: tone === "white" ? "#fff" : tone }}>
        {value}
      </div>
      {sub && <div className="text-[11px] text-white/45 font-mono">{sub}</div>}
    </div>
  );
}

export function Badge({ children, color = "#ffc02e" }: { children: ReactNode; color?: string }) {
  return (
    <span
      className="ui-font inline-flex items-center gap-1 text-[10px] tracking-[0.2em] px-2 py-0.5"
      style={{ color, background: `${color}1f`, boxShadow: `inset 0 0 0 1px ${color}55` }}
    >
      {children}
    </span>
  );
}

export function Spinner({ size = 40 }: { size?: number }) {
  return (
    <div
      className="border-4 border-white/15 border-t-[#ffc02e] rounded-full animate-spin"
      style={{ width: size, height: size }}
      aria-label="Loading"
    />
  );
}

export function ProgressBar({ pct, color = "#ffc02e", height = 6 }: { pct: number; color?: string; height?: number }) {
  return (
    <div className="w-full bg-white/10 overflow-hidden skew-x-[-18deg]" style={{ height }}>
      <div className="h-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%`, background: color }} />
    </div>
  );
}

export function LockIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.2">
      <rect x="5" y="11" width="14" height="9" rx="1" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** Full-panel "members only" gate with a sign-up call to action. */
export function MembersOnly({
  title,
  description,
  next,
}: {
  title: string;
  description: string;
  next?: string;
}) {
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <Panel accent className="p-8 md:p-10 max-w-xl mx-auto text-center ui-page-in">
      <div className="mx-auto w-14 h-14 flex items-center justify-center bg-[#ffc02e]/15 text-[#ffc02e] mb-4">
        <LockIcon className="w-7 h-7" />
      </div>
      <div className="ui-eyebrow mb-1">Members only</div>
      <h1 className="ui-display text-white text-3xl mb-3">{title}</h1>
      <p className="text-white/65 text-sm leading-relaxed mb-6">{description}</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <LinkButton href={`/register${q}`} variant="primary">
          Create free account
        </LinkButton>
        <LinkButton href={`/login${q}`} variant="secondary">
          Log in
        </LinkButton>
      </div>
      <p className="text-white/40 text-xs mt-5">
        Your guest matches, XP and stats on this device carry over when you sign up.
      </p>
    </Panel>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <div className="ui-font text-white/80 tracking-[0.2em] mb-1">{title}</div>
      <div className="text-white/45 text-sm">{children}</div>
    </div>
  );
}
