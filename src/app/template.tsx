/** Remounts on navigation, so each page fades in. Off when reduced motion is preferred (globals.css). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade">{children}</div>;
}
