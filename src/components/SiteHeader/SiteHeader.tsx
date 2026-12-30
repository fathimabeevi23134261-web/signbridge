import Link from "next/link";
import { Suspense, useId } from "react";
import { NavMenu } from "./NavMenu";
import { RailToggle, SidebarNav, SidebarNavStatic } from "./Sidebar";
import { SystemStatus } from "./SystemStatus";
import { ThemeToggle } from "./ThemeToggle";

export function Logo({ size = 36 }: { size?: number }) {
  // Two points joined by an arc: a bridge between two people.
  const id = useId(); // several logos share a page, some of them hidden
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#17379f" />
          <stop offset="1" stopColor="#6a34d6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="10" fill={`url(#${id})`} />
      <path d="M7 21.5 C 9.5 11.5, 22.5 11.5, 25 21.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="7" cy="21.5" r="2.7" fill="#fff" />
      <circle cx="25" cy="21.5" r="2.7" fill="#c9d6ff" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 rounded-lg" aria-label="SignBridge dashboard">
      <Logo size={40} />
      <span className="whitespace-nowrap transition-opacity duration-200 mini:opacity-0">
        <span className="block font-display text-lg font-semibold leading-tight text-ink">SignBridge</span>
        <span className="hidden text-[0.7rem] leading-tight text-ink-3 lg:block">Bridging Communication Together</span>
      </span>
    </Link>
  );
}

/** Laptops and up: navigation, theme and live status in a side rail that folds to icons. */
export function Sidebar() {
  return (
    <aside className="glass sticky top-0 hidden h-dvh w-[17rem] shrink-0 flex-col overflow-y-auto overflow-x-hidden border-r border-line px-4 py-6 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] mini:w-[5.1rem] lg:flex">
      <div className="px-1">
        <Brand />
      </div>
      <nav aria-label="Main" className="mt-8">
        <Suspense fallback={<SidebarNavStatic />}>
          <SidebarNav />
        </Suspense>
      </nav>
      <div className="mt-auto space-y-3 pt-8">
        <ThemeToggle rail />
        <div className="mini:hidden">
          <SystemStatus />
        </div>
        <RailToggle />
      </div>
    </aside>
  );
}

/** Phones, tablets and small laptops: a top bar with a menu. */
export function SiteHeader() {
  return (
    <header className="glass sticky top-0 z-30 border-b border-line lg:hidden">
      <div className="relative mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-8">
        <Brand />
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden sm:block">
            <ThemeToggle />
          </div>
          <Suspense fallback={<span className="size-11" />}>
            <NavMenu />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
