// Trained ISL fingerspelling + number classifier (A–Z, 1–9).
//
// A small neural network (MLP) trained by scripts/train-isl.mjs on ~60k
// MediaPipe hand-keypoint samples from the Kaggle "Indian Sign Language (ISL)"
// image dataset. It runs entirely in the browser; weights are served from
// public/models/isl-mlp.json.

import type { Prediction } from "./classifiers";
import type { Pt3 } from "./features";

export interface IslModel {
  format: "signbridge-isl-mlp-v1";
  classes: string[];
  validationAccuracy: number;
  validationAccuracyAugmented?: number;
  perClassRecall?: Record<string, number>;
  layers: { in: number; out: number; W: number[]; b: number[] }[];
}

export const ISL_MODEL_URL = "/models/isl-mlp.json";
export const ISL_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
export const ISL_DIGITS = "123456789".split("");

/** "A" -> "Letter A", "3" -> "Number 3". */
export function islLabel(id: string): string {
  return /^\d$/.test(id) ? `Number ${id}` : `Letter ${id}`;
}

/**
 * Same representation as the training data: 21 (x, y) points relative to the
 * wrist, in pixel-proportional units, mirrored like a selfie image, divided by
 * the largest absolute value.
 */
export function islFeatures(landmarks: Pt3[], aspect: number): Float32Array {
  const v = new Float32Array(42);
  const x0 = landmarks[0].x;
  const y0 = landmarks[0].y;
  let m = 0;
  for (let i = 0; i < 21; i++) {
    const dx = -(landmarks[i].x - x0) * aspect;
    const dy = landmarks[i].y - y0;
    v[2 * i] = dx;
    v[2 * i + 1] = dy;
    m = Math.max(m, Math.abs(dx), Math.abs(dy));
  }
  if (m > 0) for (let i = 0; i < 42; i++) v[i] /= m;
  return v;
}

/** Class probabilities (softmax) for one feature vector. */
export function islProbabilities(model: IslModel, x: Float32Array): Float32Array {
  let a: Float32Array = x;
  model.layers.forEach((L, li) => {
    const z = new Float32Array(L.out);
    for (let o = 0; o < L.out; o++) {
      let s = L.b[o];
      const row = o * L.in;
      for (let i = 0; i < L.in; i++) s += L.W[row + i] * a[i];
      z[o] = li < model.layers.length - 1 && s < 0 ? 0.01 * s : s;
    }
    a = z;
  });
  let mx = -Infinity;
  for (const v of a) mx = Math.max(mx, v);
  let sum = 0;
  const p = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) sum += p[i] = Math.exp(a[i] - mx);
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return p;
}

const MIN_MARGIN = 0.15;

/** Degrees from pointing straight up beyond which a hand is hanging down. */
const HANGING_DEG = 140;

/**
 * True when the hand hangs down from the wrist, as when the arms rest at the
 * sides. The letter model was never trained on resting hands and reads them
 * as a confident F or G.
 */
export function isHanging(landmarks: { x: number; y: number }[], aspect: number): boolean {
  const dx = (landmarks[9].x - landmarks[0].x) * aspect;
  const up = landmarks[0].y - landmarks[9].y;
  return Math.abs(Math.atan2(dx, up)) > (HANGING_DEG * Math.PI) / 180;
}

/**
 * Classifies the hands in one frame. Two-handed ISL letters were trained one
 * hand per sample, so each class takes the best score from any visible hand
 * (an idle second hand therefore cannot drag a one-handed sign down).
 * Returns null, as with no hand in view, when every visible hand is at rest.
 */
export function classifyIsl(model: IslModel, hands: { landmarks: Pt3[] }[], aspect: number, threshold: number): Prediction | null {
  if (hands.every((h) => isHanging(h.landmarks, aspect))) return null;
  const scores = new Float32Array(model.classes.length);
  for (const h of hands) {
    const p = islProbabilities(model, islFeatures(h.landmarks, aspect));
    for (let i = 0; i < p.length; i++) scores[i] = Math.max(scores[i], p[i]);
  }
  const ranking = model.classes.map((label, i) => ({ label, score: scores[i] })).sort((a, b) => b.score - a.score);
  const [top, second] = ranking;
  const accepted = top.score >= threshold && top.score - (second?.score ?? 0) >= MIN_MARGIN;
  return { label: accepted ? top.label : null, best: top.label, confidence: top.score, ranking: ranking.slice(0, 8) };
}

let pending: Promise<IslModel> | null = null;

/** Loads the trained weights once (≈200 KB). */
export function loadIslModel(): Promise<IslModel> {
  pending ??= fetch(ISL_MODEL_URL, { cache: "force-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(`ISL model not found (${r.status})`);
      return r.json() as Promise<IslModel>;
    })
    .then((m) => {
      if (m.format !== "signbridge-isl-mlp-v1" || !m.layers?.length) throw new Error("Unrecognised ISL model file");
      return m;
    })
    .catch((e) => {
      pending = null;
      throw e;
    });
  return pending;
}

/**
 * How much the hands moved since the previous frame: mean landmark
 * displacement divided by hand size (wrist to middle knuckle). Hands are
 * matched by nearest wrist, because MediaPipe may swap their order. Fingerspelled
 * letters are held still; word signs and transitions between signs move.
 */
export function handMotion(prev: { landmarks: { x: number; y: number }[] }[], curr: { landmarks: { x: number; y: number }[] }[], aspect: number): number {
  if (!prev.length || !curr.length) return 0;
  let worst = 0;
  for (const h of curr) {
    const c = h.landmarks;
    let best: { x: number; y: number }[] | null = null;
    let bestD = Infinity;
    for (const q of prev) {
      const d = Math.hypot((q.landmarks[0].x - c[0].x) * aspect, q.landmarks[0].y - c[0].y);
      if (d < bestD) {
        bestD = d;
        best = q.landmarks;
      }
    }
    if (!best) continue;
    const scale = Math.hypot((c[9].x - c[0].x) * aspect, c[9].y - c[0].y) || 1;
    let sum = 0;
    for (let i = 0; i < 21; i++) sum += Math.hypot((c[i].x - best[i].x) * aspect, c[i].y - best[i].y);
    worst = Math.max(worst, sum / 21 / scale);
  }
  return worst;
}

/** Movement is measured over this long, not between two neighbouring frames. */
const SPEED_WINDOW_MS = 200;
const SPEED_SMOOTHING_S = 0.05;

/**
 * Hand speed in hand sizes per second. Neighbouring frames are too close
 * together to compare: the tracker's small jitter, divided by a short frame
 * time, made a still hand look like a moving one at 25 frames per second, so
 * the end of a sign was never noticed. Comparing with the hand
 * SPEED_WINDOW_MS ago gives the same speed at any camera frame rate.
 */
export class HandSpeed {
  private past: { t: number; hands: { landmarks: { x: number; y: number }[] }[] }[] = [];
  private lastT = 0;
  value = 0;

  reset() {
    this.past = [];
    this.value = 0;
  }

  /** `t` in milliseconds. */
  push(t: number, hands: { landmarks: { x: number; y: number }[] }[], aspect: number): number {
    if (!hands.length) {
      this.reset();
      return 0;
    }
    const dt = this.past.length ? (t - this.lastT) / 1000 : 0;
    this.lastT = t;
    this.past.push({ t, hands });
    while (this.past.length > 2 && t - this.past[1].t >= SPEED_WINDOW_MS) this.past.shift();
    const from = this.past[0];
    if (t <= from.t) return this.value;
    const speed = handMotion(from.hands, hands, aspect) / ((t - from.t) / 1000);
    this.value += (1 - Math.exp(-dt / SPEED_SMOOTHING_S)) * (speed - this.value);
    return this.value;
  }
}
