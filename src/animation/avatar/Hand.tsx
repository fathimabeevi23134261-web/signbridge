import { fingerGeom, frontTouchRing, thumbGeom, type Seg } from "../hand-poses/geometry";
import type { Facing, FingerState, HandShape } from "../types";
import { r3 } from "./round";

// Procedural vector hand. Local space: wrist at (0,0), fingers point up (-y).
// Drawn as the signer's RIGHT hand with the palm toward the viewer; the
// thumb therefore sits on the viewer's right (+x). Left hands and back-facing
// hands are produced by mirroring this drawing. Positions come from
// hand-poses/geometry.ts, which the contact-point helpers share.

export const RIG = {
  skin: "#f5c3a8",
  skinPalm: "#fbd6c3",
  skinBack: "#e8ad8f",
  line: "#2a221d",
  // Red V-neck top; sleeves a step lighter than the torso so the arms always
  // separate clearly from the body.
  torso: "#a80f1b",
  shirt: "#cf1f2c",
  shirtLine: "#5c0810",
  vest: "#f0383d",
  jeans: "#2f4154",
  hair: "#8a5732",
  iris: "#4f7f45",
  lips: "#c9605a",
  stroke: 2.25,
};

const stroke = {
  stroke: RIG.line,
  strokeWidth: RIG.stroke,
  vectorEffect: "non-scaling-stroke" as const,
  strokeLinejoin: "round" as const,
};
const fine = { stroke: RIG.line, strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const };

function segFrame(s: Seg) {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  return { len: Math.hypot(dx, dy), deg: (Math.atan2(dx, -dy) * 180) / Math.PI };
}

/** A rounded bar along a segment, with optional details drawn in its local frame (0,0 = start, -len = end). */
function Bar({ seg, fill, children }: { seg: Seg; fill: string; children?: (len: number) => React.ReactNode }) {
  const { len, deg } = segFrame(seg);
  return (
    <g transform={`translate(${r3(seg.a.x)} ${r3(seg.a.y)}) rotate(${r3(deg)})`}>
      <rect x={-seg.w / 2} y={-len} width={seg.w} height={len} rx={seg.w / 2} fill={fill} {...stroke} />
      {children?.(len)}
    </g>
  );
}

function Finger({ i, state, spread, facing, fill }: { i: number; state: FingerState; spread: boolean; facing: Facing; fill: string }) {
  const g = fingerGeom(i, state, spread, facing);
  const last = g.segs.length - 1;
  return (
    <g>
      {g.segs.map((s, k) => (
        <Bar key={k} seg={s} fill={fill}>
          {(len) => {
            if (facing === "side" || k !== last) return null;
            const w = s.w;
            if (state === "ext" && facing === "back")
              return <rect x={-w / 2 + 2.2} y={-len + 2.2} width={w - 4.4} height={6.5} rx={2.5} fill="#f1d3bd" {...fine} />;
            if (state === "ext" && facing === "palm")
              return <path d={`M ${-w / 2 + 2} ${-g.len * 0.45 - 10} h ${w - 4}`} {...fine} strokeOpacity={0.35} />;
            // curved / hooked fingers bend toward the palm: the fingertip pad
            // shows on the palm side, a knuckle crease on the back
            if ((state === "curve" || state === "hook") && facing === "palm")
              return <ellipse cx={0} cy={-len + w * 0.55} rx={w * 0.32} ry={w * 0.28} fill={RIG.skin} {...fine} strokeOpacity={0.5} />;
            if ((state === "curve" || state === "hook" || state === "bent") && facing === "back")
              return <path d={`M ${-w / 2 + 2} ${-len + 5} q ${w / 2 - 2} 2.5 ${w - 4} 0`} fill="none" {...fine} strokeOpacity={0.45} />;
            return null;
          }}
        </Bar>
      ))}
    </g>
  );
}

function Thumb({ shape, facing, fill }: { shape: HandShape; facing: Facing; fill: string }) {
  const g = thumbGeom(shape, facing);
  return (
    <g>
      {g.segs.map((s, k) => (
        <Bar key={k} seg={s} fill={fill} />
      ))}
    </g>
  );
}

/** Thumb-edge profile: fingers stack behind one another, the palm surface faces +x. */
function SideDrawing({ shape }: { shape: HandShape }) {
  const fill = RIG.skin;
  return (
    <g>
      {[3, 2, 1, 0].map((i) => (
        <Finger key={i} i={i} state={shape.fingers[i]} spread={false} facing="side" fill={i === 0 ? fill : RIG.skinBack} />
      ))}
      <rect x={-10} y={-50} width={20} height={54} rx={9} fill={fill} {...stroke} />
      {/* palm surface edge */}
      <path d="M 7 -44 L 7 -4" fill="none" {...fine} strokeOpacity={0.3} />
      <Thumb shape={shape} facing="side" fill={RIG.skinPalm} />
    </g>
  );
}

/** One complete handshape drawing in local space. */
/** Closed ring formed by a fingertip touching the thumb tip, front view. */
function TouchRing({ shape, fill }: { shape: HandShape; fill: string }) {
  const r = frontTouchRing(shape);
  return (
    <g fill="none">
      <ellipse cx={r.c.x} cy={r.c.y} rx={r.rx} ry={r.ry} stroke={RIG.line} strokeWidth={8 + RIG.stroke} />
      <ellipse cx={r.c.x} cy={r.c.y} rx={r.rx} ry={r.ry} stroke={fill} strokeWidth={8} />
      {/* where the two pads meet */}
      <path d={`M ${r.contact.x} ${r.contact.y - 4} v 8`} {...fine} strokeOpacity={0.45} />
    </g>
  );
}

export function HandShapeDrawing({ shape, facing }: { shape: HandShape; facing: Facing }) {
  if (facing === "side") return <SideDrawing shape={shape} />;
  const fill = facing === "palm" ? RIG.skinPalm : RIG.skinBack;
  const thumbBehind = facing === "back" && shape.thumb !== "across";
  const order = [3, 2, 1, 0];
  const ring = shape.thumb === "touch";
  const ringFinger = ring ? (shape.touches ?? 0) : -1;
  return (
    <g>
      {thumbBehind && <Thumb shape={shape} facing={facing} fill={fill} />}
      {/* extended, bent, curved and hooked fingers sit behind the palm edge */}
      {order.map((i) =>
        shape.fingers[i] !== "curl" && i !== ringFinger ? <Finger key={i} i={i} state={shape.fingers[i]} spread={shape.spread} facing={facing} fill={fill} /> : null,
      )}
      {ring && facing === "back" && <TouchRing shape={shape} fill={fill} />}
      <rect x={-22} y={-50} width={44} height={54} rx={12} fill={fill} {...stroke} />
      {facing === "palm" ? (
        <path
          d="M -15 -26 Q -2 -20 14 -30 M -14 -14 Q 0 -8 12 -16"
          fill="none"
          stroke={RIG.line}
          strokeOpacity={0.3}
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <path d="M -8 -10 L -12 -40 M 4 -10 L 4 -42" fill="none" stroke={RIG.line} strokeOpacity={0.18} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
      )}
      {/* curled fingers fold over the palm */}
      {order.map((i) => (shape.fingers[i] === "curl" ? <Finger key={`c${i}`} i={i} state="curl" spread={false} facing={facing} fill={fill} /> : null))}
      {!thumbBehind && <Thumb shape={shape} facing={facing} fill={fill} />}
      {ring && facing === "palm" && <TouchRing shape={shape} fill={fill} />}
    </g>
  );
}

/** Sleeve cuff drawn under the wrist, in hand-local space. */
export function Cuff({ long = false, narrow = false }: { long?: boolean; narrow?: boolean }) {
  const half = narrow ? 13 : 19;
  return (
    <rect
      x={-half}
      y={-6}
      width={half * 2}
      height={long ? 400 : 26}
      rx={8}
      fill={RIG.skin}
      stroke={RIG.line}
      strokeWidth={RIG.stroke}
      vectorEffect="non-scaling-stroke"
    />
  );
}
