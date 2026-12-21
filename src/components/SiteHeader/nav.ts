import { BookOpen, Clock, GraduationCap, Hand, House, Info, Type, type LucideIcon } from "lucide-react";

export const NAV: { href: string; label: string; short: string; icon: LucideIcon; tab?: boolean }[] = [
  { href: "/", label: "Home", short: "Home", icon: House, tab: true },
  { href: "/sign-to-text", label: "Sign to Text", short: "Sign→Text", icon: Hand, tab: true },
  { href: "/text-to-sign", label: "Text to Sign", short: "Text→Sign", icon: Type, tab: true },
  { href: "/practice", label: "Practice", short: "Practice", icon: GraduationCap, tab: true },
  { href: "/vocabulary", label: "Vocabulary", short: "Vocabulary", icon: BookOpen },
  { href: "/history", label: "History", short: "History", icon: Clock },
  { href: "/about", label: "About", short: "About", icon: Info },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
