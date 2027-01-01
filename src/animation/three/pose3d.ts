import { Vector3 } from "three";
import { AVATAR_HAND_SCALE } from "../hand-poses/geometry";
import { segmentAt } from "../timeline";
import { REST_LEFT } from "../timelines/signs";
import type { CompiledTimeline, FaceState, HandKey, HandPointName, HeadKey, SignContact, SignView } from "../types";
import {
  DEG,
  FACING_YAW,
  defaultDepth,
  handMatrix,
  handPointWorld3d,
  jointsForShape,
  mixJoints,
  smoothstep,
  surfaceZ,
  toWorld,
  type HandJoints,
  type HandPlacement,
} from "./kinematics";

// Resolves a compiled timeline into 3D poses. It reuses the authored 2D clips
// unchanged: positions and timing come from them; depth, forearm rotation and
// finger joints are added here. Pure (no rendering), unit-tested.

export interface Hand3D extends HandPlacement {
  joints: HandJoints;
}

export interface Pose3D {
  view: SignView;
  right: Hand3D;
  left: Hand3D | null;
  /** Facial expression blend: from `faceA` to `faceB` by `faceMix`. */
  faceA: FaceState;
  faceB: FaceState;
  faceMix: number;
  head: HeadKey;
  /** What the right hand touches, and how fully (0..1 while moving there or away). */
  touch?: { point: HandPointName; left?: HandPointName; amount: number };
}

interface KeyHand {
  place: HandPlacement;
  shape: string;
}
interface Key3D {
  right: KeyHand;
  left: KeyHand | null;
  contact?: SignContact;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Interpolate angles the short way round; exactly opposite angles pass through +90 (palm toward the midline). */
function lerpYaw(a: number, b: number, t: number) {
  let d = b - a;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  if (Math.abs(Math.abs(d) - 180) < 1e-6) d = a <= b ? 180 : -180;
  return a + d * t;
}

/** Distance from the wrist to the middle of the hand (used to pick the depth). */
const HAND_CENTRE = 30;

function placement(k: HandKey, view: SignView): HandPlacement {
  const { X, Y } = toWorld(k.x, k.y);
  const scale = (view === "avatar" ? AVATAR_HAND_SCALE : 1) * (k.scale ?? 1);
  const p: HandPlacement = { x: X, y: Y, z: 0, rot: k.rot, yaw: FACING_YAW[k.facing], scale };
  if (view === "avatar") {
    const r = k.rot * DEG;
    const L = HAND_CENTRE * scale;
    p.z = defaultDepth(X + L * Math.sin(r), Y + L * Math.cos(r));
  }
  return p;
}

const CACHE = new WeakMap<CompiledTimeline, Key3D[]>();
const COLLISION_POINTS = ["palm", "index", "middle", "ring", "pinky", "thumb", "wrist"] as const;

/** How far (if at all) any part of the hand is inside the body, ignoring one named point. */
function penetration(h: HandPlacement, side: "right" | "left", joints: HandJoints, except?: HandPointName): number {
  let deficit = 0;
  for (const pt of COLLISION_POINTS) {
    if (pt === except) continue;
    const p = handPointWorld3d(h, side, joints, pt);
    const s = surfaceZ(p.x, p.y);
    if (s > 0) deficit = Math.max(deficit, s + 0.5 - p.z);
  }
  return deficit;
}

const FLEX_CANDIDATES = [0, ...Array.from({ length: 14 }, (_, i) => [(i + 1) * 5, -(i + 1) * 5]).flat()];
const YAW_CANDIDATES = [0, 8, -8, 16, -16, 24, -24];

/**
 * Place the dominant hand so `contact.right` touches its target exactly (the
 * body surface, or a point on the other hand). A 2D drawing cannot say how
 * the hand is pitched toward the body, so the smallest wrist bend (and, if
 * needed, a small extra forearm rotation) that keeps every other part of the
 * hand out of the body is chosen.
 */
function solveContact(right: KeyHand, left: KeyHand | null, contact: SignContact): HandPlacement {
  const jR = jointsForShape(right.shape);
  let target: Vector3;
  if ("left" in contact.target) {
    if (!left) throw new Error("Contact with the left hand but no left hand");
    target = handPointWorld3d(left.place, "left", jointsForShape(left.shape), contact.target.left);
  } else {
    const { X, Y } = toWorld(contact.target.x, contact.target.y);
    target = new Vector3(X, Y, surfaceZ(X, Y) + 1);
  }
  let best: { place: HandPlacement; d: number; cost: number } | null = null;
  for (const dyaw of YAW_CANDIDATES) {
    for (const flex of FLEX_CANDIDATES) {
      const base = { ...right.place, flex, yaw: right.place.yaw + dyaw };
      const off = handPointWorld3d({ ...base, x: 0, y: 0, z: 0 }, "right", jR, contact.right);
      const place = { ...base, x: target.x - off.x, y: target.y - off.y, z: target.z - off.z };
      const d = Math.max(0, penetration(place, "right", jR, contact.right) - 0.5);
      const cost = Math.abs(flex) + 1.5 * Math.abs(dyaw);
      // first no penetration, then the smallest change to the authored hand
      if (!best || d < best.d - 1e-6 || (Math.abs(d - best.d) <= 1e-6 && cost < best.cost)) best = { place, d, cost };
    }
  }
  return best!.place;
}

const sameKey = (a: HandKey, b: HandKey) => a.x === b.x && a.y === b.y && a.rot === b.rot && a.shape === b.shape && a.facing === b.facing && (a.scale ?? 1) === (b.scale ?? 1);

/** Per-keyframe 3D placements, with declared contacts solved exactly. */
export function keys3d(tl: CompiledTimeline): Key3D[] {
  const hit = CACHE.get(tl);
  if (hit) return hit;
  const out = tl.keys.map((key): Key3D => {
    const right: KeyHand = { place: placement(key.right, key.view), shape: key.right.shape };
    const leftKey = key.left ?? (key.view === "avatar" ? REST_LEFT : null);
    const left: KeyHand | null = leftKey ? { place: placement(leftKey, key.view), shape: leftKey.shape } : null;
    return { right, left };
  });

  // Contacts. A key that repeats the contact key exactly (a second tap) is the same contact.
  tl.clips.forEach((span, ci) => {
    if (span.clip.view !== "avatar" || !span.clip.contacts) return;
    const inClip = tl.keys.map((k, i) => i).filter((i) => tl.keys[i].clipIndex === ci && tl.keys[i].t >= span.start - 0.5 && tl.keys[i].t <= span.end + 0.5);
    const solved: { i: number; place: HandPlacement }[] = [];
    for (const c of span.clip.contacts) {
      const at = inClip.find((i) => Math.abs(tl.keys[i].t - (span.start + c.t)) < 0.5);
      if (at === undefined) continue;
      for (const i of inClip.filter((n) => sameKey(tl.keys[n].right, tl.keys[at].right))) {
        const place = solveContact(out[i].right, out[i].left, c);
        out[i].right.place = place;
        out[i].contact = c;
        solved.push({ i, place });
      }
    }
    // Other keys of the clip that keep the same handshape and facing hold the
    // same wrist bend, so the hand does not wobble between taps.
    for (const i of inClip) {
      if (solved.some((s) => s.i === i)) continue;
      const near = solved
        .filter((s) => tl.keys[s.i].right.shape === tl.keys[i].right.shape && tl.keys[s.i].right.facing === tl.keys[i].right.facing)
        .sort((a, b) => Math.abs(tl.keys[a.i].t - tl.keys[i].t) - Math.abs(tl.keys[b.i].t - tl.keys[i].t))[0];
      if (near) {
        const dyaw = near.place.yaw - FACING_YAW[tl.keys[near.i].right.facing];
        out[i].right.place = { ...out[i].right.place, flex: near.place.flex, yaw: out[i].right.place.yaw + dyaw };
      }
    }
  });
  CACHE.set(tl, out);
  return out;
}

function blendHand(a: KeyHand, b: KeyHand, p: number): Hand3D {
  // handshape changes happen in the middle of a movement, joint by joint
  const m = a.shape === b.shape ? 0 : smoothstep(0.12, 0.88, p);
  return {
    x: lerp(a.place.x, b.place.x, p),
    y: lerp(a.place.y, b.place.y, p),
    z: lerp(a.place.z, b.place.z, p),
    rot: lerp(a.place.rot, b.place.rot, p),
    yaw: lerpYaw(a.place.yaw, b.place.yaw, p),
    scale: lerp(a.place.scale, b.place.scale, p),
    flex: lerp(a.place.flex ?? 0, b.place.flex ?? 0, p),
    joints: mixJoints(jointsForShape(a.shape), jointsForShape(b.shape), m),
  };
}

/**
 * Movements between keyframes are straight lines, which can cut through the
 * chest (for example rising from rest to the forehead). Push the hand forward
 * just enough that no part of it is inside the body. Contacts, which sit on
 * the surface, are left where they are.
 */
function keepInFront(h: Hand3D, side: "right" | "left"): Hand3D {
  const deficit = penetration(h, side, h.joints);
  return deficit > 0 ? { ...h, z: h.z + deficit } : h;
}

export function resolvePose3d(tl: CompiledTimeline, t: number): Pose3D {
  if (tl.keys.length === 0) throw new Error("Empty timeline");
  const k3 = keys3d(tl);
  const { i, j, p } = segmentAt(tl, t);
  const a = tl.keys[i];
  const b = tl.keys[j];
  const ka = k3[i];
  const kb = k3[j];
  const avatar = a.view === "avatar";
  const right = blendHand(ka.right, kb.right, p);
  const c = p < 0.5 ? (ka.contact ?? kb.contact) : (kb.contact ?? ka.contact);
  const amount = (ka.contact ? 1 - p : 0) + (kb.contact ? p : 0);
  const left = ka.left && kb.left ? blendHand(ka.left, kb.left, p) : null;
  return {
    view: a.view,
    right: avatar ? keepInFront(right, "right") : right,
    left: left && avatar ? keepInFront(left, "left") : left,
    faceA: a.face,
    faceB: b.face,
    faceMix: smoothstep(0.2, 0.8, p),
    head: { rot: lerp(a.head.rot, b.head.rot, p), dx: lerp(a.head.dx, b.head.dx, p), dy: lerp(a.head.dy, b.head.dy, p) },
    ...(c && avatar ? { touch: { point: c.right, left: "left" in c.target ? c.target.left : undefined, amount } } : {}),
  };
}

/** Path of the middle of the dominant hand during one clip, in world space (for the motion trail). */
export function sampleTrail3d(tl: CompiledTimeline, index: number): Vector3[] {
  const span = tl.clips[index];
  if (!span || !span.clip.trail) return [];
  const pts: Vector3[] = [];
  for (let t = span.start; t <= span.end; t += 25) {
    const { right } = resolvePose3d(tl, t);
    pts.push(new Vector3(0, HAND_CENTRE, 8).applyMatrix4(handMatrix(right, "right")));
  }
  return pts;
}

// ---- Facial expressions ------------------------------------------------------------

/**
 * Drawing parameters for each facial state (shape of the face only: which
 * expression a sign needs must come from an ISL reference).
 * browLift: brows up (+) or down (-) · browInner: inner ends raised (+, degrees) or drawn down (-)
 * lid: eye openness (1 = relaxed, 0 = closed) · smile: mouth corners up (+) or down (-)
 * mouthOpen: 0..1 · mouthWidth: relative width.
 */
export interface FaceParams {
  browLift: number;
  browInner: number;
  lid: number;
  smile: number;
  mouthOpen: number;
  mouthWidth: number;
}
export const FACE_PARAMS: Record<FaceState, FaceParams> = {
  neutral: { browLift: 0, browInner: 0, lid: 1, smile: 0, mouthOpen: 0, mouthWidth: 1 },
  smile: { browLift: 1, browInner: 0, lid: 0.88, smile: 1, mouthOpen: 0.1, mouthWidth: 1.12 },
  "brows-up": { browLift: 5, browInner: 2, lid: 1.12, smile: 0, mouthOpen: 0.05, mouthWidth: 0.95 },
  concern: { browLift: 0.5, browInner: 9, lid: 0.95, smile: -0.4, mouthOpen: 0, mouthWidth: 0.95 },
  "brows-down": { browLift: -3, browInner: -10, lid: 0.75, smile: -0.1, mouthOpen: 0, mouthWidth: 0.94 },
  sad: { browLift: 0.5, browInner: 13, lid: 0.8, smile: -0.8, mouthOpen: 0, mouthWidth: 0.95 },
  fear: { browLift: 4.5, browInner: 8, lid: 1.3, smile: -0.3, mouthOpen: 0.65, mouthWidth: 0.86 },
  anger: { browLift: -2.5, browInner: -15, lid: 0.62, smile: -0.5, mouthOpen: 0, mouthWidth: 0.95 },
  "eyes-closed": { browLift: 0, browInner: 0, lid: 0, smile: 0, mouthOpen: 0, mouthWidth: 1 },
};

export function faceParams(pose: Pose3D): FaceParams {
  const a = FACE_PARAMS[pose.faceA];
  const b = FACE_PARAMS[pose.faceB];
  const t = pose.faceMix;
  return {
    browLift: lerp(a.browLift, b.browLift, t),
    browInner: lerp(a.browInner, b.browInner, t),
    lid: lerp(a.lid, b.lid, t),
    smile: lerp(a.smile, b.smile, t),
    mouthOpen: lerp(a.mouthOpen, b.mouthOpen, t),
    mouthWidth: lerp(a.mouthWidth, b.mouthWidth, t),
  };
}
