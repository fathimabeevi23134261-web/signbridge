import Link from "next/link";
import { Suspense } from "react";
import { NavMenu, NavStatic } from "./NavMenu";
import { SystemStatus } from "./SystemStatus";

export function Logo({ size = 32 }: { size?: number }) {
  // Two points joined by an arc: a bridge between two people.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path d="M7 21.5 C 9.5 11.5, 22.5 11.5, 25 21.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="7" cy="21.5" r="2.7" fill="#fff" />
      <circle cx="25" cy="21.5" r="2.7" fill="var(--accent)" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-sm">
      <div className="relative mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 sm:h-16 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-md" aria-label="SignBridge home">
          <Logo />
          <span className="font-display text-[1.125rem] font-semibold tracking-[-0.01em] text-ink">SignBridge</span>
        </Link>
        <div className="ml-auto flex items-center gap-3 xl:ml-6 xl:flex-1">
          <Suspense fallback={<NavStatic />}>
            <NavMenu />
          </Suspense>
          <div className="ml-auto hidden sm:block xl:hidden 2xl:block">
            <SystemStatus />
          </div>
        </div>
      </div>
    </header>
  );
}
