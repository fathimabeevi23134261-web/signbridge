"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { NAV, isActive } from "./nav";
import { SystemStatus } from "./SystemStatus";
import { ThemeToggle } from "./ThemeToggle";

export function NavMenu() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // close the menu when hidden by navigation (Activity), on Escape, or on a tap outside
  useLayoutEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div ref={root}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="sb-mobile-nav"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex size-11 items-center justify-center rounded-[var(--radius)] text-ink transition-colors hover:bg-subtle active:scale-95"
      >
        {open ? <X aria-hidden="true" size={22} /> : <Menu aria-hidden="true" size={22} />}
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
      </button>
      <AnimatePresence>
        {open && (
          <m.div
            id="sb-mobile-nav"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-line bg-surface px-4 pb-5 pt-3 shadow-raised"
          >
            <nav aria-label="Main">
              <ul className="stagger grid gap-1 sm:grid-cols-2">
                {NAV.map(({ href, label, icon: I }) => {
                  const active = isActive(pathname, href);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={() => setOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={`flex h-12 items-center gap-3 rounded-[14px] px-3.5 font-medium transition-colors ${active ? "brand-fill" : "text-ink-2 hover:bg-subtle hover:text-ink"}`}
                      >
                        <I aria-hidden="true" size={19} />
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="sm:hidden">
                <ThemeToggle />
              </span>
              <SystemStatus />
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
