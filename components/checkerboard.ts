import type { CSSProperties } from "react";

// Transparency checkerboard shared by the canvas (16px) and layer thumbnails
// (8px). Colours come from --checker-light/--checker-dark in app/globals.css.
export function checkerboardStyle(cell: number): CSSProperties {
  const half = cell / 2;
  const dark = "var(--checker-dark)";
  return {
    backgroundColor: "var(--checker-light)",
    backgroundImage: `linear-gradient(45deg, ${dark} 25%, transparent 25%), linear-gradient(-45deg, ${dark} 25%, transparent 25%), linear-gradient(45deg, transparent 75%, ${dark} 75%), linear-gradient(-45deg, transparent 75%, ${dark} 75%)`,
    backgroundSize: `${cell}px ${cell}px`,
    backgroundPosition: `0 0, 0 ${half}px, ${half}px -${half}px, -${half}px 0`,
  };
}
