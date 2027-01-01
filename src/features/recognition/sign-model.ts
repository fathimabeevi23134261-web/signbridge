// On-device recognition of 100 ISL words and 100 ISL sentences.
//
// Two small neural networks (words and sentences are separate, so each is only
// compared with its own list) trained by scripts/train-signs.mjs on hand and
// body positions from public ISL videos (docs/SIGN_MODEL.md). A finished
// movement is turned into a fixed-size vector and classified in about a millisecond.
//
// This file is also imported by the training script (Node strips the types),
// so it must stay self-contained: type-only imports, no "@/" paths.

import type { Prediction } from "./classifiers";
import type { DynFrame, DynHand, DynPoint } from "./dynamic-model";

export interface SignFrame extends DynFrame {
  /** Nose, left shoulder, right shoulder (as MediaPipe Pose names them), when the body was read on this frame. */
  body?: DynPoint[] | null;
}

export type SignSet = "words" | "sentences";

export interface SignModel {
  format: "signbridge-sign-net-v1";
  set: SignSet;
  classes: string[];
  steps: number;
  /** Several networks trained from different starts: their answers are averaged. */
  nets: { in: number; out: number; W: ArrayLike<number>; b: ArrayLike<number> }[][];
  /** Smallest probability at which a sign is written, and the smallest lead over the next one. */
  threshold: number;
  margin: number;
  /** Probability needed to write at the first short pause. */
  early: number;
  heldOut?: { top1: number; top3: number; written: number; wrong: number };
}

/** "No sign": other movements, fidgeting, half-finished signs. */
export const SIGN_NONE = "__none__";
const SHAPE_POINTS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20];
/** Per hand: present, place in the segment (2), place on the body (2), speed (2), handshape. */
export const PER_HAND = 7 + SHAPE_POINTS.length * 2;
export const signInputs = (steps: number) => steps * 2 * PER_HAND + 2;

const wristGap = (a: DynPoint, b: DynPoint, aspect: number) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
const handSize = (lm: DynPoint[], aspect: number) => Math.max(wristGap(lm[0], lm[9], aspect), wristGap(lm[0], lm[5], aspect), wristGap(lm[0], lm[17], aspect), 1.25 * wristGap(lm[5], lm[17], aspect));

/** Follows each hand by where it was, because the tracker's Left and Right labels swap now and then. */
function follow(frames: SignFrame[]): (DynPoint[] | null)[][] {
  const tracks: (DynPoint[] | null)[][] = [frames.map(() => null), frames.map(() => null)];
  const last: (DynPoint | null)[] = [null, null];
  const seen = [-1e9, -1e9];
  const cost = (h: DynHand, k: number, f: SignFrame) => {
    const p = last[k];
    const label = (h.handedness === "Left" ? 1 : 0) === k ? 0 : 0.12;
    return p && f.t - seen[k] < 600 ? wristGap(h.landmarks[0], p, f.aspect) + label * 0.5 : 0.2 + label;
  };
  frames.forEach((f, i) => {
    const hs = f.hands.slice(0, 2);
    if (!hs.length) return;
    let order: number[];
    if (hs.length === 1) order = [cost(hs[0], 0, f) <= cost(hs[0], 1, f) ? 0 : 1];
    else order = cost(hs[0], 0, f) + cost(hs[1], 1, f) <= cost(hs[0], 1, f) + cost(hs[1], 0, f) ? [0, 1] : [1, 0];
    hs.forEach((h, n) => {
      const k = order[n];
      tracks[k][i] = h.landmarks;
      last[k] = h.landmarks[0];
      seen[k] = f.t;
    });
  });
  return tracks;
}

const FILL_GAP_MS = 400;
function fillGaps(track: (DynPoint[] | null)[], frames: SignFrame[]) {
  let last = -1;
  for (let i = 0; i < track.length; i++) {
    const to = track[i];
    if (!to) continue;
    if (last >= 0 && i - last > 1 && frames[i].t - frames[last].t <= FILL_GAP_MS) {
      const from = track[last]!;
      for (let k = last + 1; k < i; k++) {
        const u = (k - last) / (i - last);
        track[k] = from.map((p, n) => ({ x: p.x * (1 - u) + to[n].x * u, y: p.y * (1 - u) + to[n].y * u }));
      }
    }
    last = i;
  }
}

const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];

/** Hands lower than this many shoulder widths under the shoulders are at rest. */
const REST_BELOW = 1.2;
/** The body hardly moves during a sign: one steady estimate for the whole segment. */
function bodyOf(segment: SignFrame[]): { cx: number; cy: number; w: number } | null {
  const bodies = segment.filter((f) => f.body?.length === 3);
  if (!bodies.length) return null;
  const cx = median(bodies.map((f) => ((f.body![1].x + f.body![2].x) / 2 - 0.5) * f.aspect));
  const cy = median(bodies.map((f) => (f.body![1].y + f.body![2].y) / 2 - 0.5));
  const w = median(bodies.map((f) => Math.max(wristGap(f.body![1], f.body![2], f.aspect), 0.75 * Math.abs((f.body![1].y + f.body![2].y) / 2 - f.body![0].y))));
  return w > 0.03 ? { cx, cy, w } : null;
}

/**
 * Turns a movement into the model input. As in dynamic-model.ts, the hand that
 * moves most is always drawn as a right hand and time follows both the clock and
 * the distance moved. New here: where the hands are on the body (chin, chest…),
 * measured from the shoulders in shoulder widths.
 */
export function signFeatures(all: SignFrame[], steps: number): Float32Array {
  const v = new Float32Array(signInputs(steps));

  const body = bodyOf(all);
  // a hand resting in the lap is not part of the sign
  const segment = body ? all.map((f) => ({ ...f, hands: f.hands.filter((h) => ((h.landmarks[0].y + h.landmarks[9].y) / 2 - 0.5 - body.cy) / body.w < REST_BELOW) })) : all;
  let a = 0;
  let b = segment.length - 1;
  while (a <= b && !segment[a].hands.length) a++;
  while (b >= a && !segment[b].hands.length) b--;
  const frames = segment.slice(a, b + 1);
  if (!frames.length) return v;

  const tracks = follow(frames);
  for (const t of tracks) fillGaps(t, frames);
  const aspect = frames[0].aspect;
  const path = (t: (DynPoint[] | null)[]) => {
    let d = 0;
    for (let i = 1; i < t.length; i++) if (t[i] && t[i - 1]) d += wristGap(t[i]![0], t[i - 1]![0], aspect);
    return d;
  };
  const flip = path(tracks[1]) > 1.3 * path(tracks[0]);
  if (flip) tracks.reverse();
  const sx = flip ? -1 : 1;

  let cx = 0;
  let cy = 0;
  let n = 0;
  const sizes: number[] = [];
  for (const t of tracks)
    for (const lm of t) {
      if (!lm) continue;
      cx += (lm[0].x - 0.5) * aspect;
      cy += lm[0].y - 0.5;
      n++;
      sizes.push(handSize(lm, aspect));
    }
  cx /= n || 1;
  cy /= n || 1;
  const scale = median(sizes) || 0.1;

  const moved = [0];
  for (let i = 1; i < frames.length; i++) {
    let d = 0;
    for (const t of tracks) if (t[i] && t[i - 1]) d += wristGap(t[i]![0], t[i - 1]![0], aspect);
    moved.push(moved[i - 1] + d);
  }
  const total = moved[moved.length - 1] || 1;
  const t0 = frames[0].t;
  const span = frames[frames.length - 1].t - t0 || 1;
  const progress = frames.map((f, i) => 0.5 * (moved[i] / total) + 0.5 * ((f.t - t0) / span));

  let j = 0;
  const prev: (DynPoint | null)[] = [null, null];
  for (let s = 0; s < steps; s++) {
    const at = s / (steps - 1);
    while (j + 1 < frames.length && Math.abs(progress[j + 1] - at) <= Math.abs(progress[j] - at)) j++;
    for (let k = 0; k < 2; k++) {
      const lm = tracks[k][j];
      if (!lm) {
        prev[k] = null;
        continue;
      }
      const o = (s * 2 + k) * PER_HAND;
      const w = lm[0];
      const x = (w.x - 0.5) * aspect;
      const y = w.y - 0.5;
      v[o] = 1;
      v[o + 1] = ((sx * (x - cx)) / scale) * 0.5;
      v[o + 2] = ((y - cy) / scale) * 0.5;
      if (body) {
        // middle of the palm, not the wrist: that is what touches the chin or chest
        const px = ((lm[0].x + lm[9].x) / 2 - 0.5) * aspect;
        const py = (lm[0].y + lm[9].y) / 2 - 0.5;
        v[o + 3] = (sx * (px - body.cx)) / body.w;
        v[o + 4] = (py - body.cy) / body.w;
      }
      const p = prev[k];
      if (p) {
        v[o + 5] = ((sx * (w.x - p.x) * aspect) / scale) * 0.7;
        v[o + 6] = ((w.y - p.y) / scale) * 0.7;
      }
      prev[k] = w;
      const size = Math.max(handSize(lm, aspect), 0.7 * scale);
      SHAPE_POINTS.forEach((pt, i) => {
        v[o + 7 + 2 * i] = (sx * (lm[pt].x - w.x) * aspect) / size;
        v[o + 8 + 2 * i] = (lm[pt].y - w.y) / size;
      });
    }
  }
  v[v.length - 2] = body ? 1 : 0;
  v[v.length - 1] = Math.min(2, span / 3000);
  return v;
}

function run(net: SignModel["nets"][number], x: ArrayLike<number>): Float32Array {
  let a = x;
  net.forEach((L, li) => {
    const z = new Float32Array(L.out);
    for (let o = 0; o < L.out; o++) {
      let s = L.b[o];
      const row = o * L.in;
      for (let i = 0; i < L.in; i++) s += L.W[row + i] * a[i];
      z[o] = li < net.length - 1 && s < 0 ? 0.01 * s : s;
    }
    a = z;
  });
  const z = a as Float32Array;
  let mx = -Infinity;
  for (const q of z) mx = Math.max(mx, q);
  let sum = 0;
  for (let i = 0; i < z.length; i++) sum += z[i] = Math.exp(z[i] - mx);
  for (let i = 0; i < z.length; i++) z[i] /= sum;
  return z;
}

export function signProbabilities(model: Pick<SignModel, "nets">, x: ArrayLike<number>): Float32Array {
  const p = run(model.nets[0], x);
  for (const net of model.nets.slice(1)) run(net, x).forEach((q, i) => (p[i] += q));
  return p.map((q) => q / model.nets.length);
}

/** Classifies one movement. `label` is null when unsure or when it looks like no known sign. */
export function classifySign(model: SignModel, segment: SignFrame[], threshold = model.threshold): Prediction {
  const p = signProbabilities(model, signFeatures(segment, model.steps));
  const ranking = model.classes.map((label, i) => ({ label, score: p[i] })).sort((a, b) => b.score - a.score);
  const [top, second] = ranking;
  const accepted = top.label !== SIGN_NONE && top.score >= threshold && top.score - second.score >= model.margin;
  return { label: accepted ? top.label : null, best: top.label, confidence: top.score, ranking: ranking.slice(0, 5) };
}
