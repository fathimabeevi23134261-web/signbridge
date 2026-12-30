"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as m from "motion/react-m";
import { ChevronsLeft } from "lucide-react";
import { toggleRail, useRailCollapsed } from "@/lib/rail";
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
              title={label}
              className={`group relative flex h-12 items-center gap-3 overflow-hidden rounded-[14px] px-3.5 text-[0.95rem] font-medium transition-colors duration-200 mini:px-[0.9rem] ${
                active ? "text-white" : "text-ink-2 hover:bg-primary-soft hover:text-primary"
              }`}
            >
              {active && <m.span layoutId="rail-active" transition={{ type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-0 rounded-[14px] bg-[image:var(--brand)] shadow-[0_10px_20px_-12px_#3a2bb8]" />}
              <I aria-hidden="true" size={20} strokeWidth={1.9} className="relative shrink-0 transition-transform duration-200 group-hover:scale-110" />
              <span className="relative whitespace-nowrap transition-opacity duration-200 mini:opacity-0">{label}</span>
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

/** Only from 1280 px: narrower windows always show the icon rail. */
export function RailToggle() {
  const mini = useRailCollapsed();
  const label = mini ? "Expand the menu" : "Collapse the menu";
  return (
    <button type="button" onClick={toggleRail} aria-expanded={!mini} aria-label={label} title={label} className="hidden h-11 w-full items-center gap-3 overflow-hidden rounded-[14px] px-[0.9rem] text-sm font-medium text-ink-3 transition-colors hover:bg-subtle hover:text-ink xl:flex">
      <ChevronsLeft aria-hidden="true" size={20} className={`shrink-0 transition-transform duration-300 ${mini ? "rotate-180" : ""}`} />
      <span className="whitespace-nowrap mini:opacity-0">Collapse</span>
    </button>
  );
}
