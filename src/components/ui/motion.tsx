"use client";

import { LazyMotion, MotionConfig } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

// Motion (Framer Motion) is used where CSS cannot do the job: markers that
// slide between items, and things that animate out when they are removed.
// Entrances, hover and looping decoration are plain CSS in globals.css, so
// pages are readable before any script has loaded.

const features = () => import("./motion-features").then((f) => f.default);

/** Loads the animation code after the page, and follows the reduced-motion setting. */
export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

const COUNT_MS = 900;

/** Counts up to the value when it scrolls into view. Screen readers get the final number only. */
export function AnimatedNumber({ value, suffix = "" }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  const from = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || from.current === value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = requestAnimationFrame(() => setShown(value));
      return () => cancelAnimationFrame(id);
    }
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = from.current;
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / COUNT_MS);
        const v = Math.round(start + (value - start) * (1 - (1 - p) ** 4));
        from.current = v;
        setShown(v);
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  return (
    <span ref={ref} className="tabular-nums">
      <span aria-hidden="true">
        {shown}
        {suffix}
      </span>
      <span className="sr-only">
        {value}
        {suffix}
      </span>
    </span>
  );
}

/** A bar that fills to its value. */
export function ProgressBar({ value, max, label, className = "", tone = "brand" }: { value: number; max: number; label: string; className?: string; tone?: "brand" | "ok" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className={`h-2 overflow-hidden rounded-full bg-subtle ${className}`}>
      <div className={`h-full origin-left rounded-full animate-fill transition-[width] duration-700 ${tone === "ok" ? "bg-success" : "bg-[image:var(--brand)]"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
