// Landmark -> feature conversion. MediaPipe gives 21 points per hand in
// normalised image coordinates (and, optionally, metric "world" coordinates).
// We translate to the wrist, scale by palm size and mirror left hands so
// features describe the handshape, not where the hand is in the frame or how
// far it is from the camera.

export interface Pt3 {
  x: number;
  y: number;
  z: number;
}

const FINGER_JOINTS = [
  [5, 6, 7, 8], // index
  [9, 10, 11, 12], // middle
  [13, 14, 15, 16], // ring
  [17, 18, 19, 20], // pinky
];

const sub = (a: Pt3, b: Pt3): Pt3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (v: Pt3) => Math.hypot(v.x, v.y, v.z);
const dist = (a: Pt3, b: Pt3) => len(sub(a, b));

/** Deviation from a straight line, in degrees (0 = straight, 180 = folded back). */
function angleDeg(a: Pt3, b: Pt3): number {
  const d = (a.x * b.x + a.y * b.y + a.z * b.z) / ((len(a) || 1) * (len(b) || 1));
  return (Math.acos(Math.min(1, Math.max(-1, d))) * 180) / Math.PI;
}

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

export interface HandAnalysis {
  /** 0..1 extension score for index, middle, ring, pinky */
  fingers: [number, number, number, number];
  thumb: number; // 0..1 thumb extended away from the palm
  thumbUp: number; // 0..1 thumb pointing up in the image
  vector: number[]; // feature vector for the kNN classifier
}

/**
 * Finger extension from 3D geometry. Two independent cues, so one noisy
 * landmark cannot flip the result on its own:
 *  - straightness: total bend at the PIP and DIP joints
 *  - reach: how far the tip is from the wrist compared with the knuckle
 *    (curled fingertips come back towards the palm; this cue does not depend
 *    on which way the hand is turned)
 */
function fingerScores(q: Pt3[]): [number, number, number, number] {
  const wrist = q[0];
  return FINGER_JOINTS.map(([mcp, pip, dip, tip]) => {
    const bend = angleDeg(sub(q[pip], q[mcp]), sub(q[dip], q[pip])) + angleDeg(sub(q[dip], q[pip]), sub(q[tip], q[dip]));
    const straight = sigmoid((80 - bend) / 14);
    const reach = dist(wrist, q[tip]) / (dist(wrist, q[mcp]) || 1);
    const out = sigmoid((reach - 1.42) / 0.09);
    return straight * 0.5 + out * 0.5;
  }) as [number, number, number, number];
}

/**
 * @param raw 21 landmarks (normalised image coords)
 * @param aspect video width / height, to make x and y isotropic
 * @param isLeft whether MediaPipe reported a left hand (mirrored to canonical)
 * @param world optional metric 3D landmarks from MediaPipe (worldLandmarks).
 *   They are free of perspective distortion, so joint angles are much more
 *   reliable when the hand is turned towards or away from the camera.
 */
export function analyseHand(raw: Pt3[], aspect: number, isLeft: boolean, world?: Pt3[]): HandAnalysis {
  const p = raw.map((l) => ({ x: l.x * aspect, y: l.y, z: l.z * aspect }));
  const wrist = p[0];
  const scale = dist(wrist, p[9]) || 1;
  // geometry for angles and distances: metric world points when available
  const g = world && world.length === 21 ? world : p;

  const fingers = fingerScores(g);

  // ---- thumb ----------------------------------------------------------------
  const palmWidth = dist(g[5], g[17]) || dist(g[0], g[9]) * 0.8 || 1;
  const thumbBend = angleDeg(sub(g[3], g[2]), sub(g[4], g[3])) + angleDeg(sub(g[2], g[1]), sub(g[3], g[2])) * 0.5;
  const thumbStraight = sigmoid((55 - thumbBend) / 12);
  // tucked thumbs rest on the palm near the middle/ring knuckles; a spread
  // thumb points away from them
  const fromPalm = Math.min(dist(g[4], g[9]), dist(g[4], g[13])) / palmWidth;
  const fromIndex = dist(g[4], g[5]) / palmWidth;
  const spread = sigmoid((fromPalm - 0.95) / 0.12) * 0.6 + sigmoid((fromIndex - 0.7) / 0.1) * 0.4;
  const thumb = spread * (0.55 + 0.45 * thumbStraight);

  // thumb raised: pointing up in the image, tip above every fingertip and DIP joint
  const tv = sub(p[4], p[2]);
  const tl = Math.hypot(tv.x, tv.y) || 1;
  const pointsUp = sigmoid((-tv.y / tl - 0.6) / 0.08);
  let highest = Infinity;
  for (const i of [7, 8, 11, 12, 15, 16, 19, 20]) highest = Math.min(highest, p[i].y);
  const above = sigmoid(((highest - p[4].y) / scale - 0.1) / 0.06);
  const thumbUp = (0.4 + 0.6 * thumbStraight) * pointsUp * above;

  const mirror = isLeft ? -1 : 1;
  const coords: number[] = [];
  for (let i = 1; i < 21; i++) {
    coords.push(((p[i].x - wrist.x) / scale) * mirror, (p[i].y - wrist.y) / scale);
  }
  return { fingers, thumb, thumbUp, vector: [...coords, ...fingers.map((f) => f * 2), thumb * 2, thumbUp * 2] };
}

const FINGER_NAMES = ["index", "middle", "ring", "pinky"];

/** Short plain-English description of a handshape, e.g. for AI prompts. */
export function describeHand(a: HandAnalysis): string {
  const up = a.fingers.map((f, i) => (f >= 0.6 ? FINGER_NAMES[i] : null)).filter(Boolean);
  const half = a.fingers.map((f, i) => (f > 0.35 && f < 0.6 ? FINGER_NAMES[i] : null)).filter(Boolean);
  const thumb = a.thumbUp >= 0.5 ? "thumb pointing up" : a.thumb >= 0.5 ? "thumb out" : "thumb folded";
  const fingers = up.length === 0 ? "fist (no fingers extended)" : up.length === 4 ? "all four fingers extended" : `${up.join("+")} extended`;
  return `${fingers}${half.length ? `, ${half.join("+")} half bent` : ""}, ${thumb}`;
}

// ---- temporal smoothing ------------------------------------------------------

/**
 * One Euro filter (Casiez et al. 2012) over all 21 landmarks: removes jitter
 * when the hand is still, but follows quickly when it moves.
 */
export class LandmarkSmoother {
  private prev: Pt3[] | null = null;
  private dPrev: Pt3[] | null = null;
  private lastT = 0;
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  constructor(minCutoff = 1.7, beta = 0.3, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset() {
    this.prev = null;
    this.dPrev = null;
  }

  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(points: Pt3[], tMs: number): Pt3[] {
    if (!this.prev || this.prev.length !== points.length || tMs - this.lastT > 500) {
      this.prev = points.map((q) => ({ ...q }));
      this.dPrev = points.map(() => ({ x: 0, y: 0, z: 0 }));
      this.lastT = tMs;
      return this.prev;
    }
    const dt = Math.max(1e-3, (tMs - this.lastT) / 1000);
    this.lastT = tMs;
    const aD = LandmarkSmoother.alpha(this.dCutoff, dt);
    const out: Pt3[] = [];
    for (let i = 0; i < points.length; i++) {
      const x = points[i];
      const px = this.prev[i];
      const pd = this.dPrev![i];
      const d = { x: (x.x - px.x) / dt, y: (x.y - px.y) / dt, z: (x.z - px.z) / dt };
      const dh = { x: pd.x + aD * (d.x - pd.x), y: pd.y + aD * (d.y - pd.y), z: pd.z + aD * (d.z - pd.z) };
      const a = LandmarkSmoother.alpha(this.minCutoff + this.beta * Math.hypot(dh.x, dh.y, dh.z), dt);
      out.push({ x: px.x + a * (x.x - px.x), y: px.y + a * (x.y - px.y), z: px.z + a * (x.z - px.z) });
      this.dPrev![i] = dh;
    }
    this.prev = out;
    return out;
  }
}
