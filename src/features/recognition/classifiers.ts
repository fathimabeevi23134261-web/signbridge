import type { HandAnalysis } from "./features";

export interface Prediction {
  label: string | null; // null = declined (below threshold / ambiguous)
  best: string; // best-scoring class, even if declined
  confidence: number; // 0..1
  ranking: { label: string; score: number }[];
}

// ---- Rule baseline -------------------------------------------------------
// Each class is a handshape template: expected state of every digit.
type Exp = 1 | 0;
type ThumbExp = "folded" | "out" | "up";
const TEMPLATES: Record<string, { fingers: [Exp, Exp, Exp, Exp]; thumb: ThumbExp }> = {
  one: { fingers: [1, 0, 0, 0], thumb: "folded" },
  two: { fingers: [1, 1, 0, 0], thumb: "folded" },
  three: { fingers: [1, 1, 1, 0], thumb: "folded" },
  four: { fingers: [1, 1, 1, 1], thumb: "folded" },
  five: { fingers: [1, 1, 1, 1], thumb: "out" },
  good: { fingers: [0, 0, 0, 0], thumb: "up" },
};

function thumbAgreement(h: HandAnalysis, e: ThumbExp) {
  if (e === "out") return h.thumb;
  if (e === "up") return h.thumbUp;
  // folded: a slightly loose thumb is tolerated
  return 1 - Math.max(h.thumb, h.thumbUp) * 0.85;
}

const MIN_MARGIN = 0.12;

function finalise(ranking: { label: string; score: number }[], threshold: number): Prediction {
  ranking.sort((a, b) => b.score - a.score);
  const [top, second] = ranking;
  const margin = top.score - (second?.score ?? 0);
  const accepted = top.score >= threshold && margin >= MIN_MARGIN;
  return { label: accepted ? top.label : null, best: top.label, confidence: top.score, ranking };
}

export function classifyRules(h: HandAnalysis, threshold: number, enabled: string[]): Prediction {
  const ranking = enabled
    .filter((id) => TEMPLATES[id])
    .map((id) => {
      const t = TEMPLATES[id];
      const agree = [...t.fingers.map((e, i) => (e ? h.fingers[i] : 1 - h.fingers[i])), thumbAgreement(h, t.thumb)];
      const geo = Math.exp(agree.reduce((s, v) => s + Math.log(Math.max(v, 1e-4)), 0) / agree.length);
      return { label: id, score: geo };
    });
  return finalise(ranking, threshold);
}

// ---- k-nearest neighbours over recorded samples --------------------------
export interface LabelledVector {
  label: string;
  vector: number[];
  session?: string;
}

const K = 5;
/** Distance beyond which a neighbour is treated as "not similar at all". */
const D_MAX = 2.2;

function euclid(a: number[], b: number[]) {
  // A partial comparison silently made truncated/corrupt samples look valid.
  // Feature vectors are a fixed schema: mismatched dimensions are not comparable.
  if (a.length === 0 || a.length !== b.length) return Number.POSITIVE_INFINITY;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export function classifyKnn(vector: number[], samples: LabelledVector[], threshold: number): Prediction {
  if (samples.length === 0) return { label: null, best: "unknown", confidence: 0, ranking: [] };
  const nearest = samples
    .map((s) => ({ label: s.label, d: euclid(vector, s.vector) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, K);
  const votes = new Map<string, number>();
  for (const n of nearest) {
    // closer neighbours count more; very distant ones count almost nothing
    const w = Math.max(0, 1 - n.d / D_MAX);
    votes.set(n.label, (votes.get(n.label) ?? 0) + w);
  }
  const ranking = [...votes.entries()].map(([label, w]) => ({ label, score: w / nearest.length }));
  if (ranking.length === 0) return { label: null, best: "unknown", confidence: 0, ranking: [] };
  return finalise(ranking, threshold);
}

export const RULE_CLASSES = Object.keys(TEMPLATES);
