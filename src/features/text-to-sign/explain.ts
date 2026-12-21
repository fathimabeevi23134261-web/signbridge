import type { SignAnimationRow } from "@/lib/api-types";

// Explains why a typed word was skipped, using the vocabulary records in
// SQLite. It never suggests a replacement sign.

export type SkipReason =
  | { kind: "awaiting-reference"; label: string; note: string }
  | { kind: "retired"; label: string; note: string }
  | { kind: "not-in-vocabulary" };

/**
 * Builds a lookup from typed words to unsupported entries. Alphabet entries
 * are excluded on purpose: a typed "a" or "i" is a word, not a request to
 * fingerspell, and fingerspelling is disabled.
 */
export function buildSkipLookup(rows: SignAnimationRow[]): Map<string, SignAnimationRow> {
  const map = new Map<string, SignAnimationRow>();
  for (const r of rows) {
    if (r.animation_supported || r.category === "alphabet") continue;
    map.set(r.id.toLowerCase(), r);
    map.set(r.label.toLowerCase(), r);
    const digit = r.id.match(/^num-(\d)$/);
    if (digit) map.set(digit[1], r);
  }
  return map;
}

export function explainSkipped(word: string, lookup: Map<string, SignAnimationRow>): SkipReason {
  const r = lookup.get(word.toLowerCase());
  if (!r) return { kind: "not-in-vocabulary" };
  return r.unsupported_reason === "retired" ? { kind: "retired", label: r.label, note: r.description } : { kind: "awaiting-reference", label: r.label, note: r.description };
}
