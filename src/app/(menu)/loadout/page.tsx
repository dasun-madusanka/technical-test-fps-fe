"use client";

import { useEffect, useState } from "react";
import { useViewer } from "@/app/components/ui/useViewer";
import { Badge, Button, LockIcon, MembersOnly, Panel, ProgressBar, SectionTitle } from "@/app/components/ui/ui";
import WeaponIcon from "@/app/components/game/WeaponIcon";
import { WEAPON_PROFILES } from "@/game/weapons";

interface Variant {
  id: string;
  name: string;
  unlockType: string;
  unlockAmount: number;
  progress: number;
  unlocked: boolean;
}

interface WeaponData {
  id: string;
  key: string;
  name: string;
  category: string;
  kills: number;
  headshots: number;
  selected: boolean;
  selectedVariantId: string | null;
  variants: Variant[];
}

const CATEGORIES = [
  { key: "primary", label: "Primary", slot: "1" },
  { key: "secondary", label: "Secondary", slot: "2" },
  { key: "melee", label: "Heavy", slot: "3" },
] as const;

// normalise stats against the best weapon so bars are comparable
const MAX = {
  damage: Math.max(...Object.values(WEAPON_PROFILES).map((w) => w.damage)),
  rpm: Math.max(...Object.values(WEAPON_PROFILES).map((w) => w.fireRate)),
  range: Math.max(...Object.values(WEAPON_PROFILES).map((w) => w.range)),
  mag: Math.max(...Object.values(WEAPON_PROFILES).map((w) => w.magazineSize)),
};

export default function LoadoutPage() {
  const { viewer, loading: viewerLoading } = useViewer();
  const [weapons, setWeapons] = useState<WeaponData[] | null>(null);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]["key"]>("primary");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const isGuest = !viewer || viewer.isGuest;

  useEffect(() => {
    if (viewerLoading || isGuest) return;
    fetch("/api/loadout", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        setWeapons(data.weapons);
        const equipped = data.weapons.find((w: WeaponData) => w.category === "primary" && w.selected);
        setActiveId((equipped ?? data.weapons.find((w: WeaponData) => w.category === "primary"))?.id ?? null);
      })
      .catch(() => setWeapons([]));
  }, [viewerLoading, isGuest]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2200);
  };

  if (viewerLoading) return <div className="h-80 ui-skeleton" />;
  if (isGuest)
    return (
      <MembersOnly
        title="Build your loadout"
        description="Pick your primary, sidearm and heavy weapon, and equip skins you unlock with kills and headshots. Loadouts are part of a free account."
        next="/loadout"
      />
    );
  if (!weapons) return <div className="h-80 ui-skeleton" />;

  const inCategory = weapons.filter((w) => w.category === category);
  const active = weapons.find((w) => w.id === activeId) ?? inCategory[0];
  const profile = active ? WEAPON_PROFILES[active.key] : undefined;

  const equip = async (w: WeaponData) => {
    setBusy(true);
    try {
      const res = await fetch("/api/loadout/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weaponId: w.id }),
      });
      if (!res.ok) throw new Error();
      setWeapons((prev) => prev!.map((x) => (x.category === w.category ? { ...x, selected: x.id === w.id } : x)));
      flash(`${w.name} equipped`);
    } catch {
      flash("Couldn't equip — try again");
    } finally {
      setBusy(false);
    }
  };

  const equipSkin = async (w: WeaponData, v: Variant) => {
    setBusy(true);
    try {
      const res = await fetch("/api/loadout/select-variant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId: v.id }),
      });
      if (!res.ok) throw new Error();
      setWeapons((prev) => prev!.map((x) => (x.id === w.id ? { ...x, selectedVariantId: v.id } : x)));
      flash(`${v.name} skin equipped`);
    } catch {
      flash("That skin is still locked");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 ui-stagger">
      <SectionTitle
        eyebrow="Armory"
        title="Loadout"
        right={
          <div className="flex gap-1">
            {CATEGORIES.map((c) => (
              <button
                key={c.key}
                onClick={() => {
                  setCategory(c.key);
                  const first = weapons.find((w) => w.category === c.key && w.selected) ?? weapons.find((w) => w.category === c.key);
                  setActiveId(first?.id ?? null);
                }}
                className={`ui-tab ${category === c.key ? "ui-tab-active" : ""}`}
              >
                <span className="opacity-60 mr-1">{c.slot}</span>
                {c.label}
              </button>
            ))}
          </div>
        }
      />

      {/* current loadout strip */}
      <div className="grid grid-cols-3 gap-3">
        {CATEGORIES.map((c) => {
          const eq = weapons.find((w) => w.category === c.key && w.selected) ?? weapons.find((w) => w.category === c.key);
          return (
            <Panel key={c.key} className={`p-3 flex items-center gap-3 ${category === c.key ? "ui-panel-accent" : ""}`}>
              <span className="ui-font text-white/40 text-lg">{c.slot}</span>
              <WeaponIcon weaponKey={eq?.key ?? "rifle"} className="w-16 h-6 text-white" />
              <span className="ui-font text-sm text-white truncate hidden sm:block">{eq?.name}</span>
            </Panel>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-6">
        <div className="space-y-2">
          {inCategory.map((w) => (
            <button
              key={w.id}
              onClick={() => setActiveId(w.id)}
              className={`w-full ui-panel ui-card-hover p-4 flex items-center gap-4 text-left ${active?.id === w.id ? "ui-panel-accent" : ""}`}
            >
              <WeaponIcon weaponKey={w.key} className={`w-20 h-8 ${active?.id === w.id ? "text-[#ffc02e]" : "text-white/80"}`} />
              <div className="min-w-0">
                <div className="ui-font text-white tracking-wider uppercase">{w.name}</div>
                <div className="text-[11px] font-mono text-white/45">{w.kills} kills · {w.headshots} HS</div>
              </div>
              {w.selected && <Badge color="#4dff7c">EQUIPPED</Badge>}
            </button>
          ))}
        </div>

        {active && profile && (
          <Panel accent className="p-6 md:p-8">
            <div className="flex flex-col md:flex-row md:items-center gap-6">
              <WeaponIcon weaponKey={active.key} className="w-full max-w-sm h-28 text-white drop-shadow-[0_6px_0_rgba(0,0,0,0.5)]" />
              <div className="flex-1">
                <div className="ui-eyebrow">{CATEGORIES.find((c) => c.key === active.category)?.label}</div>
                <h3 className="ui-display text-white text-3xl">{active.name}</h3>
                <p className="text-white/55 text-sm mt-1">
                  {profile.pellets > 1
                    ? `${profile.pellets} pellets per shot — devastating up close.`
                    : profile.automatic
                      ? "Full-auto. Hold fire, control the recoil."
                      : "Semi-auto. One precise shot per click."}{" "}
                  Headshots deal ×{profile.headshotMultiplier}.
                </p>
                <Button variant={active.selected ? "secondary" : "primary"} className="mt-4" disabled={active.selected || busy} onClick={() => equip(active)}>
                  {active.selected ? "✓ Equipped" : "Equip"}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 mt-8">
              {[
                ["DAMAGE", profile.damage, MAX.damage, profile.pellets > 1 ? `${profile.damage} (${profile.pellets}×${Math.round(profile.damage / profile.pellets)})` : profile.damage],
                ["FIRE RATE", profile.fireRate, MAX.rpm, `${profile.fireRate} RPM`],
                ["RANGE", profile.range, MAX.range, `${profile.range} m`],
                ["MAGAZINE", profile.magazineSize, MAX.mag, profile.magazineSize],
              ].map(([label, v, max, text]) => (
                <div key={label as string}>
                  <div className="flex justify-between mb-1">
                    <span className="hud-label">{label}</span>
                    <span className="ui-font text-white text-sm">{text}</span>
                  </div>
                  <ProgressBar pct={(v as number) / (max as number)} />
                </div>
              ))}
            </div>

            <div className="mt-8">
              <div className="ui-eyebrow mb-3">Skins</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {active.variants.map((v) => {
                  const equipped = active.selectedVariantId === v.id || (!active.selectedVariantId && v.unlockAmount === 0);
                  return (
                    <button
                      key={v.id}
                      disabled={!v.unlocked || busy || equipped}
                      onClick={() => equipSkin(active, v)}
                      className={`text-left p-3 flex items-center gap-3 transition ${
                        equipped ? "bg-[#ffc02e]/15 shadow-[inset_0_0_0_1px_#ffc02e]" : v.unlocked ? "bg-white/5 hover:bg-white/10" : "bg-white/[0.03] opacity-70 cursor-not-allowed"
                      }`}
                    >
                      <span className={`w-9 h-9 flex items-center justify-center ${v.unlocked ? "bg-[#ffc02e]/20 text-[#ffc02e]" : "bg-white/10 text-white/50"}`}>
                        {v.unlocked ? "✦" : <LockIcon />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="ui-font text-white text-sm uppercase tracking-wider">
                          {v.name} {equipped && <span className="text-[#ffc02e] text-[10px] ml-1">EQUIPPED</span>}
                        </div>
                        {v.unlockAmount > 0 && !v.unlocked ? (
                          <>
                            <div className="text-[10px] font-mono text-white/45 mb-1">
                              {v.progress}/{v.unlockAmount} {v.unlockType}
                            </div>
                            <ProgressBar pct={v.progress / v.unlockAmount} height={3} />
                          </>
                        ) : (
                          <div className="text-[10px] font-mono text-white/45">{v.unlockAmount === 0 ? "Default" : "Unlocked"}</div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </Panel>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 ui-panel ui-panel-accent px-5 py-3 ui-font text-white tracking-wider ui-page-in">
          {toast}
        </div>
      )}
    </div>
  );
}
