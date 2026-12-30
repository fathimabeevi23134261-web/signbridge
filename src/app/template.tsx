/** Remounts on navigation, so each page fades and slides in. Off when reduced motion is preferred (globals.css). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-enter">{children}</div>;
}
