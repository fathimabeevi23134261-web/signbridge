"use client";

import { Compass, Flame, Hand, Heart, Languages, Lock, Sparkles, Trophy, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/primitives";
import { lastWeek, LEARNED_SCORE, type Badge } from "./progress";
import type { Learning } from "./store";

const ICONS: Record<string, LucideIcon> = {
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
      <ol className="mt-4 grid grid-cols-7 gap-1.5" aria-label="Last seven days">
        {week.map((d) => (
          <li key={d.key} className="text-center" aria-label={`${weekday(d.key, "long")}: ${d.active ? "active" : "no activity"}`}>
            <span className={`mx-auto flex size-9 items-center justify-center rounded-full text-sm font-semibold ${d.active ? "bg-primary text-on-primary" : "bg-subtle text-ink-3"} ${d.key === l.today ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}>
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
  const pct = (n: number) => `${(n / Math.max(1, l.total)) * 100}%`;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold text-ink">
          {l.practised} of {l.total} signs practised
        </p>
        <p className="text-sm text-ink-3">{l.learned} learned</p>
      </div>
      <div className="relative mt-2.5 h-3 overflow-hidden rounded-full bg-subtle" role="img" aria-label={`${l.practised} of ${l.total} signs practised, ${l.learned} learned`}>
        <span className="absolute inset-y-0 left-0 rounded-full bg-accent/45" style={{ width: pct(l.practised) }} />
        <span className="absolute inset-y-0 left-0 rounded-full bg-success" style={{ width: pct(l.learned) }} />
      </div>
      <p className="mt-2 text-sm text-ink-3">A sign is learned when a camera check scores {LEARNED_SCORE}% or more.</p>
    </div>
  );
}

export function BadgeList({ items }: { items: Badge[] }) {
  return (
    <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((b) => {
        const done = b.have >= b.goal;
        const I = done ? ICONS[b.id] : Lock;
        return (
          <li key={b.id} className="flex items-center gap-3.5">
            <span className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${done ? "bg-primary text-on-primary" : "bg-subtle text-ink-3"}`}>
              <I aria-hidden="true" size={done ? 22 : 18} />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{b.title}</span>
              <span className="block text-sm leading-snug text-ink-3">
                {b.how} · {done ? "earned" : `${Math.min(b.have, b.goal)}/${b.goal}`}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
