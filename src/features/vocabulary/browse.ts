import { SIGN_CATEGORIES } from "@/animation/types";
import type { SignAnimationRow } from "@/lib/api-types";

// Pure browsing logic for the Vocabulary page (unit-tested).

export type Availability = "all" | "animated" | "camera" | "unsupported";
export type ReviewFilter = "all" | "verified" | "unverified";
export type SortOrder = "category" | "az";

export interface BrowseFilters {
  query: string;
  category: string; // "all" or a category id
  availability: Availability;
  review: ReviewFilter;
  letter: string | null; // "A".."Z" or null
  sort: SortOrder;
}

export const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

/** First A–Z letter of an entry's label, used by the browsing index. */
export function initialLetter(label: string): string | null {
  const m = label.toUpperCase().match(/[A-Z]/);
  return m ? m[0] : null;
}

/** An entry counts as animated only if the database says so AND the clip exists in this build. */
export const isAnimated = (s: SignAnimationRow, hasClip: (id: string) => boolean) => !!s.animation_supported && hasClip(s.id);

export function filterEntries(entries: SignAnimationRow[], f: BrowseFilters, hasClip: (id: string) => boolean): SignAnimationRow[] {
  const q = f.query.trim().toLowerCase();
  const out = entries.filter((s) => {
    const animated = isAnimated(s, hasClip);
    if (f.category !== "all" && s.category !== f.category) return false;
    if (f.availability === "animated" && !animated) return false;
    if (f.availability === "camera" && !s.recognition_supported) return false;
    if (f.availability === "unsupported" && animated) return false;
    // review status only applies to entries that have an animation to review
    if (f.review !== "all" && (!animated || s.validation_status !== f.review)) return false;
    if (f.letter && initialLetter(s.label) !== f.letter) return false;
    if (q && !(s.label.toLowerCase().includes(q) || s.gloss.toLowerCase().includes(q) || s.id.includes(q))) return false;
    return true;
  });
  const catIndex = (c: string) => {
    const i = (SIGN_CATEGORIES as readonly string[]).indexOf(c);
    return i === -1 ? 99 : i;
  };
  return out.sort((a, b) => {
    if (f.sort === "az") return a.label.localeCompare(b.label);
    // animated entries first, then unsupported ones; each group by category (stable within)
    return Number(isAnimated(b, hasClip)) - Number(isAnimated(a, hasClip)) || catIndex(a.category) - catIndex(b.category);
  });
}

export interface LetterBucket {
  letter: string;
  total: number;
  animated: number;
}

/** Entries per first letter. A letter with entries but no animations must not look "available". */
export function letterIndex(entries: SignAnimationRow[], hasClip: (id: string) => boolean): LetterBucket[] {
  return LETTERS.map((letter) => {
    const inLetter = entries.filter((s) => initialLetter(s.label) === letter);
    return { letter, total: inLetter.length, animated: inLetter.filter((s) => isAnimated(s, hasClip)).length };
  });
}
