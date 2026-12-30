import { BookOpen, Camera, Clock, GraduationCap, House, Info, Languages, type LucideIcon } from "lucide-react";

export const NAV: { href: string; label: string; short: string; icon: LucideIcon; tab?: boolean }[] = [
  { href: "/", label: "Dashboard", short: "Home", icon: House, tab: true },
  { href: "/sign-to-text", label: "Sign to Text", short: "Camera", icon: Camera, tab: true },
  { href: "/text-to-sign", label: "Text to Sign", short: "Text", icon: Languages, tab: true },
  { href: "/practice", label: "Learn ISL", short: "Learn", icon: GraduationCap, tab: true },
  { href: "/vocabulary", label: "Vocabulary", short: "Signs", icon: BookOpen, tab: true },
  { href: "/history", label: "History", short: "History", icon: Clock },
  { href: "/about", label: "About", short: "About", icon: Info },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
