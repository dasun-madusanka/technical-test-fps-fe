import Navbar from "@/app/components/Navbar";
import MenuBackdrop from "@/app/components/ui/MenuBackdrop";

/** Shared chrome for every menu screen: live 3D city backdrop + navbar. */
export default function MenuChrome({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate min-h-screen flex flex-col text-white">
      <MenuBackdrop />
      <Navbar />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-10">{children}</main>
      <footer className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 text-[11px] font-mono text-white/30 flex flex-wrap gap-2 justify-between">
        <span>VOXFIRE · browser arena shooter</span>
        <span>Esc in-game for settings · Tab for scores</span>
      </footer>
    </div>
  );
}
