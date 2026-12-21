import type { Pt } from "./hand-poses/geometry";

// Named locations on the avatar, in 480x420 stage coordinates, for placing
// hands relative to the body ("fingertips at the chin", "fist on the chest").
// The signer faces the viewer: the signer's right side is on the viewer's
// left, so `*R` locations have the smaller x. Locations on the head assume
// the head at rest (head movement is small and is not added here).
export const BODY = {
  headTop: { x: 240, y: 62 },
  forehead: { x: 240, y: 84 },
  templeR: { x: 207, y: 92 },
  templeL: { x: 273, y: 92 },
  eyeR: { x: 225, y: 107 },
  eyeL: { x: 255, y: 107 },
  nose: { x: 240, y: 119 },
  cheekR: { x: 213, y: 124 },
  cheekL: { x: 267, y: 124 },
  earR: { x: 199, y: 112 },
  earL: { x: 281, y: 112 },
  mouth: { x: 240, y: 134 },
  chin: { x: 240, y: 152 },
  neck: { x: 240, y: 178 },
  shoulderR: { x: 176, y: 222 },
  shoulderL: { x: 304, y: 222 },
  chestR: { x: 212, y: 258 },
  chest: { x: 240, y: 262 },
  chestL: { x: 268, y: 258 },
  stomach: { x: 240, y: 330 },
  /** Signing space in front of the chest, where most neutral-space signs happen. */
  neutral: { x: 240, y: 300 },
} satisfies Record<string, Pt>;

export type BodyLocation = keyof typeof BODY;
