/**
 * Soft lilac light behind every page. Plain CSS on purpose: an animated WebGL
 * backdrop would compete with camera recognition for the graphics card.
 */
export function SiteBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 bg-canvas"
      style={{ backgroundImage: "radial-gradient(60rem 34rem at 88% -8%, var(--glow-1), transparent 70%), radial-gradient(48rem 30rem at 8% 104%, var(--glow-2), transparent 70%)" }}
    />
  );
}
