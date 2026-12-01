import { Logo } from "@/app/components/Navbar";
import { Panel } from "./ui";

export default function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid lg:grid-cols-2 gap-10 items-center min-h-[70vh] ui-stagger">
      <div className="hidden lg:block">
        <Logo className="text-7xl block" />
        <p className="text-white/65 text-lg mt-4 max-w-md">
          One account for ranked duels, private lobbies, weapon skins and your full match history on every device.
        </p>
        <ul className="mt-6 space-y-2 text-white/70">
          {["Ranked 1v1 with rank tiers", "Private lobbies with friends", "Loadouts & unlockable skins", "Cloud-saved progress & settings"].map((t) => (
            <li key={t} className="flex gap-2">
              <span className="text-[#ffc02e]">✦</span>
              {t}
            </li>
          ))}
        </ul>
      </div>
      <Panel accent className="p-7 md:p-9 w-full max-w-md mx-auto">
        <div className="ui-eyebrow">{subtitle}</div>
        <h1 className="ui-display text-white text-3xl mt-1 mb-6">{title}</h1>
        {children}
      </Panel>
    </div>
  );
}
