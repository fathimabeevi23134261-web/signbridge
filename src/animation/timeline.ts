import { AVATAR_HAND_SCALE } from "./hand-poses/geometry";
import { REST_LEFT, REST_RIGHT } from "./timelines/signs";
import type { CompiledTimeline, Ease, HandKey, ResolvedHand, ResolvedPose, SignClip, TimelineKey } from "./types";

// Sequence builder + pose resolver. Pure functions: no React, easy to test.

const LEAD_IN = 450; // rest -> first pose
const GAP = 260; // transition between consecutive signs (short, so a sentence flows)
const TAIL = 650; // last pose -> rest

const ease: Record<Ease, (p: number) => number> = {
  linear: (p) => p,
  out: (p) => 1 - Math.pow(1 - p, 3),
  inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
};

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function restKey(t: number, clipIndex: number): TimelineKey {
  return { t, right: REST_RIGHT, left: null, face: "neutral", head: { rot: 0, dx: 0, dy: 0 }, view: "avatar", clipIndex };
}

export function compileTimeline(clips: SignClip[]): CompiledTimeline {
  const keys: TimelineKey[] = [];
  const spans: CompiledTimeline["clips"] = [];
  let cursor = 0;
  clips.forEach((clip, i) => {
    const prev = clips[i - 1];
    if (i > 0) cursor += GAP;
    if (clip.view === "avatar" && (!prev || prev.view !== "avatar")) {
      keys.push(restKey(cursor, i));
      cursor += LEAD_IN;
    }
    const start = cursor;
    for (const kf of clip.keyframes) {
      keys.push({ ...kf, t: start + kf.t, view: clip.view, clipIndex: i });
    }
    cursor = start + clip.keyframes[clip.keyframes.length - 1].t;
    spans.push({ clip, start, end: cursor });
  });
  const last = clips[clips.length - 1];
  if (last && last.view === "avatar") {
    cursor += TAIL;
    keys.push(restKey(cursor, clips.length - 1));
  }
  return { keys, clips: spans, duration: cursor };
}

function resolveHand(a: HandKey, b: HandKey, p: number): ResolvedHand {
  const sameShape = a.shape === b.shape;
  const sameFacing = a.facing === b.facing;
  return {
    x: lerp(a.x, b.x, p),
    y: lerp(a.y, b.y, p),
    rot: lerp(a.rot, b.rot, p),
    scale: lerp(a.scale ?? 1, b.scale ?? 1, p),
    shapeA: a.shape,
    shapeB: b.shape,
    mix: sameShape ? 0 : clamp01((p - 0.25) / 0.5),
    facing: sameFacing || p < 0.5 ? a.facing : b.facing,
    flip: sameFacing ? 1 : Math.max(0.12, Math.abs(1 - 2 * p)),
  };
}

/**
 * The keyframe segment active at time t: from key index `i` towards `j`, with
 * eased progress `p`. When i === j the pose is held (start, end, or a cut
 * between views). Shared by the 2D resolver and the 3D resolver.
 */
export function segmentAt(tl: CompiledTimeline, t: number): { i: number; j: number; p: number } {
  const { keys } = tl;
  if (keys.length === 0 || t <= keys[0].t) return { i: 0, j: 0, p: 0 };
  let i = keys.length - 1;
  for (let n = 0; n < keys.length - 1; n++) {
    if (t < keys[n + 1].t) {
      i = n;
      break;
    }
  }
  const a = keys[i];
  const b = keys[i + 1];
  if (!b || a.view !== b.view || b.t === a.t) return { i, j: i, p: 0 };
  return { i, j: i + 1, p: ease[b.ease ?? "inOut"](clamp01((t - a.t) / (b.t - a.t))) };
}

export { restKey };

export function resolvePose(tl: CompiledTimeline, t: number): ResolvedPose {
  const { keys } = tl;
  if (keys.length === 0) {
    return resolveStatic(restKey(0, 0));
  }
  const seg = segmentAt(tl, t);
  const a = keys[seg.i];
  if (seg.i === seg.j) return resolveStatic(a);
  const b = keys[seg.j];
  const p = seg.p;
  const avatar = a.view === "avatar";
  return {
    view: a.view,
    right: resolveHand(a.right, b.right, p),
    left: avatar ? resolveHand(a.left ?? REST_LEFT, b.left ?? REST_LEFT, p) : null,
    face: p < 0.5 ? a.face : b.face,
    head: { rot: lerp(a.head.rot, b.head.rot, p), dx: lerp(a.head.dx, b.head.dx, p), dy: lerp(a.head.dy, b.head.dy, p) },
  };
}

function resolveStatic(k: TimelineKey): ResolvedPose {
  const avatar = k.view === "avatar";
  return {
    view: k.view,
    right: resolveHand(k.right, k.right, 0),
    left: avatar ? resolveHand(k.left ?? REST_LEFT, k.left ?? REST_LEFT, 0) : null,
    face: k.face,
    head: k.head,
  };
}

/** Index of the clip being shown (or about to be shown) at time t. */
export function clipIndexAt(tl: CompiledTimeline, t: number): number {
  const i = tl.clips.findIndex((c) => t <= c.end);
  return i === -1 ? tl.clips.length - 1 : i;
}

/** Sampled dominant-hand path of a clip, for the optional motion trail. */
export function sampleTrail(tl: CompiledTimeline, index: number) {
  const span = tl.clips[index];
  if (!span || !span.clip.trail) return [];
  const pts: { x: number; y: number }[] = [];
  for (let t = span.start; t <= span.end; t += 25) {
    const { right } = resolvePose(tl, t);
    // follow the centre of the hand rather than the wrist
    const r = (right.rot * Math.PI) / 180;
    const reach = 34 * right.scale * AVATAR_HAND_SCALE;
    pts.push({ x: right.x + Math.sin(r) * reach, y: right.y - Math.cos(r) * reach });
  }
  return pts;
}
