import { Matrix4, Quaternion, Vector3 } from "three";
import { FINGERS } from "../hand-poses/geometry";
import { getShape, HAND_SHAPES } from "../hand-poses/shapes";
import type { Facing, FingerState, HandPointName, HandShape, ThumbState } from "../types";

// Pure 3D kinematics for the signing avatar (no rendering, unit-tested).
//
// World space uses the 2D stage's units so the 3D signer reuses every authored
// clip: X = stageX - 240 (signer's right hand on the viewer's left, -X),
// Y = 420 - stageY (up), Z toward the viewer. The body's mid-plane is Z = 0.
//
// Hand space: wrist at the origin, fingers along +Y, palm surface facing +Z,
// thumb on the +X (radial) side. This is the signer's RIGHT hand seen palm-on;
// the left hand is the same skeleton mirrored in X.
//
// The renderer (SignerScene.ts) builds its bones from the same chains below,
// so a fingertip drawn on screen is exactly where these functions say it is.

export const DEG = Math.PI / 180;
const AX = new Vector3(1, 0, 0);
const AY = new Vector3(0, 1, 0);
const AZ = new Vector3(0, 0, 1);
const qx = (deg: number) => new Quaternion().setFromAxisAngle(AX, deg * DEG);
const qy = (deg: number) => new Quaternion().setFromAxisAngle(AY, deg * DEG);
const qz = (deg: number) => new Quaternion().setFromAxisAngle(AZ, deg * DEG);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---- Hand skeleton ----------------------------------------------------------

/** Palm block: X ±halfWidth, Y 0..length, Z ±halfThickness (palm surface at +Z). */
export const PALM = { halfWidth: 21, length: 47, halfThickness: 7.5 };

/**
 * Fingers (index, middle, ring, little), sized like the 2D rig so contacts and
 * proportions match. Phalanx lengths follow typical human ratios (about
 * 46 / 30 / 24 % of the finger). The knuckle row is arched: the middle
 * knuckle is highest, the little finger's lowest.
 */
export const FINGER_DIMS = FINGERS.map((f, i) => ({
  base: [f.x, [45.5, 47, 45.5, 41.5][i], 0] as [number, number, number],
  radius: f.w / 2,
  lengths: [f.len * 0.46, f.len * 0.3, f.len * 0.24] as [number, number, number],
}));

/**
 * Thumb: carpometacarpal joint near the wrist on the radial side. `twist`
 * rotates the thumb about its own axis so its pad faces the fingers, as in a
 * real hand (the thumbnail sits roughly at right angles to the fingernails).
 */
export const THUMB_DIMS = { base: [12.5, 11, 3.5] as [number, number, number], radius: 5.5, lengths: [20, 15, 12.5] as [number, number, number], twist: -75 };

/** Joint angles in degrees. Flexion bends toward the palm; abduction is positive toward the thumb. */
export interface FingerJoints {
  abd: number;
  mcp: number;
  pip: number;
  dip: number;
}
/** radial: away from the index in the palm plane · palmar: out in front of the palm · mcp/ip: flexion toward the fingers. */
export interface ThumbJoints {
  radial: number;
  palmar: number;
  mcp: number;
  ip: number;
}
export interface HandJoints {
  fingers: [FingerJoints, FingerJoints, FingerJoints, FingerJoints];
  thumb: ThumbJoints;
}

/** Human joint ranges (degrees) the rig is never allowed to exceed. */
export const LIMITS = {
  abd: [-22, 22],
  mcp: [-15, 95],
  pip: [0, 115],
  dip: [0, 90],
  radial: [-15, 65],
  palmar: [0, 75],
  tmcp: [0, 65],
  tip: [-10, 85],
} as const;

/** [MCP, PIP, DIP] flexion for each finger state (see FingerState in types.ts). */
export const FINGER_STATE_ANGLES: Record<FingerState, [number, number, number]> = {
  ext: [3, 4, 3], // a living hand is never perfectly straight
  bent: [84, 4, 3], // straight finger folded at the knuckle
  curve: [32, 48, 34], // evenly curved, as when holding a cup
  hook: [6, 96, 70], // knuckle straight, middle and end joints bent
  curl: [88, 104, 64], // folded into the palm
};
/** Abduction (degrees, + toward the thumb) for spread and together hands. */
const SPREAD_ABD = [11, 2, -6, -14];
const TOGETHER_ABD = [1.5, 0, -1, -2.5];

/** Thumb angles for each thumb state ("touch" is solved by inverse kinematics). */
export const THUMB_STATE_ANGLES: Record<Exclude<ThumbState, "touch">, ThumbJoints> = {
  side: { radial: 12, palmar: 8, mcp: 6, ip: 8 }, // relaxed against the index side
  out: { radial: 40, palmar: 14, mcp: 4, ip: 4 }, // spread away (L, Y, open hand)
  up: { radial: 8, palmar: 24, mcp: 0, ip: -4 }, // raised along the side of a fist
  across: { radial: -8, palmar: 46, mcp: 42, ip: 38 }, // folded over the curled fingers
  alongside: { radial: 2, palmar: 22, mcp: 14, ip: 10 }, // pressed along the side of a fist
  opposed: { radial: 32, palmar: 50, mcp: 14, ip: 16 }, // curved opposite the fingers (C)
};

export interface LocalXf {
  pos: [number, number, number];
  quat: Quaternion;
}

/** Bone chain of one finger: MCP, PIP, DIP, tip (local transforms, parent to child). */
export function fingerChain(i: number, j: FingerJoints): LocalXf[] {
  const d = FINGER_DIMS[i];
  return [
    { pos: d.base, quat: qz(-j.abd).multiply(qx(j.mcp)) },
    { pos: [0, d.lengths[0], 0], quat: qx(j.pip) },
    { pos: [0, d.lengths[1], 0], quat: qx(j.dip) },
    { pos: [0, d.lengths[2], 0], quat: new Quaternion() },
  ];
}

/** Bone chain of the thumb: CMC, MCP, IP, tip. */
export function thumbChain(t: ThumbJoints): LocalXf[] {
  const L = THUMB_DIMS.lengths;
  return [
    { pos: THUMB_DIMS.base, quat: qz(-t.radial).multiply(qx(t.palmar)).multiply(qy(THUMB_DIMS.twist)) },
    { pos: [0, L[0], 0], quat: qx(t.mcp) },
    { pos: [0, L[1], 0], quat: qx(t.ip) },
    { pos: [0, L[2], 0], quat: new Quaternion() },
  ];
}

const ONE = new Vector3(1, 1, 1);
/** Cumulative frames of a chain in hand space. */
export function chainFrames(chain: LocalXf[]): Matrix4[] {
  const out: Matrix4[] = [];
  let m = new Matrix4();
  for (const c of chain) {
    m = m.clone().multiply(new Matrix4().compose(new Vector3(...c.pos), c.quat, ONE));
    out.push(m);
  }
  return out;
}

/** Fingertip pad: just behind the tip, on the palm side of the finger. */
function padPoint(frames: Matrix4[], radius: number): Vector3 {
  return new Vector3(0, radius * 0.2, radius * 0.55).applyMatrix4(frames[frames.length - 1]);
}

export function fingertip(joints: HandJoints, i: number): Vector3 {
  return padPoint(chainFrames(fingerChain(i, joints.fingers[i])), FINGER_DIMS[i].radius);
}
export function thumbTip(joints: HandJoints): Vector3 {
  return padPoint(chainFrames(thumbChain(joints.thumb)), THUMB_DIMS.radius);
}

/** A named point on the hand, in hand space. */
export function handPoint3d(joints: HandJoints, point: HandPointName): Vector3 {
  switch (point) {
    case "wrist":
      return new Vector3(0, 0, 0);
    case "palm":
      return new Vector3(0, 24, PALM.halfThickness);
    case "thumb":
      return thumbTip(joints);
    default:
      return fingertip(joints, { index: 0, middle: 1, ring: 2, pinky: 3 }[point]);
  }
}

// ---- Handshapes -> joint angles -------------------------------------------------

function baseJoints(shape: HandShape): HandJoints {
  const fingers = shape.fingers.map((state, i) => {
    const [mcp, pip, dip] = FINGER_STATE_ANGLES[state];
    // folded fingers converge; spread only applies to fingers that are out
    const abd = (shape.spread ? SPREAD_ABD : TOGETHER_ABD)[i] * (state === "curl" ? 0.3 : state === "ext" ? 1 : 0.7);
    return { abd, mcp, pip, dip };
  }) as HandJoints["fingers"];
  const thumb = shape.thumb === "touch" ? { ...THUMB_STATE_ANGLES.opposed } : { ...THUMB_STATE_ANGLES[shape.thumb] };
  return { fingers, thumb };
}

/**
 * Thumb-touch shapes (O, flat O, pinch): solve the thumb (and, if needed, how
 * far the touching finger folds) so the two pads actually meet, instead of
 * guessing angles. Deterministic coordinate descent within human limits.
 */
function solveTouch(shape: HandShape, j: HandJoints): HandJoints {
  const ti = shape.touches ?? 0;
  const state = shape.fingers[ti];
  // fingers sharing the touching finger's state move together (bunched flat O)
  const group = shape.fingers.map((s, i) => i === ti || (s === state && s !== "ext"));
  const base = j.fingers.map((f) => ({ ...f }));
  const vars = [j.thumb.radial, j.thumb.palmar, j.thumb.mcp, j.thumb.ip, 0];
  const lo = [LIMITS.radial[0], LIMITS.palmar[0], LIMITS.tmcp[0], LIMITS.tip[0], -45];
  const hi = [LIMITS.radial[1], LIMITS.palmar[1], LIMITS.tmcp[1], LIMITS.tip[1], 10];
  const apply = (v: number[]): HandJoints => ({
    thumb: { radial: v[0], palmar: v[1], mcp: v[2], ip: v[3] },
    fingers: base.map((f, i) => (group[i] ? { ...f, mcp: clamp(f.mcp + v[4], LIMITS.mcp[0], LIMITS.mcp[1]) } : f)) as HandJoints["fingers"],
  });
  const cost = (v: number[]) => {
    const h = apply(v);
    const gap = thumbTip(h).distanceTo(fingertip(h, ti));
    // stay close to a natural opposed thumb and keep the fingers' authored fold
    return gap * gap + 0.002 * ((v[0] - 32) ** 2 + (v[1] - 50) ** 2) + 0.01 * v[4] ** 2;
  };
  let best = cost(vars);
  for (const step of [8, 4, 2, 1, 0.5, 0.25, 0.1]) {
    let improved = true;
    while (improved) {
      improved = false;
      for (let k = 0; k < vars.length; k++) {
        for (const dir of [1, -1]) {
          const next = vars.slice();
          next[k] = clamp(next[k] + dir * step, lo[k], hi[k]);
          const c = cost(next);
          if (c < best - 1e-9) {
            best = c;
            vars.splice(0, vars.length, ...next);
            improved = true;
          }
        }
      }
    }
  }
  return apply(vars);
}

const JOINT_CACHE = new Map<string, HandJoints>();

/** Joint angles for a handshape (cached; thumb-touch shapes are solved once). */
export function jointsForShape(id: string): HandJoints {
  const hit = JOINT_CACHE.get(id);
  if (hit) return hit;
  const shape = getShape(id);
  const j = shape.thumb === "touch" ? solveTouch(shape, baseJoints(shape)) : baseJoints(shape);
  JOINT_CACHE.set(id, j);
  return j;
}

export const ALL_SHAPE_IDS = Object.keys(HAND_SHAPES);

/** Blend two hand poses joint by joint: fingers really bend between shapes. */
export function mixJoints(a: HandJoints, b: HandJoints, t: number): HandJoints {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {
    fingers: a.fingers.map((f, i) => {
      const g = b.fingers[i];
      return { abd: lerp(f.abd, g.abd, t), mcp: lerp(f.mcp, g.mcp, t), pip: lerp(f.pip, g.pip, t), dip: lerp(f.dip, g.dip, t) };
    }) as HandJoints["fingers"],
    thumb: {
      radial: lerp(a.thumb.radial, b.thumb.radial, t),
      palmar: lerp(a.thumb.palmar, b.thumb.palmar, t),
      mcp: lerp(a.thumb.mcp, b.thumb.mcp, t),
      ip: lerp(a.thumb.ip, b.thumb.ip, t),
    },
  };
}

// ---- Hand placement -------------------------------------------------------------

/**
 * Forearm rotation (degrees about the finger axis) for each facing:
 * palm toward the viewer, palm toward the body's midline ("side": the palm
 * faces +X for the right hand, as in NAMASTE or HOUSE), or back of the hand
 * toward the viewer.
 */
export const FACING_YAW: Record<Facing, number> = { palm: 0, side: 90, back: 180 };

export interface HandPlacement {
  x: number;
  y: number;
  z: number;
  /** in-plane rotation, degrees clockwise as seen by the viewer (0 = fingers up) */
  rot: number;
  /** forearm rotation, see FACING_YAW */
  yaw: number;
  scale: number;
  /** wrist flexion in degrees: + bends the hand toward the palm (solved for contacts; 0 otherwise) */
  flex?: number;
}

/** Hand space to world: translate, roll in the view plane, mirror (left hand), forearm rotation, wrist flexion, scale. */
export function handMatrix(h: HandPlacement, side: "right" | "left"): Matrix4 {
  const m = new Matrix4().makeTranslation(h.x, h.y, h.z);
  m.multiply(new Matrix4().makeRotationZ(-h.rot * DEG));
  if (side === "left") m.multiply(new Matrix4().makeScale(-1, 1, 1));
  m.multiply(new Matrix4().makeRotationY(h.yaw * DEG));
  if (h.flex) m.multiply(new Matrix4().makeRotationX(h.flex * DEG));
  m.multiply(new Matrix4().makeScale(h.scale, h.scale, h.scale));
  return m;
}

/** Direction the palm faces, in world space. */
export function palmNormal(h: HandPlacement, side: "right" | "left"): Vector3 {
  const m = handMatrix({ ...h, x: 0, y: 0, z: 0, scale: 1 }, side);
  return new Vector3(0, 0, 1).applyMatrix4(m).normalize();
}

export function handPointWorld3d(h: HandPlacement, side: "right" | "left", joints: HandJoints, point: HandPointName): Vector3 {
  return handPoint3d(joints, point).applyMatrix4(handMatrix(h, side));
}

// ---- Body ---------------------------------------------------------------------

export const toWorld = (x: number, y: number) => ({ X: x - 240, Y: 420 - y });

export const SHOULDERS = { right: new Vector3(-64, 198, 0), left: new Vector3(64, 198, 0) };
export const ARM = { upper: 92, fore: 90 };

/** Torso cross-sections from the waist up: [Y, half-width, half-depth]. */
export const TORSO_PROFILE: [number, number, number][] = [
  [-10, 88, 40], // waist
  [60, 90, 43],
  [120, 96, 47], // chest
  [170, 97, 45],
  [194, 90, 40], // shoulder line
  [206, 78, 34],
  [218, 58, 27], // trapezius slopes up to the neck
  [230, 34, 20],
  [238, 20, 16],
];
function torsoAt(Y: number): { hw: number; hd: number } | null {
  const P = TORSO_PROFILE;
  if (Y < P[0][0] || Y > P[P.length - 1][0]) return null;
  for (let i = 0; i < P.length - 1; i++) {
    if (Y <= P[i + 1][0]) {
      const t = (Y - P[i][0]) / (P[i + 1][0] - P[i][0]);
      return { hw: lerp(P[i][1], P[i + 1][1], t), hd: lerp(P[i][2], P[i + 1][2], t) };
    }
  }
  return null;
}
export const torsoSection = torsoAt;

export const NECK = { y0: 214, y1: 286, r: 15.5, z: 2 };
export const HEAD = { c: new Vector3(0, 312, 6), r: new Vector3(40, 50, 45) };

/** Head width factor at normalised height yn (-1 chin .. 1 crown): a narrower jaw and crown. */
export function headWidthScale(yn: number): number {
  return yn < 0 ? 1 - 0.24 * Math.pow(-yn, 1.6) : 1 - 0.07 * yn * yn;
}

function headFront(X: number, Y: number): number | null {
  const yn = (Y - HEAD.c.y) / HEAD.r.y;
  if (Math.abs(yn) >= 1) return null;
  const xn = (X - HEAD.c.x) / (HEAD.r.x * headWidthScale(yn));
  const s = 1 - xn * xn - yn * yn;
  return s > 0 ? HEAD.c.z + HEAD.r.z * Math.sqrt(s) : null;
}

/** Depth of the front of the body at (X, Y), or 0 where there is no body. */
export function surfaceZ(X: number, Y: number): number {
  let z = 0;
  const t = torsoAt(Y);
  if (t && Math.abs(X) < t.hw) z = Math.max(z, t.hd * Math.sqrt(1 - (X / t.hw) ** 2));
  if (Y >= NECK.y0 && Y <= NECK.y1 && Math.abs(X) < NECK.r) z = Math.max(z, NECK.z + Math.sqrt(NECK.r ** 2 - X * X));
  const h = headFront(X, Y);
  if (h !== null) z = Math.max(z, h);
  return z;
}

/**
 * How far in front of the body a hand rests when the clip does not say. Near
 * the face hands are close to it; in front of the chest they sit in the
 * signing space; at rest they hang near the thighs. The field is continuous,
 * so depth never jumps between keyframes.
 */
export function defaultDepth(cx: number, cy: number): number {
  const hd = ((cx - HEAD.c.x) / (HEAD.r.x + 22)) ** 2 + ((cy - HEAD.c.y) / (HEAD.r.y + 22)) ** 2;
  const nearHead = 1 - smoothstep(0.7, 1.3, hd);
  let clearance = lerp(34, 11, nearHead);
  const low = 1 - smoothstep(45, 95, cy);
  clearance = lerp(clearance, 14, low);
  return surfaceZ(cx, cy) + clearance;
}

/**
 * Two-bone arm IK. Returns the elbow position and the wrist actually reached
 * (equal to the target when it is within reach). The elbow hangs down and
 * outward, like a relaxed signer's.
 */
export function solveArm(shoulder: Vector3, target: Vector3, side: "right" | "left", arm = ARM): { elbow: Vector3; wrist: Vector3 } {
  const U = arm.upper;
  const F = arm.fore;
  const toT = target.clone().sub(shoulder);
  const raw = toT.length() || 1;
  const d = clamp(raw, Math.abs(U - F) + 1, U + F - 0.01);
  const dir = toT.clone().divideScalar(raw);
  const wrist = shoulder.clone().addScaledVector(dir, d);
  const a = (U * U - F * F + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, U * U - a * a));
  const out = side === "right" ? -1 : 1;
  // Elbow hint: outward, down and slightly forward. A purely downward hint is
  // almost opposite the arm when the hand is raised to the face, which makes
  // the elbow flip out sideways; this one stays stable for raised hands.
  // For low hands the plain downward-and-back hint is the natural one, so blend by height.
  const raised = smoothstep(shoulder.y - 110, shoulder.y - 10, target.y);
  const pole = new Vector3(out * (0.3 + 0.3 * raised), -1 + 0.2 * raised, -0.3 + 0.55 * raised).normalize();
  let n = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (n.lengthSq() < 1e-4) n = new Vector3(out, 0, 0).addScaledVector(dir, -dir.x * out);
  n.normalize();
  const elbow = shoulder.clone().addScaledVector(dir, a).addScaledVector(n, h);
  return { elbow, wrist };
}
