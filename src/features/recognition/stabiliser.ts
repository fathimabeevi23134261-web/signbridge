import type { Prediction } from "./classifiers";

export type StableState =
  | { kind: "no-hand" }
  | { kind: "settling" }
  | { kind: "recognised"; label: string; confidence: number }
  | { kind: "not-recognised"; closest: string; confidence: number };

/** Averaged winner must lead the runner-up by at least this much. */
const SOFT_MARGIN = 0.08;
/** This many accepted frames in a row with the same sign are enough (about 0.15 s at 25 fps). */
const FAST_FRAMES = 4;

// Decides over a short window of frames so a single noisy frame never flips
// the displayed result. Three ways to be recognised:
//  - fast path: the last FAST_FRAMES frames were all accepted as the same sign,
//    so a clear sign shows at once instead of waiting for a full window
//  - hard vote: `agree` of the last `size` frames were individually accepted
//  - soft vote: averaging every class score over the window gives a clear
//    winner above the threshold. This keeps a steady sign recognised even when
//    some single frames fall just short (motion blur, a twitching thumb).
export class Stabiliser {
  private window: (Prediction | null)[] = [];
  private readonly size: number;
  private readonly agree: number;
  private threshold: number;
  constructor(size = 10, agree = 7, threshold = 0.7) {
    this.size = size;
    this.agree = agree;
    this.threshold = threshold;
  }

  setThreshold(t: number) {
    this.threshold = t;
  }

  reset() {
    this.window = [];
  }

  push(p: Prediction | null): StableState {
    this.window.push(p);
    if (this.window.length > this.size) this.window.shift();
    // fast path
    const run = this.window.slice(-FAST_FRAMES);
    const label = p?.label;
    if (label && run.length === FAST_FRAMES && run.every((x) => x?.label === label)) {
      return { kind: "recognised", label, confidence: run.reduce((sum, x) => sum + x!.confidence, 0) / FAST_FRAMES };
    }

    const present = this.window.filter((x): x is Prediction => x !== null);
    if (present.length < Math.ceil(this.size / 2)) return { kind: "no-hand" };
    if (this.window.length < this.size) return { kind: "settling" };

    // hard vote
    const counts = new Map<string, { n: number; conf: number }>();
    for (const x of present) {
      if (!x.label) continue;
      const c = counts.get(x.label) ?? { n: 0, conf: 0 };
      c.n += 1;
      c.conf += x.confidence;
      counts.set(x.label, c);
    }
    const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    if (top && top[1].n >= this.agree) return { kind: "recognised", label: top[0], confidence: top[1].conf / top[1].n };

    // soft vote: mean score per class across frames with a hand
    const sums = new Map<string, number>();
    for (const x of present) {
      const ranking = x.ranking.length ? x.ranking : [{ label: x.best, score: x.confidence }];
      for (const r of ranking) sums.set(r.label, (sums.get(r.label) ?? 0) + r.score);
    }
    const avg = [...sums.entries()].map(([label, s]) => ({ label, score: s / present.length })).sort((a, b) => b.score - a.score);
    const [first, second] = avg;
    if (first && present.length >= this.agree && first.score >= this.threshold && first.score - (second?.score ?? 0) >= SOFT_MARGIN) {
      return { kind: "recognised", label: first.label, confidence: first.score };
    }

    const last = present[present.length - 1];
    return { kind: "not-recognised", closest: first?.label ?? last.best, confidence: first?.score ?? last.confidence };
  }
}
