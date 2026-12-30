"use client";

import { useMemo, useSyncExternalStore } from "react";
import { api, useResource } from "@/lib/client-api";
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import { recordActivity, useActivityDays } from "@/lib/activity";
import { badges, currentStreak, dayKey, LEARNED_SCORE, lessons, longestStreak, nextLesson, parseUtc, signUses, type PracticeProgress } from "./progress";
import { createLocalStore } from "@/lib/local-store";

// Favourites, recently viewed signs and practice results, kept in this browser.

const practice = createLocalStore<PracticeProgress>("signbridge.practice", {});
const favourites = createLocalStore<string[]>("signbridge.favourites", []);
const viewed = createLocalStore<string[]>("signbridge.viewed", []);
/** Badges already earned and shown, or null before the first check in this browser. */
export const seenBadges = createLocalStore<string[] | null>("signbridge.badges-seen", null);
const MAX_VIEWED = 12;

export const usePractice = practice.use;
export const useFavourites = favourites.use;
export const useViewed = viewed.use;

export function recordAttempt(id: string, score: number) {
  const p = practice.get();
  const cur = p[id] ?? { best: 0, attempts: 0 };
  practice.set({ ...p, [id]: { best: Math.max(cur.best, score), attempts: cur.attempts + 1 } });
  recordActivity();
}

/** Returns true if the sign is now a favourite. */
export function toggleFavourite(id: string): boolean {
  const f = favourites.get();
  const on = !f.includes(id);
  favourites.set(on ? [id, ...f] : f.filter((x) => x !== id));
  return on;
}

export function recordViewed(id: string) {
  const v = viewed.get();
  if (v[0] !== id) viewed.set([id, ...v.filter((x) => x !== id)].slice(0, MAX_VIEWED));
  recordActivity();
}

// ---- clock ---------------------------------------------------------------------

function subscribeClock(cb: () => void) {
  const id = window.setInterval(cb, 60_000);
  return () => window.clearInterval(id);
}
const clock = () => `${dayKey(new Date())} ${new Date().getHours()}`;

/** Local day and hour, or null while prerendering. */
export function useClock(): { today: string; hour: number } | null {
  const c = useSyncExternalStore(subscribeClock, clock, () => "");
  if (!c) return null;
  const [today, hour] = c.split(" ");
  return { today, hour: Number(hour) };
}

/** Signs with an animation: the ones that can be learned here. */
export const LEARNABLE = SIGN_CLIPS.filter((c) => c.keyframes.length > 0);

/** Everything the dashboard and Learn page show about progress. */
export function useLearning() {
  const history = useResource(() => api.history(2000));
  const progress = usePractice();
  const favs = useFavourites();
  const activity = useActivityDays();
  const now = useClock();
  const today = now?.today ?? null;
  const hour = now?.hour ?? null;
  const rows = history.data?.rows;

  return useMemo(() => {
    const days = new Set(activity);
    for (const r of rows ?? []) {
      const d = parseUtc(r.created_at);
      if (d) days.add(dayKey(d));
    }
    const uses = signUses(rows ?? []);
    const practised = LEARNABLE.filter((c) => progress[c.id]).length;
    const learned = LEARNABLE.filter((c) => (progress[c.id]?.best ?? 0) >= LEARNED_SCORE).length;
    const translations = (rows ?? []).filter((r) => r.predicted_label && r.predicted_label !== "unknown").length;
    const best = longestStreak(days);
    const all = lessons(LEARNABLE, progress);
    return {
      loading: history.loading && !history.data,
      error: history.error,
      today,
      hour,
      days,
      streak: today ? currentStreak(days, today) : 0,
      best,
      rows: rows ?? [],
      translations,
      lessons: all,
      next: nextLesson(all),
      recent: uses,
      popular: [...uses].sort((a, b) => b.count - a.count),
      practised,
      learned,
      total: LEARNABLE.length,
      badges: badges({ practised, learned, streak: best, favourites: favs.length, translations }),
    };
  }, [activity, rows, progress, favs, today, hour, history.loading, history.data, history.error]);
}

export type Learning = ReturnType<typeof useLearning>;
