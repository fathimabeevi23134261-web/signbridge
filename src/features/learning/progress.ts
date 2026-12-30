import type { HistoryRow } from "@/lib/api-types";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { SIGN_CATEGORIES, type SignCategory, type SignClip } from "@/animation/types";

// Pure learning maths (unit-tested): streaks, sign usage and badges. Every
// number comes from the learner's own activity; nothing is made up or preset.

/** Practice results per sign, as saved by the Learn page. */
export type PracticeProgress = Record<string, { best: number; attempts: number }>;

/** A sign counts as learned once a checked attempt scores this much. */
export const LEARNED_SCORE = 80;

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** SQLite stores UTC without a zone marker. */
export function parseUtc(sqlUtc: string): Date | null {
  const d = new Date(sqlUtc.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? null : d;
}

function shift(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

/** Days in a row up to today. A streak is still alive if only today is missing. */
export function currentStreak(days: ReadonlySet<string>, today: string): number {
  let k = days.has(today) ? today : shift(today, -1);
  let n = 0;
  while (days.has(k)) {
    n++;
    k = shift(k, -1);
  }
  return n;
}

export function longestStreak(days: ReadonlySet<string>): number {
  let best = 0;
  for (const d of days) {
    if (days.has(shift(d, -1))) continue;
    let n = 1;
    while (days.has(shift(d, n))) n++;
    best = Math.max(best, n);
  }
  return best;
}

/** The last seven days, oldest first. */
export function lastWeek(days: ReadonlySet<string>, today: string): { key: string; active: boolean }[] {
  return Array.from({ length: 7 }, (_, i) => shift(today, i - 6)).map((key) => ({ key, active: days.has(key) }));
}

export interface SignUse {
  id: string;
  label: string;
  /** Set when the sign has an animation in this build. */
  clipId?: string;
  count: number;
}

/** Camera classes whose animation has a different id. */
const CLASS_TO_CLIP: Record<string, string> = { one: "num-1", two: "num-2", three: "num-3", four: "num-4", five: "num-5", "i-me": "me" };

function toUse(raw: string): Omit<SignUse, "count"> | null {
  if (!raw || raw === "unknown" || raw === "none") return null;
  if (/^[a-z]$/i.test(raw)) return null; // fingerspelled letters are spelling, not signs
  const slug = raw.toLowerCase().replace(/[\s_]+/g, "-");
  const clipId = CLASS_TO_CLIP[slug] ?? (/^[1-5]$/.test(slug) ? `num-${slug}` : slug);
  const clip = SIGN_CLIP_MAP[clipId];
  if (clip) return { id: clip.id, label: clip.label, clipId: clip.id };
  const words = raw.replace(/_/g, " ");
  // AI readings arrive as glosses in capitals
  return { id: slug, label: words === words.toUpperCase() ? words[0] + words.slice(1).toLowerCase() : words };
}

/** Signs in the history, most recent first, with how often each was used. Rows come newest first. */
export function signUses(rows: HistoryRow[]): SignUse[] {
  const map = new Map<string, SignUse>();
  for (const r of rows) {
    const raws = r.event_type === "text_to_sign" ? (r.predicted_label ?? "").split(" ") : [r.corrected_label ?? r.predicted_label ?? ""];
    for (const raw of raws) {
      const u = toUse(raw);
      if (!u) continue;
      const cur = map.get(u.id);
      if (cur) cur.count++;
      else map.set(u.id, { ...u, count: 1 });
    }
  }
  return [...map.values()];
}

export interface Lesson {
  id: SignCategory;
  signs: SignClip[];
  practised: number;
  learned: number;
  done: boolean;
}

/** One lesson per category that has animated signs, in the order of the categories. */
export function lessons(clips: readonly SignClip[], progress: PracticeProgress): Lesson[] {
  return SIGN_CATEGORIES.map((id) => {
    const signs = clips.filter((c) => c.category === id);
    const learned = signs.filter((c) => (progress[c.id]?.best ?? 0) >= LEARNED_SCORE).length;
    return { id, signs, learned, practised: signs.filter((c) => progress[c.id]).length, done: signs.length > 0 && learned === signs.length };
  }).filter((l) => l.signs.length > 0);
}

/** Where a beginner should go next: a lesson already started, otherwise greetings, otherwise the first unfinished one. */
export function nextLesson(all: Lesson[]): Lesson | null {
  const open = all.filter((l) => !l.done);
  const started = open.filter((l) => l.practised > 0).sort((a, b) => b.learned / b.signs.length - a.learned / a.signs.length)[0];
  return started ?? open.find((l) => l.id === "greeting") ?? open[0] ?? null;
}

/** The next sign to practise in a lesson: the first one after `after` that is not learned yet. */
export function nextSign(lesson: Pick<Lesson, "signs">, progress: PracticeProgress, after?: string): SignClip | null {
  const from = lesson.signs.findIndex((c) => c.id === after) + 1;
  const order = [...lesson.signs.slice(from), ...lesson.signs.slice(0, from)];
  return order.find((c) => c.id !== after && (progress[c.id]?.best ?? 0) < LEARNED_SCORE) ?? null;
}

export interface Badge {
  id: string;
  title: string;
  how: string;
  have: number;
  goal: number;
}

export function badges(s: { practised: number; learned: number; streak: number; favourites: number; translations: number }): Badge[] {
  return [
    { id: "first-sign", title: "First sign", how: "Check one sign on camera", have: s.practised, goal: 1 },
    { id: "explorer", title: "Explorer", how: "Practise 10 different signs", have: s.practised, goal: 10 },
    { id: "clear-hands", title: "Clear hands", how: `Score ${LEARNED_SCORE}% or more on 5 signs`, have: s.learned, goal: 5 },
    { id: "bridge-builder", title: "Bridge builder", how: "Translate 25 times", have: s.translations, goal: 25 },
    { id: "collector", title: "Collector", how: "Save 5 favourite signs", have: s.favourites, goal: 5 },
    { id: "week-streak", title: "Seven days", how: "Keep a 7-day streak", have: s.streak, goal: 7 },
  ];
}
