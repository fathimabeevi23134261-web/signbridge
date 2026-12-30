"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV, isActive } from "./nav";

function Links({ pathname }: { pathname: string | null }) {
  return (
    <ul className="space-y-1">
      {NAV.map(({ href, label, icon: I }) => {
        const active = pathname !== null && isActive(pathname, href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex h-11 items-center gap-3 rounded-[var(--radius)] px-3.5 text-[0.95rem] font-medium transition-colors ${
                active ? "bg-primary text-on-primary" : "text-ink-2 hover:bg-primary-soft hover:text-primary"
              }`}
            >
              <I aria-hidden="true" size={19} strokeWidth={1.9} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SidebarNav() {
  return <Links pathname={usePathname()} />;
}

/** Prerendered fallback: same links, no active state. */
export function SidebarNavStatic() {
  return <Links pathname={null} />;
}
