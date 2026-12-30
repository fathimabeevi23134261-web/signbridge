// On-device recognition of moving (dynamic) ISL signs.
//
// A small neural network (MLP) trained by scripts/train-dynamic.mjs on hand
// landmark sequences from two datasets of Indian Sign Language videos (IDSLD and
// INCLUDE, see docs/DYNAMIC_SIGNS.md). The app cuts the camera stream into segments (from
// when the hands start moving until they rest or leave), and this module turns
// a segment into a fixed-size vector and classifies it.
//
// This file is also imported by the training script (Node strips the types),
// so it must stay self-contained: type-only imports, no "@/" paths.

import type { Prediction } from "./classifiers";

export interface DynPoint {
  x: number;
  y: number;
}
export interface DynHand {
  landmarks: DynPoint[];
  handedness: "Left" | "Right";
}
export interface DynFrame {
  /** Milliseconds; only the order and spacing matter. */
  t: number;
  hands: DynHand[];
  /** Video width / height. */
  aspect: number;
}

export interface DynamicModel {
  format: "signbridge-dynamic-mlp-v2";
  classes: string[];
  /** Display names, e.g. "What_is_your_name" -> "What is your name". */
  labels: Record<string, string>;
  steps: number;
  leaveOneSignerOutAccuracy?: number;
  perClassRecall?: Record<string, number>;
  layers: { in: number; out: number; W: number[]; b: number[] }[];
}

/** Time steps every segment is resampled to. */
export const DYN_STEPS = 12;
/** Key points used for the handshape (wrist is the origin, so it is left out). */
const SHAPE_POINTS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20];
/** Per hand slot and step: present, position in the segment (2), shape. */
export const DYN_PER_HAND = 3 + SHAPE_POINTS.length * 2;
export const DYN_INPUT = DYN_STEPS * 2 * DYN_PER_HAND;
/** The "no sign" class: still hands, fidgeting, half-finished movements. */
export const DYN_NONE = "__none__";

/** Browsers cache the model. Raise the version when the features or the model change. */
export const DYNAMIC_MODEL_URL = "/models/isl-dynamic.json?v=3";

/**
 * Palm size, as the largest of several palm distances. One distance alone (such
 * as wrist to middle knuckle) shrinks to almost nothing when the hand points at
 * the camera, which made the measured shape explode.
 */
function handSize(h: DynHand, aspect: number): number {
  const d = (i: number, j: number) => Math.hypot((h.landmarks[i].x - h.landmarks[j].x) * aspect, h.landmarks[i].y - h.landmarks[j].y);
  return Math.max(d(0, 9), d(0, 5), d(0, 17), 1.25 * d(5, 17));
}

/** A hand never counts as smaller than this share of the segment's typical hand size. */
const MIN_SIZE_SHARE = 0.7;

/** Slot 0 = the hand MediaPipe calls "Right", slot 1 = "Left"; two of a kind are ordered by x. */
function slots(hands: DynHand[]): (DynHand | null)[] {
  const out: (DynHand | null)[] = [null, null];
  const sorted = [...hands].slice(0, 2).sort((a, b) => b.landmarks[0].x - a.landmarks[0].x);
  for (const h of sorted) {
    const want = h.handedness === "Left" ? 1 : 0;
    if (!out[want]) out[want] = h;
    else if (!out[1 - want]) out[1 - want] = h;
  }
  return out;
}

/** Keeps the frames from the first to the last one with a hand. */
export function trimSegment(frames: DynFrame[]): DynFrame[] {
  let a = 0;
  let b = frames.length - 1;
  while (a <= b && !frames[a].hands.length) a++;
  while (b >= a && !frames[b].hands.length) b--;
  return frames.slice(a, b + 1);
}

/**
 * Turns a segment into the model input. Wrist positions are aspect-corrected
 * and measured from the segment's own centre in hand sizes, so they describe
 * how the hands move whatever the camera distance or framing (the training
 * videos are portrait phone clips, webcams are landscape, so positions in the
 * camera frame are not used). Handshapes are wrist-relative, in hand sizes.
 */
export function dynamicFeatures(segment: DynFrame[], steps = DYN_STEPS): Float32Array {
  const v = new Float32Array(steps * 2 * DYN_PER_HAND);
  const frames = trimSegment(segment);
  if (!frames.length) return v;
  // segment centre and typical hand size
  let cx = 0;
  let cy = 0;
  let n = 0;
  const sizes: number[] = [];
  for (const f of frames)
    for (const h of f.hands) {
      cx += (h.landmarks[0].x - 0.5) * f.aspect;
      cy += h.landmarks[0].y - 0.5;
      n++;
      sizes.push(handSize(h, f.aspect));
    }
  cx /= n;
  cy /= n;
  sizes.sort((a, b) => a - b);
  const scale = sizes[Math.floor(sizes.length / 2)] || 0.1;

  const t0 = frames[0].t;
  const span = frames[frames.length - 1].t - t0;
  let j = 0;
  for (let s = 0; s < steps; s++) {
    // nearest frame to an evenly spaced time
    const t = t0 + (steps === 1 ? 0 : (span * s) / (steps - 1));
    while (j + 1 < frames.length && Math.abs(frames[j + 1].t - t) <= Math.abs(frames[j].t - t)) j++;
    const f = frames[j];
    const sl = slots(f.hands);
    for (let k = 0; k < 2; k++) {
      const h = sl[k];
      if (!h) continue;
      const o = (s * 2 + k) * DYN_PER_HAND;
      const w = h.landmarks[0];
      const px = (w.x - 0.5) * f.aspect;
      const py = w.y - 0.5;
      const size = Math.max(handSize(h, f.aspect), MIN_SIZE_SHARE * scale);
      v[o] = 1;
      v[o + 1] = (px - cx) / scale / 4;
      v[o + 2] = (py - cy) / scale / 4;
      SHAPE_POINTS.forEach((p, i) => {
        v[o + 3 + 2 * i] = ((h.landmarks[p].x - w.x) * f.aspect) / size;
        v[o + 4 + 2 * i] = (h.landmarks[p].y - w.y) / size;
      });
    }
  }
  return v;
}

/** Class probabilities (softmax). */
export function dynamicProbabilities(model: DynamicModel, x: Float32Array): Float32Array {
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
  for (const q of a) mx = Math.max(mx, q);
  let sum = 0;
  const p = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) sum += p[i] = Math.exp(a[i] - mx);
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return p;
}

const MIN_MARGIN = 0.2;

/** Classifies one segment. `label` is null when unsure or when the best match is "no sign". */
export function classifyDynamic(model: DynamicModel, segment: DynFrame[], threshold: number): Prediction {
  const p = dynamicProbabilities(model, dynamicFeatures(segment, model.steps));
  const ranking = model.classes.map((label, i) => ({ label, score: p[i] })).sort((a, b) => b.score - a.score);
  const [top, second] = ranking;
  const accepted = top.label !== DYN_NONE && top.score >= threshold && top.score - (second?.score ?? 0) >= MIN_MARGIN;
  return { label: accepted ? top.label : null, best: top.label, confidence: top.score, ranking: ranking.slice(0, 5) };
}

let pending: Promise<DynamicModel> | null = null;

export function loadDynamicModel(): Promise<DynamicModel> {
  pending ??= fetch(DYNAMIC_MODEL_URL, { cache: "force-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(`Dynamic sign model not found (${r.status})`);
      return r.json() as Promise<DynamicModel>;
    })
    .then((m) => {
      if (m.format !== "signbridge-dynamic-mlp-v2" || !m.layers?.length) throw new Error("Unrecognised dynamic sign model file");
      return m;
    })
    .catch((e) => {
      pending = null;
      throw e;
    });
  return pending;
}

/** Movement thresholds, in hand sizes per second (see handMotion in isl-model.ts). */
const START_SPEED = 1.1;
const REST_SPEED = 0.45;
const REST_MS = 450;
const NO_HAND_END_MS = 350;
/** After this much rest (or no hand) the segment can already be read, before it is certain that the sign is over. */
export const EARLY_REST_MS = 200;
const MIN_SEGMENT_MS = 500;
export const MAX_SEGMENT_MS = 7000;
/** Frames kept from before the movement starts, so the start of the sign is not lost. */
const LEAD_MS = 300;
/** A segment must travel at least this far in total (hand sizes) to count as a sign. */
const MIN_TRAVEL = 1.2;

/**
 * Cuts the live frame stream into sign-sized segments: one starts when the
 * hands begin to move and ends when they rest, leave the frame, or after
 * MAX_SEGMENT_MS. Held letters never start a segment.
 */
export class DynamicSegmenter {
  private lead: DynFrame[] = [];
  private seg: DynFrame[] | null = null;
  private travel = 0;
  private restSince: number | null = null;
  private noHandSince: number | null = null;
  private earlyDone = false;
  private readonly maxMs: number;
  constructor(maxMs = MAX_SEGMENT_MS) {
    this.maxMs = maxMs;
  }

  reset() {
    this.lead = [];
    this.seg = null;
    this.travel = 0;
    this.restSince = null;
    this.noHandSince = null;
    this.earlyDone = false;
  }

  get active(): boolean {
    return this.seg !== null;
  }

  /** True once the hands of the current segment have been still (or gone) for EARLY_REST_MS. */
  resting(t: number): boolean {
    const since = this.noHandSince ?? this.restSince;
    return this.seg !== null && since !== null && t - since >= EARLY_REST_MS;
  }

  /**
   * The segment so far, offered once per pause as soon as the hands rest. If it
   * reads as a clear sign, call reset() to close it; otherwise the segment goes on.
   */
  early(t: number): DynFrame[] | null {
    if (!this.seg || !this.resting(t)) {
      this.earlyDone = false;
      return null;
    }
    if (this.earlyDone) return null;
    this.earlyDone = true;
    return usable(this.seg, this.travel);
  }

  /** `speed`: hand movement in hand sizes per second for this frame. Returns a finished segment, if any. */
  push(frame: DynFrame, speed: number, dt: number): DynFrame[] | null {
    if (!this.seg) {
      this.lead.push(frame);
      while (this.lead.length > 1 && frame.t - this.lead[0].t > LEAD_MS) this.lead.shift();
      if (frame.hands.length && speed > START_SPEED) {
        this.seg = [...this.lead];
        this.travel = 0;
        this.restSince = null;
        this.noHandSince = null;
      }
      return null;
    }
    this.seg.push(frame);
    this.travel += speed * dt;
    const t = frame.t;
    if (frame.hands.length) {
      this.noHandSince = null;
      this.restSince = speed < REST_SPEED ? (this.restSince ?? t) : null;
    } else this.noHandSince ??= t;
    const length = t - this.seg[0].t;
    const ended = (this.noHandSince !== null && t - this.noHandSince >= NO_HAND_END_MS) || (this.restSince !== null && t - this.restSince >= REST_MS) || length >= this.maxMs;
    if (!ended) return null;
    const done = this.seg;
    const travel = this.travel;
    this.seg = null;
    this.lead = [];
    return usable(done, travel);
  }
}

/** The trimmed segment, or null when it is too short or moves too little to be a sign. */
function usable(seg: DynFrame[], travel: number): DynFrame[] | null {
  const trimmed = trimSegment(seg);
  if (trimmed.length < 4 || trimmed[trimmed.length - 1].t - trimmed[0].t < MIN_SEGMENT_MS || travel < MIN_TRAVEL) return null;
  return trimmed;
}
