// Landmark -> feature conversion. MediaPipe gives 21 points per hand in
// normalised image coordinates. We translate to the wrist, scale by palm size
// and mirror left hands so features describe the handshape, not where the hand
// is in the frame or how far it is from the camera.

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
 * @param raw 21 landmarks (normalised image coords)
 * @param aspect video width / height, to make x and y isotropic
 * @param isLeft whether MediaPipe reported a left hand (mirrored to canonical)
 */
export function analyseHand(raw: Pt3[], aspect: number, isLeft: boolean): HandAnalysis {
  const p = raw.map((l) => ({ x: l.x * aspect, y: l.y, z: l.z * aspect }));
  const wrist = p[0];
  const scale = dist(wrist, p[9]) || 1;

  const fingers = FINGER_JOINTS.map(([mcp, pip, dip, tip]) => {
    const bend = angleDeg(sub(p[pip], p[mcp]), sub(p[dip], p[pip])) + angleDeg(sub(p[dip], p[pip]), sub(p[tip], p[dip]));
    const reach = dist(wrist, p[tip]) / (dist(wrist, p[pip]) || 1);
    // straight finger: small total bend and tip clearly further out than the PIP joint
    return sigmoid((75 - bend) / 12) * 0.6 + sigmoid((reach - 1.12) / 0.06) * 0.4;
  }) as [number, number, number, number];

  const thumbBend = angleDeg(sub(p[3], p[2]), sub(p[4], p[3]));
  const thumbStraight = sigmoid((45 - thumbBend) / 10);
  const thumbAway = dist(p[4], p[5]) / scale; // tip distance from index knuckle
  const thumbTipOut = dist(p[4], p[9]) / scale; // tip distance from palm centre line
  // thumb spread out to the side, away from the palm (open hand)
  const thumb = thumbStraight * sigmoid((thumbAway - 0.5) / 0.08) * sigmoid((thumbTipOut - 0.6) / 0.08);
  // thumb raised: straight, pointing up in the image, tip above every fingertip
  const tv = sub(p[4], p[2]);
  const tl = Math.hypot(tv.x, tv.y) || 1;
  const pointsUp = sigmoid((-tv.y / tl - 0.65) / 0.08);
  const highestFingertip = Math.min(p[8].y, p[12].y, p[16].y, p[20].y);
  const above = sigmoid(((highestFingertip - p[4].y) / scale - 0.15) / 0.06);
  const thumbUp = thumbStraight * pointsUp * above;

  const mirror = isLeft ? -1 : 1;
  const coords: number[] = [];
  for (let i = 1; i < 21; i++) {
    coords.push(((p[i].x - wrist.x) / scale) * mirror, (p[i].y - wrist.y) / scale);
  }
  return { fingers, thumb, thumbUp, vector: [...coords, ...fingers.map((f) => f * 2), thumb * 2, thumbUp * 2] };
}
