import { classifyKnn, classifyRules, type LabelledVector } from "./classifiers";
import type { HandAnalysis } from "./features";

// Evaluation helpers: per-class precision / recall / F1 and a confusion matrix.
// "unknown" is the recogniser declining to answer; "none" means the person
// was not showing a supported sign.

export interface Pair {
  actual: string;
  predicted: string;
}

export interface ClassMetric {
  label: string;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  support: number;
}

export interface Report {
  n: number;
  accuracy: number | null;
  macroF1: number | null;
  perClass: ClassMetric[];
  rows: string[]; // actual labels
  cols: string[]; // predicted labels
  matrix: number[][];
}

export function buildReport(pairs: Pair[], classes: string[]): Report {
  const rows = [...classes, ...(pairs.some((p) => !classes.includes(p.actual)) ? ["none"] : [])];
  const cols = [...classes, "unknown"];
  const matrix = rows.map(() => cols.map(() => 0));
  for (const p of pairs) {
    const r = rows.indexOf(classes.includes(p.actual) ? p.actual : "none");
    const c = cols.indexOf(classes.includes(p.predicted) ? p.predicted : "unknown");
    matrix[r][c] += 1;
  }
  const perClass = classes.map((label) => {
    const tp = pairs.filter((p) => p.actual === label && p.predicted === label).length;
    const predicted = pairs.filter((p) => p.predicted === label).length;
    const support = pairs.filter((p) => p.actual === label).length;
    const precision = predicted ? tp / predicted : null;
    const recall = support ? tp / support : null;
    const f1 = precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : precision !== null && recall !== null ? 0 : null;
    return { label, precision, recall, f1, support };
  });
  const scored = perClass.filter((c) => c.f1 !== null);
  // "none" rows count as correct when the recogniser declined (unknown)
  const correct = pairs.filter((p) => p.actual === p.predicted || (!classes.includes(p.actual) && !classes.includes(p.predicted))).length;
  return {
    n: pairs.length,
    accuracy: pairs.length ? correct / pairs.length : null,
    macroF1: scored.length ? scored.reduce((s, c) => s + (c.f1 ?? 0), 0) / scored.length : null,
    perClass,
    rows,
    cols,
    matrix,
  };
}

/** Rebuild the rule-classifier inputs from a stored feature vector. */
export function analysisFromVector(v: number[]): HandAnalysis {
  return { fingers: [v[40] / 2, v[41] / 2, v[42] / 2, v[43] / 2], thumb: v[44] / 2, thumbUp: v[45] / 2, vector: v };
}

export function evaluateRules(samples: LabelledVector[], classes: string[], threshold: number): Pair[] {
  return samples.map((s) => ({ actual: s.label, predicted: classifyRules(analysisFromVector(s.vector), threshold, classes).label ?? "unknown" }));
}

/** Leave-one-recording-session-out: a session is never tested on itself. */
export function evaluateKnnBySession(samples: LabelledVector[], threshold: number): Pair[] {
  const sessions = [...new Set(samples.map((s) => s.session ?? ""))];
  const out: Pair[] = [];
  for (const sess of sessions) {
    const train = samples.filter((s) => s.session !== sess);
    if (train.length === 0) continue;
    for (const t of samples.filter((s) => s.session === sess)) {
      out.push({ actual: t.label, predicted: classifyKnn(t.vector, train, threshold).label ?? "unknown" });
    }
  }
  return out;
}
