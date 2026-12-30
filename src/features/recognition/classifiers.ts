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
// `thumbWeight` says how much the thumb matters for that class: for One–Three
// people often let the thumb drift, so it counts little; for Four vs Five the
// thumb is the only difference, so it counts a lot.
const TEMPLATES: Record<string, { fingers: [Exp, Exp, Exp, Exp]; thumb: ThumbExp; thumbWeight: number }> = {
  one: { fingers: [1, 0, 0, 0], thumb: "folded", thumbWeight: 0.5 },
  two: { fingers: [1, 1, 0, 0], thumb: "folded", thumbWeight: 0.5 },
  three: { fingers: [1, 1, 1, 0], thumb: "folded", thumbWeight: 0.5 },
  four: { fingers: [1, 1, 1, 1], thumb: "folded", thumbWeight: 1.6 },
  five: { fingers: [1, 1, 1, 1], thumb: "out", thumbWeight: 1.6 },
  good: { fingers: [0, 0, 0, 0], thumb: "up", thumbWeight: 1.5 },
};

/** Weighted geometric mean: one clearly wrong digit pulls the score down hard. */
function weightedGeo(values: number[], weights: number[]) {
  let s = 0;
  let w = 0;
  values.forEach((v, i) => {
    s += weights[i] * Math.log(Math.max(v, 1e-4));
    w += weights[i];
  });
  return Math.exp(s / w);
}

function thumbAgreement(h: HandAnalysis, e: ThumbExp) {
  if (e === "out") return Math.max(h.thumb, h.thumbUp * 0.6);
  if (e === "up") return h.thumbUp;
  // folded: a slightly loose thumb is tolerated
  return 1 - Math.max(h.thumb, h.thumbUp) * 0.85;
}

const MIN_MARGIN = 0.1;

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
      return { label: id, score: weightedGeo(agree, [1, 1, 1, 1, t.thumbWeight]) };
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
