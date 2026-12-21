"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { NAV, isActive } from "./nav";
import { SystemStatus } from "./SystemStatus";

function linkClass(active: boolean) {
  return `relative flex h-10 items-center gap-2 rounded-[var(--radius)] px-3 text-[0.9375rem] font-medium transition-colors ${
    active ? "bg-primary-soft text-primary" : "text-ink-2 hover:bg-subtle hover:text-ink"
  }`;
}

export function NavMenu() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // close the mobile menu when hidden by navigation (Activity) or on Escape
  useLayoutEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <nav aria-label="Main" className="hidden xl:block">
        <ul className="flex items-center gap-1">
          {NAV.map(({ href, label, icon: I }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? "page" : undefined} className={linkClass(active)}>
                  <I aria-hidden="true" size={17} strokeWidth={1.75} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="xl:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="sb-mobile-nav"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex size-11 items-center justify-center rounded-[var(--radius)] text-ink hover:bg-subtle"
        >
          {open ? <X aria-hidden="true" size={22} /> : <Menu aria-hidden="true" size={22} />}
          <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
        </button>
        {open && (
          <div ref={panelRef} id="sb-mobile-nav" className="absolute inset-x-0 top-full z-40 border-b border-line bg-surface px-4 pb-4 pt-2 shadow-[0_12px_24px_rgb(20_35_45/0.08)] animate-fade">
            <nav aria-label="Main">
              <ul className="grid gap-1">
                {NAV.map(({ href, label, icon: I }) => {
                  const active = isActive(pathname, href);
                  return (
                    <li key={href}>
                      <Link href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className={`${linkClass(active)} h-12`}>
                        <I aria-hidden="true" size={19} />
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="mt-3 sm:hidden">
              <SystemStatus />
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** Prerendered fallback: same links, no active state. */
export function NavStatic() {
  return (
    <nav aria-label="Main" className="hidden xl:block">
      <ul className="flex items-center gap-1">
        {NAV.map(({ href, label, icon: I }) => (
          <li key={href}>
            <Link href={href} className={linkClass(false)}>
              <I aria-hidden="true" size={17} strokeWidth={1.75} />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
