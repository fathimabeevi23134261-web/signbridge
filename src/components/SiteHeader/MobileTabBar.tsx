"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as m from "motion/react-m";
import { NAV, isActive } from "./nav";

function Tabs({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Quick" className="glass fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_-18px_rgb(24_28_110/0.35)] lg:hidden">
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {NAV.filter((n) => n.tab).map(({ href, short, label, icon: I }) => {
          const active = pathname !== null && isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-[0.72rem] font-semibold transition-colors active:scale-95 ${active ? "text-primary" : "text-ink-3 hover:text-ink"}`}
              >
                <span className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-colors ${active ? "text-white" : ""}`}>
                  {active && <m.span layoutId="tab-active" transition={{ type: "spring", stiffness: 420, damping: 34 }} className="absolute inset-0 rounded-full bg-[image:var(--brand)]" />}
                  <I aria-hidden="true" size={20} strokeWidth={active ? 2.25 : 1.75} className="relative" />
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

/** Thumb-reachable bottom navigation for phones and tablets. Hidden from the lg breakpoint up. */
export function MobileTabBar() {
  return <Tabs pathname={usePathname()} />;
}

/** Prerendered fallback with no active state. */
export function MobileTabBarStatic() {
  return <Tabs pathname={null} />;
}
