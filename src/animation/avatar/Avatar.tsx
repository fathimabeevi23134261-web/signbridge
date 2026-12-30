import { AVATAR_HAND_SCALE } from "../hand-poses/geometry";
import { getShape } from "../hand-poses/shapes";
import type { FaceState, HeadKey, ResolvedHand, ResolvedPose } from "../types";
import { Cuff, HandShapeDrawing, RIG } from "./Hand";
import { r3 } from "./round";

export { AVATAR_HAND_SCALE };

// Layered SVG rig: torso, neck, head (with discrete facial states), two
// two-bone arms solved with simple IK, and procedural hands.

export const STAGE = { w: 480, h: 420 };
const SHOULDER_R = { x: 176, y: 222 }; // signer's right = viewer's left
const SHOULDER_L = { x: 304, y: 222 };
const UPPER = 92;
const FORE = 90;

type Pt = { x: number; y: number };

/** Two-bone IK: returns the elbow, preferring an elbow that hangs low and outward. */
function solveElbow(s: Pt, t: Pt): Pt {
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const raw = Math.hypot(dx, dy) || 1;
  const d = Math.min(Math.max(raw, Math.abs(UPPER - FORE) + 1), UPPER + FORE - 0.5);
  const base = Math.atan2(dy, dx);
  const a = Math.acos((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d));
  const cands = [base + a, base - a].map((ang) => ({ x: s.x + Math.cos(ang) * UPPER, y: s.y + Math.sin(ang) * UPPER }));
  const score = (p: Pt) => p.y + Math.abs(p.x - STAGE.w / 2) * 0.6;
  return score(cands[0]) >= score(cands[1]) ? cands[0] : cands[1];
}

function Arm({ shoulder, hand }: { shoulder: Pt; hand: ResolvedHand }) {
  const e = solveElbow(shoulder, hand);
  // three-quarter sleeve: it ends a little below the elbow
  const c = { x: e.x + (hand.x - e.x) * 0.36, y: e.y + (hand.y - e.y) * 0.36 };
  const d = `M ${shoulder.x} ${shoulder.y} L ${e.x} ${e.y} L ${c.x} ${c.y}`;
  const bare = `M ${e.x} ${e.y} L ${hand.x} ${hand.y}`;
  return (
    <g>
      <path d={bare} fill="none" stroke={RIG.line} strokeWidth={26.5} strokeLinecap="round" />
      <path d={bare} fill="none" stroke={RIG.skin} strokeWidth={22} strokeLinecap="round" />
      <path d={d} fill="none" stroke={RIG.shirtLine} strokeWidth={33.5} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={RIG.shirt} strokeWidth={29} strokeLinecap="round" strokeLinejoin="round" />
      {/* soft highlight along the sleeve keeps overlapping arms readable */}
      <path d={d} fill="none" stroke="#ffffff" strokeOpacity={0.08} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" transform="translate(-4 -4)" />
    </g>
  );
}

export function PlacedHand({ hand, side, baseScale, longCuff = false }: { hand: ResolvedHand; side: "right" | "left"; baseScale: number; longCuff?: boolean }) {
  const s = baseScale * hand.scale;
  const sideSign = side === "left" ? -1 : 1;
  const faceSign = hand.facing === "back" ? -1 : 1;
  const sx = s * sideSign * faceSign * hand.flip;
  const a = getShape(hand.shapeA);
  const b = getShape(hand.shapeB);
  return (
    <g transform={`translate(${r3(hand.x)} ${r3(hand.y)}) rotate(${r3(hand.rot)})`}>
      {longCuff && (
        <g transform={`scale(${s} ${s})`}>
          <Cuff long narrow={hand.facing === "side"} />
        </g>
      )}
      <g transform={`scale(${sx} ${s})`}>
        {!longCuff && <Cuff narrow={hand.facing === "side"} />}
        {a.id === b.id || hand.mix <= 0 ? (
          <HandShapeDrawing shape={a} facing={hand.facing} />
        ) : hand.mix >= 1 ? (
          <HandShapeDrawing shape={b} facing={hand.facing} />
        ) : (
          <>
            <g opacity={1 - hand.mix}>
              <HandShapeDrawing shape={a} facing={hand.facing} />
            </g>
            <g opacity={hand.mix}>
              <HandShapeDrawing shape={b} facing={hand.facing} />
            </g>
          </>
        )}
      </g>
    </g>
  );
}

// Facial states are drawing states. Which one a sign uses must come from an
// ISL reference: e.g. wh-questions are commonly described with lowered brows,
// yes/no questions with raised brows, but each clip still needs review.
const BROWS: Record<FaceState, string> = {
  neutral: "M 216 95 Q 225 92 233 95 M 247 95 Q 255 92 264 95",
  smile: "M 216 94 Q 225 90 233 94 M 247 94 Q 255 90 264 94",
  "brows-up": "M 216 89 Q 225 84 233 88 M 247 88 Q 255 84 264 89",
  concern: "M 216 96 Q 225 94 233 90 M 247 90 Q 255 94 264 96",
  // lowered and drawn together (furrowed)
  "brows-down": "M 216 95 Q 225 95 234 99 M 246 99 Q 255 95 264 95",
  // inner ends raised, outer ends dropped
  sad: "M 216 97 Q 224 95 233 90 M 247 90 Q 256 95 264 97",
  // raised high and pulled together
  fear: "M 216 89 Q 224 84 233 86 M 247 86 Q 256 84 264 89",
  // sharp inward V
  anger: "M 216 92 L 234 100 M 246 100 L 264 92",
  "eyes-closed": "M 216 95 Q 225 93 233 95 M 247 95 Q 255 93 264 95",
};
const MOUTH: Record<FaceState, string> = {
  neutral: "M 230 134 Q 240 136 250 134",
  smile: "M 227 130 Q 240 143 253 130",
  "brows-up": "M 232 134 Q 240 138 248 134",
  concern: "M 230 137 Q 240 131 250 137",
  "brows-down": "M 231 135 Q 240 134 249 135",
  sad: "M 229 139 Q 240 130 251 139",
  fear: "M 233 133 Q 240 127 247 133 Q 247 142 240 142 Q 233 142 233 133 Z",
  anger: "M 229 137 Q 240 133 251 137",
  "eyes-closed": "M 232 135 Q 240 137 248 135",
};
const EYE_RY: Partial<Record<FaceState, number>> = { fear: 5.4, anger: 3.2, "brows-down": 3.6, sad: 3.8 };

function Face({ state }: { state: FaceState }) {
  const ry = EYE_RY[state] ?? 4.2;
  return (
    <g fill="none" stroke={RIG.line} strokeWidth={RIG.stroke} strokeLinecap="round">
      <path d={BROWS[state]} />
      {state === "eyes-closed" ? (
        <path d="M 219 107 Q 225 111 231 107 M 249 107 Q 255 111 261 107" />
      ) : (
        <>
          {[225, 255].map((x) => (
            <g key={x} stroke="none">
              <ellipse cx={x} cy={107} rx={7} ry={ry * 1.35} fill="#ffffff" />
              <ellipse cx={x} cy={107} rx={4.3} ry={Math.min(4.6, ry * 1.25)} fill={RIG.iris} />
              <circle cx={x} cy={107} r={2.1} fill={RIG.line} />
              <circle cx={x - 1.4} cy={105.4} r={1} fill="#ffffff" />
              <path d={`M ${x - 8} ${107 - ry * 0.7} Q ${x} ${107 - ry * 2} ${x + 8} ${107 - ry * 0.7}`} fill="none" stroke={RIG.line} />
            </g>
          ))}
        </>
      )}
      <path d="M 240 110 L 237 122 L 242 123" strokeOpacity={0.55} strokeWidth={1.6} />
      <path d={MOUTH[state]} stroke={RIG.lips} strokeWidth={3} />
    </g>
  );
}

function Head({ face, head }: { face: FaceState; head: HeadKey }) {
  return (
    <g transform={`translate(${r3(head.dx)} ${r3(head.dy)}) rotate(${r3(head.rot)} 240 150)`}>
      {/* chin-length bob, behind the face */}
      <path d="M 240 50 Q 186 50 185 108 Q 183 146 196 168 Q 214 172 222 160 L 258 160 Q 266 172 284 168 Q 297 146 295 108 Q 294 50 240 50 Z" fill={RIG.hair} stroke={RIG.line} strokeWidth={RIG.stroke} strokeLinejoin="round" />
      <ellipse cx={240} cy={108} rx={41} ry={49} fill={RIG.skin} stroke={RIG.line} strokeWidth={RIG.stroke} />
      <path
        d="M 197 122 Q 186 56 240 53 Q 294 56 283 122 Q 280 88 256 68 Q 232 90 208 92 Q 199 102 197 122 Z"
        fill={RIG.hair}
        stroke={RIG.line}
        strokeWidth={RIG.stroke}
        strokeLinejoin="round"
      />
      <Face state={face} />
    </g>
  );
}

function Body() {
  return (
    <g stroke={RIG.line} strokeWidth={RIG.stroke} strokeLinejoin="round">
      <rect x={225} y={140} width={30} height={52} fill={RIG.skin} />
      <path d="M 154 240 Q 158 206 208 196 L 272 196 Q 322 206 326 240 Q 326 290 312 330 Q 308 360 322 404 L 322 420 L 158 420 L 158 404 Q 172 360 168 330 Q 154 290 154 240 Z" fill={RIG.torso} stroke={RIG.shirtLine} />
      <path d="M 158 408 Q 240 416 322 408 L 322 422 L 158 422 Z" fill={RIG.jeans} stroke={RIG.line} />
      {/* V-neck with a vest under it */}
      <path d="M 208 196 L 240 280 L 272 196 Z" fill={RIG.vest} stroke={RIG.shirtLine} />
      <path d="M 209.5 197 L 226 240 Q 240 250 254 240 L 270.5 197 Z" fill={RIG.skin} stroke="none" />
      <path d="M 226 150 L 226 194 Q 240 206 254 194 L 254 150 Z" fill={RIG.skin} stroke="none" />
    </g>
  );
}

export function Trail({ points, progress }: { points: Pt[]; progress: number }) {
  if (points.length < 2) return null;
  const d = points.map((p, i) => `${i ? "L" : "M"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const upto = Math.max(1, Math.round(progress * (points.length - 1)));
  const done = points
    .slice(0, upto + 1)
    .map((p, i) => `${i ? "L" : "M"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const end = points[points.length - 1];
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
      <path d={d} stroke="#8b65e9" strokeOpacity={0.22} strokeWidth={3} strokeDasharray="2 7" />
      <path d={done} stroke="#8b65e9" strokeOpacity={0.55} strokeWidth={3} />
      <circle cx={end.x} cy={end.y} r={4.5} fill="#8b65e9" fillOpacity={0.35} />
    </g>
  );
}

/** Renders a resolved pose in either the half-body avatar or close-up hand view. */
export function Rig({ pose, trail }: { pose: ResolvedPose; trail?: { points: Pt[]; progress: number } | null }) {
  if (pose.view === "closeup") {
    return (
      <g>
        <PlacedHand hand={pose.right} side="right" baseScale={1} longCuff />
      </g>
    );
  }
  return (
    <g>
      <Body />
      <Head face={pose.face} head={pose.head} />
      {trail && <Trail points={trail.points} progress={trail.progress} />}
      {pose.left && <Arm shoulder={SHOULDER_L} hand={pose.left} />}
      <Arm shoulder={SHOULDER_R} hand={pose.right} />
      {pose.left && <PlacedHand hand={pose.left} side="left" baseScale={AVATAR_HAND_SCALE} />}
      <PlacedHand hand={pose.right} side="right" baseScale={AVATAR_HAND_SCALE} />
    </g>
  );
}
