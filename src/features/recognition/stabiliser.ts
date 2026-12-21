import type { Prediction } from "./classifiers";

export type StableState =
  | { kind: "no-hand" }
  | { kind: "settling" }
  | { kind: "recognised"; label: string; confidence: number }
  | { kind: "not-recognised"; closest: string; confidence: number };

// Majority vote over a short window of frames so a single noisy frame never
// flips the displayed result.
export class Stabiliser {
  private window: (Prediction | null)[] = [];
  private readonly size: number;
  private readonly agree: number;
  constructor(size = 10, agree = 7) {
    this.size = size;
    this.agree = agree;
  }

  reset() {
    this.window = [];
  }

  push(p: Prediction | null): StableState {
    this.window.push(p);
    if (this.window.length > this.size) this.window.shift();
    const present = this.window.filter((x): x is Prediction => x !== null);
    if (present.length < Math.ceil(this.size / 2)) return { kind: "no-hand" };
    if (this.window.length < this.size) return { kind: "settling" };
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
    const last = present[present.length - 1];
    return { kind: "not-recognised", closest: last.best, confidence: last.confidence };
  }
}
