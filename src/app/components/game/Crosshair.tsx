"use client";

import { useClientSettings } from "./SettingsControls";

/**
 * Configurable crosshair. In-game the gap is driven by the --xhair-gap CSS
 * variable that the engine updates every frame from the real weapon spread.
 */
export default function Crosshair({ preview = false, hidden = false }: { preview?: boolean; hidden?: boolean }) {
  const s = useClientSettings();
  if (hidden) return null;
  const len = Math.round(s.crosshairSize * 0.4);
  const thick = 2;
  const gap = preview || !s.crosshairDynamic ? "6px" : "var(--xhair-gap, 6px)";
  const color = s.crosshairColor;
  const shadow = "0 0 0 1px rgba(0,0,0,0.75)";
  const pos = preview ? "absolute" : "fixed";

  const bar = (style: React.CSSProperties) => (
    <span className="absolute block transition-[transform] duration-75" style={{ background: color, boxShadow: shadow, ...style }} />
  );

  return (
    <div
      className="pointer-events-none z-20"
      style={{ position: pos, top: "50%", left: "50%", width: 0, height: 0 }}
      aria-hidden
    >
      {(s.crosshairStyle === "cross" || s.crosshairStyle === "tee") && (
        <>
          {s.crosshairStyle === "cross" &&
            bar({ width: thick, height: len, left: -thick / 2, bottom: `calc(${gap})` })}
          {bar({ width: thick, height: len, left: -thick / 2, top: `calc(${gap})` })}
          {bar({ height: thick, width: len, top: -thick / 2, right: `calc(${gap})` })}
          {bar({ height: thick, width: len, top: -thick / 2, left: `calc(${gap})` })}
        </>
      )}
      {s.crosshairStyle === "circle" && (
        <span
          className="absolute block rounded-full"
          style={{
            width: `calc(${gap} * 2 + ${len}px)`,
            height: `calc(${gap} * 2 + ${len}px)`,
            transform: "translate(-50%,-50%)",
            border: `2px solid ${color}`,
            boxShadow: shadow,
          }}
        />
      )}
      <span
        className="absolute block rounded-full"
        style={{
          width: 4,
          height: 4,
          left: -2,
          top: -2,
          background: color,
          boxShadow: shadow,
          opacity: s.crosshairStyle === "dot" || s.crosshairStyle === "circle" ? 1 : 0.85,
        }}
      />
    </div>
  );
}
