/**
 * Soft blue and purple light drifting behind every page. Two gradients that
 * only change position, so the graphics card moves a finished picture; they
 * stand still while the camera runs (.ambient in globals.css).
 */
export function SiteBackground() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-canvas">
      <div className="ambient absolute -right-[12vw] -top-[22vh] h-[75vh] w-[70vw] animate-drift" style={{ backgroundImage: "radial-gradient(closest-side, var(--glow-1), transparent)" }} />
      <div className="ambient absolute -bottom-[26vh] -left-[16vw] h-[75vh] w-[68vw] animate-drift [animation-delay:-9s] [animation-direction:alternate-reverse]" style={{ backgroundImage: "radial-gradient(closest-side, var(--glow-2), transparent)" }} />
    </div>
  );
}
