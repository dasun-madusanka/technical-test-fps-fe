"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Live 3D "attract mode" behind every menu: a slow orbit over the real arena,
 * using the same assets and lighting as gameplay (and warming the asset cache
 * so matches load faster). Falls back to a painted gradient if WebGL is
 * unavailable or the user prefers reduced motion.
 */
export default function MenuBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    (async () => {
      const THREE = await import("three");
      const { gameAssets, ASSET_PATHS } = await import("@/game/assets/GameAssets");
      const { PROPS_LAYOUT, STREET_TILES, ARENA_HALF_SIZE } = await import("@/game/arena/ArenaLayout");
      if (disposed) return;

      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
      } catch {
        return; // no WebGL: keep the CSS fallback
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x8fd0f0);
      scene.fog = new THREE.Fog(0x9fdcff, 30, 95);
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);

      scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x4a6b3a, 1.15));
      const sun = new THREE.DirectionalLight(0xfff6e0, 1.9);
      sun.position.set(20, 30, 12);
      scene.add(sun);
      scene.add(new THREE.AmbientLight(0xffffff, 0.35));

      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(ARENA_HALF_SIZE * 2 + 60, ARENA_HALF_SIZE * 2 + 60),
        new THREE.MeshStandardMaterial({ color: 0x24282b, roughness: 0.95 }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.02;
      scene.add(floor);

      const keys = Array.from(new Set([...STREET_TILES.map((t) => t.assetKey), ...PROPS_LAYOUT.map((p) => p.assetKey)])) as (keyof typeof ASSET_PATHS)[];
      const bases = new Map<string, import("three").Group>();
      await Promise.all(
        keys.map(async (k) => {
          try {
            bases.set(k, await gameAssets.loadProp(ASSET_PATHS[k]));
          } catch {
            /* skip missing props */
          }
        }),
      );
      if (disposed) {
        renderer.dispose();
        return;
      }
      for (const item of [...STREET_TILES, ...PROPS_LAYOUT]) {
        const base = bases.get(item.assetKey);
        if (!base) continue;
        const m = gameAssets.spawnProp(base);
        m.position.set(item.x, item.y, item.z);
        m.rotation.y = item.rotationY;
        const scale = (item as { scale?: number }).scale;
        if (scale) m.scale.setScalar(scale);
        scene.add(m);
      }

      const resize = () => {
        const w = canvas.clientWidth || window.innerWidth;
        const h = canvas.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      window.addEventListener("resize", resize);

      let raf = 0;
      let angle = Math.random() * Math.PI * 2;
      let last = performance.now();
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        if (document.hidden) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!reduced) angle += dt * 0.045;
        const r = 30;
        camera.position.set(Math.cos(angle) * r, 13 + Math.sin(angle * 0.7) * 2, Math.sin(angle) * r);
        camera.lookAt(0, 1.5, 0);
        renderer.render(scene, camera);
      };
      raf = requestAnimationFrame(frame);
      setReady(true);

      cleanup = () => {
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", resize);
        renderer.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 -z-10 overflow-hidden bg-[#0b0e13]" aria-hidden>
      {/* painted fallback / loading state */}
      <div
        className="absolute inset-0"
        style={{ background: "linear-gradient(180deg,#5e8fa8 0%,#2a3a46 55%,#11161c 100%)" }}
      />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`}
      />
      {/* readability: darken + vignette + scanline grid */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#07090d]/92 via-[#07090d]/70 to-[#07090d]/45" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#07090d] via-transparent to-[#07090d]/50" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
    </div>
  );
}
