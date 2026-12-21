"use client";

import { LiquidMetalShader } from "@/components/ui/liquid-metal-shader";

/**
 * Site-wide animated backdrop: a slow, teal-tinted liquid-metal surface fixed
 * behind every page, dimmed by a canvas-coloured scrim so body text keeps its
 * WCAG AA contrast. Decorative only (aria-hidden, no pointer interaction), and
 * it stops animating when the user prefers reduced motion.
 */
export function SiteBackground() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
      <LiquidMetalShader
        className="absolute inset-0"
        baseColor="#0b1216"
        metalColor="#1d4a46"
        highlightColor="#6fd3c5"
        distortion={0.55}
        interactive={false}
        pixelRatio={0.75}
        scale={1.1}
        speed={0.35}
      />
      <div className="absolute inset-0 bg-canvas/80" />
    </div>
  );
}
