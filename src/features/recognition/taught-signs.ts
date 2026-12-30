// Signs the user teaches: a few recordings of each, compared with a new
// movement on the device. No training step and nothing is uploaded.
//
// The measure and the limits were chosen on dataset signs that the trained
// model does not know (see docs/DYNAMIC_SIGNS.md).

import { DYN_INPUT, DYN_PER_HAND, DYN_STEPS, type DynamicModel } from "./dynamic-model";

export interface TaughtSign {
  word: string;
  /** One feature vector (dynamicFeatures) per recording. */
  takes: number[][];
}

/** Recordings asked for, and the fewest that can be saved. */
export const TAKES_WANTED = 5;
export const TAKES_MIN = 3;
export const MAX_TAUGHT = 60;
const ID = "taught:";
export const taughtId = (word: string) => ID + word;

/** A match must be at least this close… */
const MAX_DISTANCE = 0.75;
/** …and clearly closer than the next taught sign. */
const MAX_RATIO = 0.9;

type Vec = ArrayLike<number>;

/** The model's first hidden layer, scaled to length 1: what it has learned to look at in a movement. */
export function embed(model: DynamicModel, x: Vec): Float32Array {
  const L = model.layers[0];
  const z = new Float32Array(L.out);
  let n = 0;
  for (let o = 0; o < L.out; o++) {
    let s = L.b[o];
    for (let i = 0; i < L.in; i++) s += L.W[o * L.in + i] * x[i];
    z[o] = s < 0 ? 0.01 * s : s;
    n += z[o] * z[o];
  }
  n = Math.sqrt(n) || 1;
  for (let o = 0; o < z.length; o++) z[o] /= n;
  return z;
}

/** Difference between step i of `a` and step j of `b`: handshape and position of both hands. */
function stepCost(a: Vec, i: number, b: Vec, j: number): number {
  let cost = 0;
  for (let h = 0; h < 2; h++) {
    const o = (i * 2 + h) * DYN_PER_HAND;
    const r = (j * 2 + h) * DYN_PER_HAND;
    if (!a[o] && !b[r]) continue;
    if (a[o] !== b[r]) {
      cost += h ? 0.35 : 0.6; // hand seen in only one of the two
      continue;
    }
    let shape = 0;
    for (let k = 3; k < DYN_PER_HAND; k++) shape += (a[o + k] - b[r + k]) ** 2;
    const place = ((a[o + 1] - b[r + 1]) ** 2 + (a[o + 2] - b[r + 2]) ** 2) / 2;
    cost += Math.min(1, shape / (DYN_PER_HAND - 3) + place);
  }
  return cost;
}

/** Dynamic time warping: compares two movements even when parts were faster or slower. */
function warpDistance(a: Vec, b: Vec): number {
  const T = DYN_STEPS;
  const reach = 3;
  const c = Array.from({ length: T + 1 }, () => new Float64Array(T + 1).fill(1e9));
  c[0][0] = 0;
  for (let i = 1; i <= T; i++)
    for (let j = Math.max(1, i - reach); j <= Math.min(T, i + reach); j++)
      c[i][j] = stepCost(a, i - 1, b, j - 1) + Math.min(c[i - 1][j] + 0.02, c[i][j - 1] + 0.02, c[i - 1][j - 1]);
  return Math.sqrt(c[T][T] / T);
}

export interface TaughtMatch {
  /** The sign, or null when nothing is close enough. */
  word: string | null;
  confidence: number;
}

/** Finds the taught sign closest to a movement. */
export function matchTaught(model: DynamicModel, x: Vec, signs: TaughtSign[]): TaughtMatch {
  if (!signs.length) return { word: null, confidence: 0 };
  const ex = embed(model, x);
  const ranking = signs
    .map((s) => {
      let d = Infinity;
      for (const take of s.takes) {
        if (take.length !== DYN_INPUT) continue; // recorded by another version of the app
        const et = embed(model, take);
        let same = 0;
        for (let i = 0; i < ex.length; i++) same += ex[i] * et[i];
        d = Math.min(d, warpDistance(take, x) + 1 - same);
      }
      return { word: s.word, d };
    })
    .sort((a, b) => a.d - b.d);
  const [top, second] = ranking;
  const ok = top.d < MAX_DISTANCE && (!second || top.d < MAX_RATIO * second.d);
  return { word: ok ? top.word : null, confidence: Math.max(0, Math.min(1, 1 - top.d / 2)) };
}

/** Adds a sign, replacing an earlier one with the same name. */
export function withSign(signs: TaughtSign[], word: string, takes: Vec[]): TaughtSign[] {
  const rounded = takes.map((t) => Array.from(t, (v) => Math.round(v * 1000) / 1000));
  return [{ word, takes: rounded }, ...signs.filter((s) => s.word.toLowerCase() !== word.toLowerCase())].slice(0, MAX_TAUGHT);
}
