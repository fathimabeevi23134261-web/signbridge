import type { HandShape } from "../types";

// Hand pose library. These are generic hand configurations the rig can draw.
// A handshape existing here says nothing about which ISL sign uses it: each
// sign clip that uses one must still be checked against an ISL reference.
export const HAND_SHAPES: Record<string, HandShape> = {
  // ---- original set (used by the first 13 clips) ----
  flat: { id: "flat", name: "Flat hand, fingers together", fingers: ["ext", "ext", "ext", "ext"], thumb: "side", spread: false },
  open: { id: "open", name: "Open hand, fingers spread", fingers: ["ext", "ext", "ext", "ext"], thumb: "out", spread: true },
  fist: { id: "fist", name: "Closed fist", fingers: ["curl", "curl", "curl", "curl"], thumb: "across", spread: false },
  index: { id: "index", name: "Index finger extended", fingers: ["ext", "curl", "curl", "curl"], thumb: "across", spread: false },
  two: { id: "two", name: "Index and middle extended and spread (V)", fingers: ["ext", "ext", "curl", "curl"], thumb: "across", spread: true },
  three: { id: "three", name: "Index, middle and ring extended", fingers: ["ext", "ext", "ext", "curl"], thumb: "across", spread: true },
  four: { id: "four", name: "Four fingers extended, thumb folded", fingers: ["ext", "ext", "ext", "ext"], thumb: "across", spread: true },
  thumbUp: { id: "thumbUp", name: "Fist with thumb raised", fingers: ["curl", "curl", "curl", "curl"], thumb: "up", spread: false },
  bent: { id: "bent", name: "Bent flat hand", fingers: ["bent", "bent", "bent", "bent"], thumb: "side", spread: false },

  // ---- Batch 1 additions ----
  fistThumbSide: { id: "fistThumbSide", name: "Fist, thumb pressed along the side", fingers: ["curl", "curl", "curl", "curl"], thumb: "alongside", spread: false },
  cShape: { id: "cShape", name: "C hand: fingers curved together, thumb opposed", fingers: ["curve", "curve", "curve", "curve"], thumb: "opposed", spread: false },
  oShape: { id: "oShape", name: "O hand: curved fingers meet the thumb tip", fingers: ["curve", "curve", "curve", "curve"], thumb: "touch", spread: false, touches: 0 },
  flatO: { id: "flatO", name: "Flat O: straight fingers bent at the knuckle, tips on the thumb", fingers: ["bent", "bent", "bent", "bent"], thumb: "touch", spread: false, touches: 1 },
  cupped: { id: "cupped", name: "Cupped open hand: fingers curved and spread", fingers: ["curve", "curve", "curve", "curve"], thumb: "out", spread: true },
  claw: { id: "claw", name: "Claw: fingers hooked and spread", fingers: ["hook", "hook", "hook", "hook"], thumb: "opposed", spread: true },
  lShape: { id: "lShape", name: "L hand: index up, thumb out", fingers: ["ext", "curl", "curl", "curl"], thumb: "out", spread: false },
  yShape: { id: "yShape", name: "Y hand: thumb and little finger out", fingers: ["curl", "curl", "curl", "ext"], thumb: "out", spread: true },
  pinkyUp: { id: "pinkyUp", name: "Little finger extended", fingers: ["curl", "curl", "curl", "ext"], thumb: "across", spread: false },
  twoTogether: { id: "twoTogether", name: "Index and middle extended together", fingers: ["ext", "ext", "curl", "curl"], thumb: "across", spread: false },
  bentV: { id: "bentV", name: "Bent V: index and middle hooked and spread", fingers: ["hook", "hook", "curl", "curl"], thumb: "across", spread: true },
  hookIndex: { id: "hookIndex", name: "Hooked index finger", fingers: ["hook", "curl", "curl", "curl"], thumb: "across", spread: false },
  pinch: { id: "pinch", name: "Pinch: index tip meets thumb tip, others folded", fingers: ["curve", "curl", "curl", "curl"], thumb: "touch", spread: false, touches: 0 },
  ringPinch: { id: "ringPinch", name: "Index-thumb ring, other fingers extended", fingers: ["curve", "ext", "ext", "ext"], thumb: "touch", spread: true, touches: 0 },
  threeThumb: { id: "threeThumb", name: "Thumb, index and middle extended", fingers: ["ext", "ext", "curl", "curl"], thumb: "out", spread: true },

  // ---- Batch 2 addition ----
  // A finger pointing straight at the viewer looks short (foreshortened) in a
  // front view; drawn as an index bent at the knuckle, others folded.
  pointForward: { id: "pointForward", name: "Index pointing toward the viewer (foreshortened)", fingers: ["bent", "curl", "curl", "curl"], thumb: "across", spread: false },
};

export function getShape(id: string): HandShape {
  return HAND_SHAPES[id] ?? HAND_SHAPES.flat;
}
