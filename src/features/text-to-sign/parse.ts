import { PHRASES, WORD_ALIASES } from "../vocabulary/data";

// Text -> sign lookup. Greedy longest-match over curated phrases first, then
// single words. Anything else is reported as unsupported: we never substitute
// an unrelated sign.

export type Token =
  | { kind: "sign"; text: string; clipIds: string[]; source: "phrase" | "word" }
  | { kind: "unsupported"; text: string };

export function normalise(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

const phraseIndex = PHRASES.map((p) => ({ words: p.phrase.split(" "), seq: p.sequence, text: p.phrase })).sort(
  (a, b) => b.words.length - a.words.length,
);

export function parseText(text: string): Token[] {
  const words = normalise(text);
  const out: Token[] = [];
  let i = 0;
  while (i < words.length) {
    const phrase = phraseIndex.find((p) => p.words.length > 1 && p.words.every((w, j) => words[i + j] === w));
    if (phrase) {
      out.push({ kind: "sign", text: phrase.text, clipIds: phrase.seq, source: "phrase" });
      i += phrase.words.length;
      continue;
    }
    const w = words[i];
    const single = PHRASES.find((p) => p.phrase === w);
    if (single) out.push({ kind: "sign", text: w, clipIds: single.sequence, source: "phrase" });
    else if (WORD_ALIASES[w]) out.push({ kind: "sign", text: w, clipIds: [WORD_ALIASES[w]], source: "word" });
    else out.push({ kind: "unsupported", text: w });
    i += 1;
  }
  return out;
}

/** One word of the sentence as typed, with the indices of the clips that sign it. */
export interface SentenceWord {
  text: string;
  clips: number[];
}

/**
 * Splits the typed sentence into its original words (case and punctuation
 * kept) and links each to the clips that sign it, so the player can show the
 * whole sentence as a subtitle. `clipCount(token)` says how many playable
 * clips a sign token contributes (clips without an animation are skipped).
 */
export function sentenceWords(text: string, tokens: Token[], clipCount: (t: Extract<Token, { kind: "sign" }>) => number): SentenceWord[] {
  // normalised word index -> clip indices
  const byWord: number[][] = [];
  let clip = 0;
  for (const t of tokens) {
    const n = t.kind === "sign" ? t.text.split(" ").length : 1;
    const ids: number[] = [];
    if (t.kind === "sign") for (let k = clipCount(t); k > 0; k--) ids.push(clip++);
    for (let k = 0; k < n; k++) byWord.push(ids);
  }
  let w = 0;
  return (text.match(/\S+/g) ?? []).map((raw) => {
    const clips = new Set<number>();
    for (let k = normalise(raw).length; k > 0; k--) for (const c of byWord[w++] ?? []) clips.add(c);
    return { text: raw, clips: [...clips] };
  });
}

/** Same, for an AI sequence: a typed word belongs to every sign whose source word(s) contain it. */
export function sentenceWordsFromSigns(text: string, signWords: string[]): SentenceWord[] {
  const sets = signWords.map((s) => new Set(normalise(s)));
  return (text.match(/\S+/g) ?? []).map((raw) => {
    const norm = normalise(raw);
    const clips = sets.flatMap((set, i) => (norm.some((n) => set.has(n)) ? [i] : []));
    return { text: raw, clips };
  });
}
