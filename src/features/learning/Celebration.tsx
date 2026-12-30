"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/primitives";
import { BADGE_ICONS } from "./components";
import type { Badge } from "./progress";
import { seenBadges, type Learning } from "./store";

const COLOURS = ["#6a34d6", "#2f5be0", "#42c98a", "#f5b83d", "#c9d6ff"];
/** Fixed pseudo-random paths: the same burst every time, nothing to compute while it runs. */
const PIECES = Array.from({ length: 36 }, (_, i) => {
  const angle = (i / 36) * Math.PI * 2;
  const far = 130 + ((i * 53) % 110);
  return {
    "--dx": `${Math.round(Math.cos(angle) * far)}px`,
    "--dy": `${Math.round(Math.sin(angle) * far * 0.7 + 90)}px`,
    "--turn": `${((i * 97) % 5) * 180 + 200}deg`,
    background: COLOURS[i % COLOURS.length],
    animationDelay: `${(i % 6) * 35}ms`,
  } as CSSProperties;
});

/** Opens once when a badge is earned. Badges from before this feature existed are not celebrated. */
export function Celebration({ l }: { l: Learning }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [won, setWon] = useState<Badge[]>([]);
  const ready = !l.loading && !l.error && l.today !== null;

  useEffect(() => {
    if (!ready) return;
    const earned = l.badges.filter((b) => b.have >= b.goal);
    const seen = seenBadges.get();
    const fresh = seen ? earned.filter((b) => !seen.includes(b.id)) : [];
    if (seen && !fresh.length) return;
    seenBadges.set([...new Set([...(seen ?? []), ...earned.map((b) => b.id)])]);
    if (!fresh.length) return;
    const id = window.setTimeout(() => {
      setWon(fresh);
      if (ref.current && !ref.current.open) ref.current.showModal();
    }, 500); // after the result that earned it has been seen
    return () => window.clearTimeout(id);
  }, [ready, l.badges]);

  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} aria-labelledby="won-h" onClick={(e) => e.target === ref.current && close()} className="modal card m-auto w-[min(92vw,25rem)] overflow-hidden p-0 text-ink shadow-raised">
      <div className="relative px-6 pb-7 pt-10 text-center">
        {won.length > 0 && (
          <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-20 motion-reduce:hidden">
            {PIECES.map((style, i) => (
              <span key={i} style={style} className={`absolute animate-confetti ${i % 3 ? "h-3 w-1.5 rounded-[2px]" : "size-2 rounded-full"}`} />
            ))}
          </span>
        )}
        <div className="flex justify-center gap-3">
          {won.map((b) => {
            const I = BADGE_ICONS[b.id];
            return (
              <span key={b.id} className="brand-fill flex size-20 animate-pop items-center justify-center rounded-[26px] shadow-raised">
                <I aria-hidden="true" size={36} strokeWidth={1.6} />
              </span>
            );
          })}
        </div>
        <h2 id="won-h" className="mt-5 text-2xl font-semibold">
          {won.length > 1 ? "Achievements unlocked" : "Achievement unlocked"}
        </h2>
        <ul className="mt-2 text-ink-2">
          {won.map((b) => (
            <li key={b.id}>
              <b className="text-ink">{b.title}</b>: {b.how.toLowerCase()}
            </li>
          ))}
        </ul>
        <Button variant="primary" size="lg" className="mt-6" onClick={close} autoFocus>
          Keep going
        </Button>
      </div>
    </dialog>
  );
}
