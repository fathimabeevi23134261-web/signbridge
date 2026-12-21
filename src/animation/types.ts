// Data model for the 2D sign animation system. Every sign is plain data:
// a list of keyframes over a reusable rig. One generic player interprets it.

/**
 * Finger states, from straight to fully folded:
 * - ext: straight
 * - bent: bent at the knuckle only (flat-bent hand)
 * - curve: gently curved along its length (C / cupped hand)
 * - hook: middle and end joints bent, knuckle straight (claw / X)
 * - curl: folded into the palm
 */
export type FingerState = "ext" | "bent" | "curve" | "hook" | "curl";
/**
 * Thumb states:
 * - side: relaxed beside the hand · out: spread away · up: raised
 * - across: folded over the palm · alongside: pressed against the side of a fist
 * - opposed: curved opposite the fingers (C) · touch: tip meets a fingertip (O, pinch)
 */
export type ThumbState = "side" | "out" | "up" | "across" | "alongside" | "opposed" | "touch";

/** A handshape: per-finger state, thumb state and finger spread. */
export interface HandShape {
  id: string;
  name: string;
  fingers: [FingerState, FingerState, FingerState, FingerState]; // index, middle, ring, pinky
  thumb: ThumbState;
  spread: boolean;
  /** For thumb "touch": the finger the thumb tip meets (0 = index). */
  touches?: 0 | 1 | 2 | 3;
}

/** Which side of the hand faces the viewer. "side" = thumb-edge profile view. */
export type Facing = "palm" | "back" | "side";

/** Pose of one hand in stage coordinates (wrist position, fingers-up = rot 0). */
export interface HandKey {
  x: number;
  y: number;
  rot: number; // degrees, clockwise
  shape: string; // HandShape id
  facing: Facing;
  scale?: number;
}

/**
 * Non-manual facial states. These are drawing states only: which one an ISL
 * sign needs must come from a reference, not from this list.
 */
export type FaceState = "neutral" | "smile" | "brows-up" | "concern" | "brows-down" | "sad" | "fear" | "anger" | "eyes-closed";
export const FACE_STATES: FaceState[] = ["neutral", "smile", "brows-up", "concern", "brows-down", "sad", "fear", "anger", "eyes-closed"];

export interface HeadKey {
  rot: number;
  dx: number;
  dy: number;
}

export type Ease = "inOut" | "out" | "linear";

export interface Keyframe {
  t: number; // ms from the start of the clip
  right: HandKey; // signer's dominant hand
  left: HandKey | null; // null = rest at side
  face: FaceState;
  head: HeadKey;
  ease?: Ease; // easing used to arrive at this keyframe
}

export type SignView = "closeup" | "avatar";
export const SIGN_CATEGORIES = [
  "alphabet",
  "number",
  "greeting",
  "daily",
  "food",
  "emergency",
  "emotion",
  "family",
  "question",
  "common",
] as const;
export type SignCategory = (typeof SIGN_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<SignCategory, string> = {
  alphabet: "Alphabet",
  number: "Numbers",
  greeting: "Greetings",
  daily: "Daily communication",
  food: "Food and water",
  emergency: "Emergency and safety",
  emotion: "Emotions",
  family: "Family and relationships",
  question: "Questions",
  common: "Common words",
};

/** static = one held configuration; dynamic = the movement is part of the sign. */
export type SignMotion = "static" | "dynamic";

export interface SignClip {
  id: string;
  gloss: string; // conventional upper-case gloss
  label: string; // human readable label
  category: SignCategory;
  motion: SignMotion;
  view: SignView;
  twoHanded: boolean;
  /**
   * Id of the webcam gesture class that recognises this sign, if any.
   * Having an animation never implies camera recognition.
   */
  recognitionClass?: string;
  /**
   * Where the authored movement came from. None of these is a review:
   * - legacy: first prototype, authored for visual clarity
   * - iconic: a widely used gesture in India that ISL is commonly described as sharing
   * - recalled: from general descriptions of ISL, lower certainty
   * - illustrated: matches an illustration in a published ISL source (see sourceNote)
   * - ai-generated: written by Gemini at runtime (never part of the curated library)
   */
  authoringBasis: "legacy" | "iconic" | "recalled" | "illustrated" | "ai-generated";
  /** For ai-generated clips: generator version, so outdated stored signs are regenerated. */
  genVersion?: number;
  /** Citation for the published source an "illustrated" clip follows. */
  sourceNote?: string;
  /** Intended contacts, checked by tests: a point on the right hand touches a body location or a point on the left hand. */
  contacts?: SignContact[];
  trail: boolean; // draw a faint motion path for the dominant hand
  /** What the viewer should see: handshape, location, movement. */
  description: string;
  keyframes: Keyframe[];
}

export type HandPointName = "index" | "middle" | "ring" | "pinky" | "thumb" | "palm" | "wrist";
export interface SignContact {
  /** Keyframe time (ms) at which the contact holds. */
  t: number;
  right: HandPointName;
  /** A stage position (body location) or a point on the left hand. */
  target: { x: number; y: number } | { left: HandPointName };
}

/** A compiled, absolute-time keyframe produced by the sequence builder. */
export interface TimelineKey extends Keyframe {
  view: SignView;
  clipIndex: number;
}

export interface CompiledTimeline {
  keys: TimelineKey[];
  clips: { clip: SignClip; start: number; end: number }[];
  duration: number;
}

/** Fully resolved pose at a moment in time, ready for rendering. */
export interface ResolvedHand {
  x: number;
  y: number;
  rot: number;
  scale: number;
  shapeA: string;
  shapeB: string;
  mix: number; // 0 = shapeA, 1 = shapeB
  facing: Facing;
  flip: number; // horizontal squash 0..1 used while turning the hand over
}

export interface ResolvedPose {
  view: SignView;
  right: ResolvedHand;
  left: ResolvedHand | null;
  face: FaceState;
  head: HeadKey;
}
