import { Vector3 } from "three";
import { surfaceZ } from "./kinematics";

// Moves a hand from the body the clips were made for (kinematics.ts) to the
// character of HeroRig.ts, who is a little smaller. What a sign means depends on
// where the hand is on the body and what it touches, so places are matched
// feature by feature (mouth to mouth, chest to chest), not by one scale.

/** Heights on the clips' body and on the character: hip, shoulder, neck, chin, mouth, eyes, crown. */
const HEIGHTS: [number, number][] = [
  [0, 20],
  [198, 198],
  [240, 222],
  [260, 232],
  [281, 245],
  [315, 271],
  [362, 318],
];
const DEPTH = 0.85;

export function mapHeight(y: number): number {
  let i = 1;
  while (i < HEIGHTS.length - 1 && y > HEIGHTS[i][0]) i++;
  const [a, b] = [HEIGHTS[i - 1], HEIGHTS[i]];
  return a[1] + ((y - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
}
/** Sideways: the body is narrower, beside it distances are kept. */
export const mapSide = (x: number) => Math.sign(x) * (Math.abs(x) < 60 ? 0.8 * Math.abs(x) : Math.abs(x) - 12);

/** Depth of the front of the character at (x, y), 0 beside it. */
export type Surface = (x: number, y: number) => number;

export function mapPoint(p: Vector3, surface: Surface): Vector3 {
  const x = mapSide(p.x);
  const y = mapHeight(p.y);
  return new Vector3(x, y, surface(x, y) + (p.z - surfaceZ(p.x, p.y)) * DEPTH);
}

/** The same named points on the clip's hand and on the character's. */
export interface HandPoints {
  /** on the clips' body */
  from: Vector3[];
  /** on the character: relative to its wrist */
  offset: Vector3[];
}

/**
 * Where the character's wrist goes. Every point of the hand asks for its own
 * place; points that touch or nearly touch the body, or the other hand, decide.
 */
export function placeWrist(hand: HandPoints, surface: Surface, other?: { from: Vector3[]; at: Vector3[] }, touch?: { point: number; left?: number; amount: number }): Vector3 {
  const sum = new Vector3();
  let total = 0;
  const ask = (place: Vector3, i: number, w: number) => {
    sum.addScaledVector(place.sub(hand.offset[i]), w);
    total += w;
  };
  hand.from.forEach((p, i) => {
    const gap = Math.max(0, p.z - surfaceZ(p.x, p.y));
    ask(mapPoint(p, surface), i, 0.002 + (surfaceZ(p.x, p.y) > 0 ? Math.exp(-gap / 3) : 0));
    other?.from.forEach((q, j) => ask(p.clone().sub(q).multiplyScalar(DEPTH).add(other.at[j]), i, 4 * Math.exp(-p.distanceTo(q) / 3)));
  });
  const place = sum.divideScalar(total);
  if (!touch) return place;
  // a declared contact is exact: this one point goes where it belongs
  const p = hand.from[touch.point];
  const near = other?.from.map((q, j) => ({ j, d: p.distanceTo(q) })).sort((a, b) => a.d - b.d)[0];
  const j = touch.left ?? (near && near.d < 24 ? near.j : undefined);
  const goal = other && j !== undefined ? (touch.left === undefined ? p.clone().sub(other.from[j]).multiplyScalar(DEPTH) : new Vector3()).add(other.at[j]) : mapPoint(p, surface);
  return place.lerp(goal.sub(hand.offset[touch.point]), touch.amount);
}
