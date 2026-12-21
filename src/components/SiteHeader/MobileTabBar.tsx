"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV, isActive } from "./nav";

/** Thumb-reachable bottom navigation for phones. Hidden from the lg breakpoint up. */
export function MobileTabBar() {
  const pathname = usePathname();
  return (
    <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden">
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {NAV.filter((n) => n.tab).map(({ href, short, label, icon: I }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-[0.72rem] font-semibold transition-colors ${active ? "text-primary" : "text-ink-3 hover:text-ink"}`}
              >
                <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${active ? "bg-primary-soft" : ""}`}>
                  <I aria-hidden="true" size={20} strokeWidth={active ? 2.25 : 1.75} />
                </span>
                {short}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Prerendered fallback with no active state. */
export function MobileTabBarStatic() {
  return (
    <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {NAV.filter((n) => n.tab).map(({ href, short, icon: I }) => (
          <li key={href}>
            <Link href={href} className="flex h-16 flex-col items-center justify-center gap-1 text-[0.72rem] font-semibold text-ink-3">
              <span className="flex h-7 w-12 items-center justify-center">
                <I aria-hidden="true" size={20} strokeWidth={1.75} />
              </span>
              {short}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
