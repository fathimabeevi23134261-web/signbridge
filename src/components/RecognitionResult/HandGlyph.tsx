import { HandShapeDrawing } from "@/animation/avatar/Hand";
import { getShape } from "@/animation/hand-poses/shapes";

/** Gesture class -> handshape drawn by the same rig as the animations. */
export const GESTURE_SHAPE: Record<string, string> = {
  one: "index",
  two: "two",
  three: "three",
  four: "four",
  five: "open",
  good: "thumbUp",
};

export function HandGlyph({ gesture, size = 44 }: { gesture: string; size?: number }) {
  const shape = getShape(GESTURE_SHAPE[gesture] ?? "flat");
  return (
    <svg width={size} height={size} viewBox="-48 -100 96 108" aria-hidden="true" className="shrink-0">
      <HandShapeDrawing shape={shape} facing="palm" />
    </svg>
  );
}
