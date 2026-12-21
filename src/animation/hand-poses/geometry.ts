import type { Facing, FingerState, HandKey, HandPointName, HandShape, ThumbState } from "../types";
import { getShape } from "./shapes";

// Pure hand geometry (no React). The SVG renderer (avatar/Hand.tsx) and the
// contact-point helpers below both read from here, so a fingertip drawn on
// screen is exactly where `handPointWorld` says it is.
//
// Local space: wrist at (0,0), fingers point up (-y). Front views are drawn
// as the signer's RIGHT hand with the palm toward the viewer, thumb on +x.
// The "side" view shows the thumb edge; the palm surface faces +x.

export interface Pt {
  x: number;
  y: number;
}
/** A rounded bar from a to b (rounded ends sit inside the bar). */
export interface Seg {
  a: Pt;
  b: Pt;
  w: number;
}
export interface FingerGeom {
  segs: Seg[];
  tip: Pt;
}

export const AVATAR_HAND_SCALE = 1.02;

// Index, middle, ring, little finger. The index sits next to the thumb (+x):
// earlier versions had this order reversed, which put the thumb beside the
// little finger, an anatomically impossible hand (fixed 19 Dec 2026).
export const FINGERS = [
  { x: 14.5, w: 9.5, len: 36 },
  { x: 4.5, w: 10, len: 40 },
  { x: -5.5, w: 9.5, len: 37 },
  { x: -15, w: 8.5, len: 29 },
];
// Fan angles (degrees, clockwise): spread fingers fan away from the middle finger.
const SPREAD = [10, 3, -4, -12];
const TOGETHER = [2, 0, -1, -3];
export const BASE_Y = -46;
export const PALM_CENTRE: Pt = { x: 0, y: -23 };

/** Visible length factor in the front view (bent/curved fingers point partly toward the viewer). */
const FRONT_LEN: Record<Exclude<FingerState, "curl">, number> = { ext: 1, bent: 0.55, curve: 0.72, hook: 0.5 };

export function rotateAbout(p: Pt, c: Pt, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** Front view (palm or back toward the viewer). */
function frontFinger(i: number, state: FingerState, spread: boolean): FingerGeom & { angle: number; len: number } {
  const f = FINGERS[i];
  if (state === "curl") {
    return { segs: [{ a: { x: f.x, y: BASE_Y + 15 }, b: { x: f.x, y: BASE_Y - 9 }, w: f.w }], tip: { x: f.x, y: BASE_Y - 5 }, angle: 0, len: 9 };
  }
  const angle = (spread ? SPREAD : TOGETHER)[i];
  const len = f.len * FRONT_LEN[state];
  const pivot = { x: f.x, y: BASE_Y };
  const a = rotateAbout({ x: f.x, y: BASE_Y + 10 }, pivot, angle);
  const b = rotateAbout({ x: f.x, y: BASE_Y - len }, pivot, angle);
  const tip = rotateAbout({ x: f.x, y: BASE_Y - len + f.w * 0.35 }, pivot, angle);
  return { segs: [{ a, b, w: f.w }], tip, angle, len };
}

/** Side (profile) view: each state is a chain of [length fraction, absolute angle]. 0 = up, +90 = toward the palm side. */
const SIDE_CHAIN: Record<FingerState, [number, number][]> = {
  ext: [[1, 0]],
  bent: [
    [0.18, 0],
    [0.82, 90],
  ],
  curve: [
    [0.4, 15],
    [0.35, 55],
    [0.25, 100],
  ],
  hook: [
    [0.45, 0],
    [0.3, 100],
    [0.25, 160],
  ],
  curl: [
    [0.4, 40],
    [0.3, 120],
    [0.3, 190],
  ],
};

function sideFinger(i: number, state: FingerState): FingerGeom {
  const f = FINGERS[i];
  let p: Pt = { x: -1.6 * i, y: -44 + i * 1.5 };
  const segs: Seg[] = [];
  for (const [frac, deg] of SIDE_CHAIN[state]) {
    const r = (deg * Math.PI) / 180;
    const l = f.len * frac;
    const q = { x: p.x + Math.sin(r) * l, y: p.y - Math.cos(r) * l };
    // extend each bar by half its width at both ends so joints overlap cleanly
    const ux = (q.x - p.x) / (l || 1);
    const uy = (q.y - p.y) / (l || 1);
    const e = f.w / 2;
    segs.push({ a: { x: p.x - ux * e, y: p.y - uy * e }, b: { x: q.x + ux * e, y: q.y + uy * e }, w: f.w });
    p = q;
  }
  return { segs, tip: p };
}

export function fingerGeom(i: number, state: FingerState, spread: boolean, facing: Facing) {
  return facing === "side" ? { ...sideFinger(i, state), angle: 0, len: 0 } : frontFinger(i, state, spread);
}

type ThumbCfg = { px: number; py: number; angle: number; len: number };
const THUMB_FRONT: Record<Exclude<ThumbState, "touch">, ThumbCfg> = {
  side: { px: 17, py: -14, angle: 28, len: 27 },
  out: { px: 17, py: -14, angle: 62, len: 31 },
  up: { px: 12, py: -38, angle: -4, len: 36 },
  across: { px: 17, py: -22, angle: -80, len: 29 },
  alongside: { px: 18, py: -12, angle: -6, len: 26 },
  opposed: { px: 17, py: -14, angle: 12, len: 27 },
};
const THUMB_SIDE: Record<Exclude<ThumbState, "touch">, ThumbCfg> = {
  side: { px: 8, py: -12, angle: 20, len: 26 },
  out: { px: 8, py: -12, angle: 50, len: 28 },
  up: { px: 5, py: -30, angle: 0, len: 32 },
  across: { px: 8, py: -14, angle: 75, len: 24 },
  alongside: { px: 9, py: -12, angle: 8, len: 22 },
  opposed: { px: 8, py: -12, angle: 45, len: 28 },
};

/**
 * Front view of a thumb-touch shape (O, flat O, pinch): seen palm-on, the
 * touching finger and the thumb form a closed ring above the palm. Drawing
 * them as two straight bars would slash across the palm, so the renderer
 * draws this ring instead; the contact point is the top of the ring.
 */
export function frontTouchRing(shape: HandShape) {
  // The ring spans from the touching finger's column to the thumb (+x side);
  // the index is next to the thumb, so its ring is small but never degenerate.
  const fx = FINGERS[shape.touches ?? 0].x;
  const left = Math.min(fx - 5, 9);
  const right = 22;
  const rx = (right - left) / 2;
  const ry = 12;
  const c = { x: (left + right) / 2, y: BASE_Y - ry + 4 };
  return { c, rx, ry, contact: { x: c.x, y: c.y - ry } };
}

export function thumbGeom(shape: HandShape, facing: Facing): FingerGeom {
  const w = 11;
  if (shape.thumb === "touch" && facing !== "side") {
    const r = frontTouchRing(shape);
    return { segs: [{ a: { x: 17, y: -6 }, b: { x: 17, y: r.c.y }, w }], tip: r.contact };
  }
  if (shape.thumb === "touch") {
    const i = shape.touches ?? 0;
    const target = fingerGeom(i, shape.fingers[i], shape.spread, facing).tip;
    const base = facing === "side" ? { x: 9, y: -6 } : { x: 17, y: -6 };
    // stop just short of the fingertip centre so the two pads visibly meet
    const dx = target.x - base.x;
    const dy = target.y - base.y;
    const d = Math.hypot(dx, dy) || 1;
    const tip = { x: target.x - (dx / d) * 2, y: target.y - (dy / d) * 2 };
    return { segs: [{ a: base, b: { x: tip.x + (dx / d) * 3, y: tip.y + (dy / d) * 3 }, w }], tip };
  }
  const c = (facing === "side" ? THUMB_SIDE : THUMB_FRONT)[shape.thumb];
  const pivot = { x: c.px, y: c.py };
  const a = rotateAbout({ x: c.px, y: c.py + 8 }, pivot, c.angle);
  const b = rotateAbout({ x: c.px, y: c.py - c.len }, pivot, c.angle);
  const tip = rotateAbout({ x: c.px, y: c.py - c.len + 4 }, pivot, c.angle);
  return { segs: [{ a, b, w }], tip };
}

// ---- Contact points -------------------------------------------------------

export type HandPoint = HandPointName;
const FINGER_INDEX: Record<string, 0 | 1 | 2 | 3> = { index: 0, middle: 1, ring: 2, pinky: 3 };

export function handPointLocal(shapeId: string, facing: Facing, point: HandPoint): Pt {
  const shape = getShape(shapeId);
  if (point === "wrist") return { x: 0, y: 0 };
  if (point === "palm") return facing === "side" ? { x: 8, y: -23 } : PALM_CENTRE;
  if (point === "thumb") return thumbGeom(shape, facing).tip;
  const i = FINGER_INDEX[point];
  if (shape.thumb === "touch" && facing !== "side" && i === (shape.touches ?? 0)) return frontTouchRing(shape).contact;
  return fingerGeom(i, shape.fingers[i], shape.spread, facing).tip;
}

/** Stage position of a point on a placed hand (matches PlacedHand's transform). */
export function handPointWorld(key: HandKey, point: HandPoint, side: "right" | "left", baseScale = AVATAR_HAND_SCALE): Pt {
  const l = handPointLocal(key.shape, key.facing, point);
  const s = baseScale * (key.scale ?? 1);
  const sx = s * (side === "left" ? -1 : 1) * (key.facing === "back" ? -1 : 1);
  return rotateAbout({ x: key.x + l.x * sx, y: key.y + l.y * s }, { x: key.x, y: key.y }, key.rot);
}

/**
 * Returns the hand key moved so that `point` on the hand lands exactly on
 * `target` (for example the index fingertip on the chin, or on the other palm).
 */
export function placeHand(key: Omit<HandKey, "x" | "y">, point: HandPoint, target: Pt, side: "right" | "left", baseScale = AVATAR_HAND_SCALE): HandKey {
  const at = handPointWorld({ ...key, x: 0, y: 0 }, point, side, baseScale);
  return { ...key, x: target.x - at.x, y: target.y - at.y };
}
