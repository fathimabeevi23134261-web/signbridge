import Link from "next/link";
import { Suspense } from "react";
import { NavMenu } from "./NavMenu";
import { SidebarNav, SidebarNavStatic } from "./Sidebar";
import { SystemStatus } from "./SystemStatus";
import { ThemeToggle } from "./ThemeToggle";

export function Logo({ size = 36 }: { size?: number }) {
  // Two points joined by an arc: a bridge between two people.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="10" fill="#5a35cc" />
      <path d="M7 21.5 C 9.5 11.5, 22.5 11.5, 25 21.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="7" cy="21.5" r="2.7" fill="#fff" />
      <circle cx="25" cy="21.5" r="2.7" fill="#dcd2ff" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 rounded-lg" aria-label="SignBridge dashboard">
      <Logo />
      <span>
        <span className="block font-display text-lg font-semibold leading-tight text-ink">SignBridge</span>
        <span className="hidden text-xs leading-tight text-ink-3 xl:block">Bridging Communication Together</span>
      </span>
    </Link>
  );
}

/** Wide screens: navigation, theme and live status in a side rail. */
export function Sidebar() {
  return (
    <aside className="glass sticky top-0 hidden h-dvh w-[17rem] shrink-0 flex-col overflow-y-auto border-r border-line px-4 py-6 xl:flex">
      <div className="px-1.5">
        <Brand />
      </div>
      <nav aria-label="Main" className="mt-8">
        <Suspense fallback={<SidebarNavStatic />}>
          <SidebarNav />
        </Suspense>
      </nav>
      <div className="mt-auto space-y-3 pt-8">
        <ThemeToggle />
        <SystemStatus />
      </div>
    </aside>
  );
}

/** Phones, tablets and small laptops: a top bar with a menu. */
export function SiteHeader() {
  return (
    <header className="glass sticky top-0 z-30 border-b border-line xl:hidden">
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
