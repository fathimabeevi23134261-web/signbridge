"use client";

import { Compass, Flame, Hand, Heart, Languages, Lock, Sparkles, Trophy, type LucideIcon } from "lucide-react";
import { ProgressBar } from "@/components/ui/motion";
import { Skeleton } from "@/components/ui/primitives";
import { lastWeek, LEARNED_SCORE, type Badge } from "./progress";
import type { Learning } from "./store";

export const BADGE_ICONS: Record<string, LucideIcon> = {
  "first-sign": Hand,
  explorer: Compass,
  "clear-hands": Sparkles,
  "bridge-builder": Languages,
  collector: Heart,
  "week-streak": Trophy,
};

const weekday = (key: string, style: "narrow" | "long") => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: style });
};

export function StreakWeek({ l }: { l: Learning }) {
  if (!l.today) return <Skeleton className="h-28 w-full" />;
  const week = lastWeek(l.days, l.today);
  return (
    <div>
      <p className="flex items-center gap-2.5 font-display text-2xl font-semibold text-ink">
        <Flame aria-hidden="true" size={26} className={l.streak ? "text-accent" : "text-ink-3"} fill={l.streak ? "currentColor" : "none"} />
        {l.streak === 0 ? "Start a streak today" : `${l.streak}-day streak`}
      </p>
      <ol className="mt-4 grid max-w-sm grid-cols-7 gap-1.5" aria-label="Last seven days">
        {week.map((d) => (
          <li key={d.key} className="text-center" aria-label={`${weekday(d.key, "long")}: ${d.active ? "active" : "no activity"}`}>
            <span
              className={`mx-auto flex size-9 items-center justify-center rounded-full text-sm font-semibold ${d.active ? "bg-[image:var(--brand)] text-white" : "bg-subtle text-ink-3"} ${d.key === l.today ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}
            >
              {weekday(d.key, "narrow")}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-ink-3">
        A day counts when you practise, translate or look up a sign.{l.best > 1 ? ` Your longest streak is ${l.best} days.` : ""}
      </p>
    </div>
  );
}

export function LearnedBar({ l }: { l: Learning }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-semibold text-ink">
          {l.practised} of {l.total} signs practised
        </p>
        <p className="text-sm text-ink-3">{l.learned} learned</p>
      </div>
      <ProgressBar value={l.practised} max={l.total} label="Signs practised" className="mt-3 !h-3" />
      <ProgressBar value={l.learned} max={l.total} label="Signs learned" tone="ok" className="mt-2" />
      <p className="mt-2.5 text-sm text-ink-3">A sign is learned when a camera check scores {LEARNED_SCORE}% or more.</p>
    </div>
  );
}

export function BadgeList({ items }: { items: Badge[] }) {
  return (
    <ul className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((b) => {
        const done = b.have >= b.goal;
        const I = BADGE_ICONS[b.id];
        return (
          <li key={b.id} className={`flex items-center gap-4 rounded-2xl border p-4 ${done ? "border-transparent bg-primary-soft" : "border-line bg-surface"}`}>
            <span className={`relative flex size-13 shrink-0 items-center justify-center rounded-2xl ${done ? "brand-fill" : "bg-subtle text-ink-3"}`}>
              <I aria-hidden="true" size={23} strokeWidth={1.75} />
              {!done && (
                <span className="absolute -bottom-1 -right-1 flex size-5.5 items-center justify-center rounded-full border border-line bg-surface">
                  <Lock aria-hidden="true" size={11} />
                </span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{b.title}</span>
              <span className={`block text-sm leading-snug ${done ? "text-ink-2" : "text-ink-3"}`}>{b.how}</span>
              {done ? (
                <span className="mt-1 block text-sm font-semibold text-primary">Earned</span>
              ) : (
                <span className="mt-2 flex items-center gap-2.5 text-xs tabular-nums text-ink-3">
                  <ProgressBar value={Math.min(b.have, b.goal)} max={b.goal} label={`${b.title} progress`} className="!h-1.5 flex-1" />
                  {Math.min(b.have, b.goal)}/{b.goal}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
