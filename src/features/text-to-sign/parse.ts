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
