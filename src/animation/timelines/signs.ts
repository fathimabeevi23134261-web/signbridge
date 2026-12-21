import { placeHand, type HandPoint, type Pt } from "../hand-poses/geometry";
import type { Facing, FaceState, HandKey, HeadKey, Keyframe, SignClip } from "../types";

// Authored sign clips. Coordinates are in the 480x420 stage, wrist position,
// rot 0 = fingers pointing up. The signer's right hand appears on the
// viewer's left (the signer faces the viewer).
//
// VALIDATION: every clip below is UNVERIFIED prototype content. Movements
// were authored to be visually clear, not copied from a checked ISL source.
// Each must be compared against a reliable ISL reference (for example the
// ISLRTC ISL dictionary) or reviewed by an ISL-competent person, then marked
// as reviewed in the Vocabulary screen. See docs/ANIMATION_CATALOGUE.md.

// Arms hang almost straight at the sides; hands rest at the bottom edge.
export const REST_RIGHT: HandKey = { x: 160, y: 392, rot: 176, shape: "flat", facing: "back" };
export const REST_LEFT: HandKey = { x: 320, y: 392, rot: -176, shape: "flat", facing: "back" };
const HEAD0: HeadKey = { rot: 0, dx: 0, dy: 0 };

function k(t: number, right: HandKey, opts: { left?: HandKey | null; face?: FaceState; head?: Partial<HeadKey>; ease?: Keyframe["ease"] } = {}): Keyframe {
  return {
    t,
    right,
    left: opts.left ?? null,
    face: opts.face ?? "neutral",
    head: { ...HEAD0, ...opts.head },
    ease: opts.ease,
  };
}

const h = (x: number, y: number, rot: number, shape: string, facing: HandKey["facing"] = "palm", scale = 1): HandKey => ({ x, y, rot, shape, facing, scale });

// ---- Numbers: close-up hand, one clear handshape, readable hold ----------
function numberClip(id: string, label: string, shape: string, recognitionClass: string, description: string): SignClip {
  const at = (y: number, rot = 0) => h(240, y, rot, shape, "palm", 2.7);
  return {
    id,
    gloss: label.toUpperCase(),
    label,
    category: "number",
    motion: "static",
    authoringBasis: "legacy",
    recognitionClass,
    view: "closeup",
    twoHanded: false,
    trail: false,
    description,
    keyframes: [k(0, at(392, 4)), k(320, at(372, 0), { ease: "out" }), k(1500, at(372, 0))],
  };
}

// ---- Batch 2 helpers -------------------------------------------------------
/** A hand key placed so that `point` on the hand lands exactly on `target`. */
const at = (shape: string, facing: Facing, rot: number, point: HandPoint, target: Pt, side: "right" | "left" = "right", scale = 1): HandKey =>
  placeHand({ shape, facing, rot, scale }, point, target, side);
const shift = (key: HandKey, dx: number, dy: number, extra: Partial<HandKey> = {}): HandKey => ({ ...key, x: key.x + dx, y: key.y + dy, ...extra });

// ---- Batch 2: word signs (19 Dec 2026) ---------------------------------------
// UNVERIFIED. Each clip states its authoring basis. "iconic" clips follow
// gestures widely used in India that ISL is commonly described as sharing;
// "recalled" clips follow general ISL descriptions with lower certainty.
// Neither is a review. Signs whose ISL form could not be described with
// reasonable confidence were deferred rather than guessed (see
// docs/ANIMATION_CATALOGUE.md).
function BATCH2_CLIPS(): SignClip[] {
  // NAMASTE: palms pressed together in front of the chest, with a small bow.
  const nR = at("flat", "side", 0, "palm", { x: 237.5, y: 262 });
  const nL = at("flat", "side", 0, "palm", { x: 242.5, y: 262 }, "left");

  // BYE: open hand waving at shoulder height.
  const bye = (rot: number) => h(150, 214, rot, "open");

  // ME: index fingertip to the signer's own chest.
  const meTarget = { x: 234, y: 262 };
  const me = at("index", "back", 80, "index", meTarget);

  // YOU: index pointing at the viewer, moving toward them (drawn larger).
  const you0 = h(212, 292, 0, "pointForward", "back", 1);
  const you1 = h(214, 296, 0, "pointForward", "back", 1.28);

  // COME: palm toward the signer, fingers bend toward the body twice.
  const come = (shape: string, scale: number) => h(214, 296, 0, shape, "back", scale);

  // GO: index points and moves away from the signer.
  const go0 = h(212, 292, 30, "index", "back", 1);
  const go1 = h(178, 268, 55, "index", "back", 1.22);

  // SLEEP: flat palm against the cheek, head tilted onto it, eyes closed.
  const sleep = at("flat", "side", -8, "palm", { x: 203, y: 121 });

  // TIME: index taps the back of the other wrist (where a watch is worn).
  const tL = h(300, 304, -90, "fist", "back");
  const tTarget = { x: 302, y: 292 };
  const tR = at("index", "back", 170, "index", tTarget);

  // PHONE: Y hand at the ear, thumb at the ear and little finger toward the mouth.
  const phTarget = { x: 203, y: 106 };
  const phone = at("yShape", "back", 90, "thumb", phTarget);

  // TOILET: little finger raised, small shake.
  const toilet = (rot: number) => h(196, 252, rot, "pinkyUp", "palm");

  // HOUSE: flat hands meet as a roof, then trace the walls down.
  const roofR = at("flat", "side", 40, "middle", { x: 238, y: 226 });
  const roofL = at("flat", "side", -40, "middle", { x: 242, y: 226 }, "left");

  // EAT: bunched fingertips (flat O) brought to the mouth twice.
  const eatTarget = { x: 233, y: 139 };
  const eat = at("flatO", "side", -10, "middle", eatTarget);

  // DRINK: C hand holds an imaginary glass at the mouth and tips it.
  const drTarget = { x: 231, y: 146 };
  const drink0 = at("cShape", "side", 0, "thumb", drTarget);
  const drink1 = at("cShape", "side", 38, "thumb", { x: 233, y: 141 });

  // DOCTOR: two fingertips on the inside of the other wrist (taking a pulse).
  const dL = h(298, 302, -70, "flat", "palm");
  const dTarget = { x: 298, y: 302 };
  const dR = at("twoTogether", "back", 150, "middle", dTarget);

  // STOP: flat hand, palm out, pushed firmly forward.
  const stop0 = h(210, 292, 0, "flat", "palm", 1);
  const stop1 = h(210, 284, 0, "flat", "palm", 1.22);

  // MALE: index finger along the upper lip (moustache), stroked outward.
  // First authored as FATHER; the NIOS ISL course shows this gesture as MALE.
  const faTarget = { x: 250, y: 128 };
  // palm toward the viewer keeps the palm below the finger, clear of the eyes
  const fa = at("index", "palm", 90, "index", faTarget);

  // BABY: forearms cradle in front of the body and rock.
  const bR = (dx: number, rot: number) => h(186 + dx, 306, 90 + rot, "flat", "back");
  const bL = (dx: number, rot: number) => h(294 + dx, 322, -90 + rot, "flat", "back");

  // WHAT: open hand twisting at the wrist, lowered brows. The rig shows the
  // palm toward the viewer: it cannot draw a palm-up hand from the front.
  const what = (rot: number) => h(206, 300, rot, "open", "palm");

  return [
    {
      id: "namaste",
      gloss: "NAMASTE",
      label: "Namaste",
      category: "greeting",
      motion: "static",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: true,
      trail: false,
      description: "Both flat hands pressed palm to palm in front of the chest, fingers up, with a small bow of the head.",
      contacts: [{ t: 900, right: "palm", target: { left: "palm" } }],
      keyframes: [
        k(0, shift(nR, -26, 10), { left: shift(nL, 26, 10) }),
        k(500, nR, { left: nL, face: "smile", ease: "out" }),
        k(900, nR, { left: nL, face: "smile", head: { dy: 6 } }),
        k(1500, nR, { left: nL, face: "smile", head: { dy: 6 } }),
        k(1800, nR, { left: nL, face: "smile" }),
      ],
    },
    {
      id: "bye",
      gloss: "BYE",
      label: "Bye",
      category: "greeting",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Open hand, palm toward the viewer, raised to shoulder height and waved side to side.",
      keyframes: [
        k(0, bye(-12), { face: "smile" }),
        k(300, bye(14), { face: "smile" }),
        k(600, bye(-12), { face: "smile" }),
        k(900, bye(14), { face: "smile" }),
        k(1200, bye(-4), { face: "smile" }),
        k(1500, bye(-4), { face: "smile" }),
      ],
    },
    {
      id: "me",
      gloss: "ME",
      label: "Me / I",
      category: "common",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Index finger points to the signer's own chest and touches it.",
      contacts: [{ t: 400, right: "index", target: meTarget }],
      keyframes: [k(0, shift(me, -24, 8)), k(400, me, { ease: "out" }), k(650, shift(me, -10, 3)), k(900, me), k(1300, me)],
    },
    {
      id: "you",
      gloss: "YOU",
      label: "You",
      category: "common",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Index finger points straight at the person addressed (the viewer) and moves toward them, shown as the hand growing larger.",
      keyframes: [k(0, you0), k(300, you0), k(800, you1, { ease: "out" }), k(1400, you1)],
    },
    {
      id: "come",
      gloss: "COME",
      label: "Come",
      category: "daily",
      motion: "dynamic",
      authoringBasis: "recalled",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Hand in front of the body, palm toward the signer; the fingers bend toward the body twice in a beckoning movement while the hand draws slightly closer.",
      keyframes: [
        k(0, come("flat", 1.18)),
        k(300, come("bent", 1.14)),
        k(550, come("flat", 1.12)),
        k(850, come("bent", 1.06)),
        k(1300, come("bent", 1.06)),
      ],
    },
    {
      id: "go",
      gloss: "GO",
      label: "Go",
      category: "daily",
      motion: "dynamic",
      authoringBasis: "recalled",
      view: "avatar",
      twoHanded: false,
      trail: true,
      description: "Index finger points outward and the hand moves forward and away from the signer.",
      keyframes: [k(0, go0), k(300, go0), k(900, go1, { ease: "out" }), k(1300, go1)],
    },
    {
      id: "sleep",
      gloss: "SLEEP",
      label: "Sleep",
      category: "daily",
      motion: "static",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Flat hand placed palm against the cheek; the head tilts onto the hand and the eyes close.",
      keyframes: [
        k(0, shift(sleep, -12, 46)),
        k(500, sleep, { ease: "out", head: { rot: -8, dx: -3 }, face: "eyes-closed" }),
        k(1600, sleep, { head: { rot: -8, dx: -3 }, face: "eyes-closed" }),
      ],
    },
    {
      id: "time",
      gloss: "TIME",
      label: "Time",
      category: "daily",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: true,
      trail: false,
      description: "Index fingertip taps the back of the other wrist twice, where a watch is worn.",
      contacts: [{ t: 350, right: "index", target: tTarget }],
      keyframes: [
        k(0, shift(tR, 0, -24), { left: tL }),
        k(350, tR, { left: tL, ease: "out" }),
        k(550, shift(tR, 0, -12), { left: tL }),
        k(800, tR, { left: tL }),
        k(1300, tR, { left: tL }),
      ],
    },
    {
      id: "phone",
      gloss: "PHONE",
      label: "Phone",
      category: "daily",
      motion: "static",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Y hand (thumb and little finger out) held at the side of the head, thumb at the ear and little finger toward the mouth.",
      contacts: [{ t: 450, right: "thumb", target: phTarget }],
      keyframes: [k(0, shift(phone, -8, 60)), k(450, phone, { ease: "out" }), k(1500, phone)],
    },
    {
      id: "toilet",
      gloss: "TOILET",
      label: "Toilet",
      category: "daily",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Little finger raised, other fingers folded, with a small side-to-side shake in front of the shoulder.",
      keyframes: [k(0, toilet(0)), k(250, toilet(-12)), k(500, toilet(12)), k(750, toilet(-12)), k(1000, toilet(0)), k(1400, toilet(0))],
    },
    {
      id: "house",
      gloss: "HOUSE",
      label: "House / home",
      category: "common",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: true,
      trail: true,
      description: "Both flat hands meet at the fingertips to form a roof, then move apart and down to outline the walls.",
      contacts: [{ t: 400, right: "middle", target: { left: "middle" } }],
      keyframes: [
        k(0, roofR, { left: roofL }),
        k(400, roofR, { left: roofL }),
        k(900, shift(roofR, -38, 40), { left: shift(roofL, 38, 40) }),
        k(1300, h(194, 292, 0, "flat", "side"), { left: h(286, 292, 0, "flat", "side") }),
        k(1700, h(194, 330, 0, "flat", "side"), { left: h(286, 330, 0, "flat", "side") }),
        k(2000, h(194, 330, 0, "flat", "side"), { left: h(286, 330, 0, "flat", "side") }),
      ],
    },
    {
      id: "eat",
      gloss: "EAT",
      label: "Eat",
      category: "food",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Fingertips bunched together against the thumb (flat O) are brought to the mouth twice, as if putting food in.",
      contacts: [{ t: 400, right: "middle", target: eatTarget }],
      keyframes: [
        k(0, shift(eat, -20, 44)),
        k(400, eat, { ease: "out" }),
        k(650, shift(eat, -14, 16)),
        k(900, eat),
        k(1150, shift(eat, -14, 16)),
        k(1400, eat),
        k(1700, eat),
      ],
    },
    {
      id: "drink",
      gloss: "DRINK",
      label: "Drink",
      category: "food",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "C hand holds an imaginary glass at the mouth and tips it toward the lips.",
      contacts: [{ t: 450, right: "thumb", target: drTarget }],
      keyframes: [k(0, shift(drink0, -10, 50)), k(450, drink0, { ease: "out" }), k(1000, drink1), k(1500, drink1)],
    },
    {
      id: "doctor",
      gloss: "DOCTOR",
      label: "Doctor",
      category: "emergency",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: true,
      trail: false,
      description: "Index and middle fingertips of one hand tap the inside of the other wrist, as when taking a pulse.",
      contacts: [{ t: 400, right: "middle", target: dTarget }],
      keyframes: [
        k(0, shift(dR, -6, -20), { left: dL }),
        k(400, dR, { left: dL, ease: "out" }),
        k(600, shift(dR, 0, -9), { left: dL }),
        k(850, dR, { left: dL }),
        k(1050, shift(dR, 0, -9), { left: dL }),
        k(1300, dR, { left: dL }),
        k(1700, dR, { left: dL }),
      ],
    },
    {
      id: "stop",
      gloss: "STOP",
      label: "Stop",
      category: "emergency",
      motion: "dynamic",
      authoringBasis: "recalled",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Flat hand, palm toward the viewer, pushed firmly forward and held, with lowered brows.",
      keyframes: [k(0, stop0), k(250, stop0, { face: "brows-down" }), k(550, stop1, { ease: "out", face: "brows-down" }), k(1400, stop1, { face: "brows-down" })],
    },
    {
      id: "male",
      gloss: "MALE",
      label: "Male / man",
      category: "family",
      motion: "dynamic",
      authoringBasis: "illustrated",
      sourceNote:
        "NIOS Secondary Course 230 – Indian Sign Language, Lesson 9 (Word-Level Structures), Figure 9.1 “MALE + BORN = SON”: the MALE sign is shown with the hand at the moustache. The exact finger configuration in the drawing is not confirmed.",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description: "Hand at the upper lip, index finger along it like a moustache, stroked outward. In ISL, MALE also combines with other signs (e.g. MALE + BORN = SON, MALE + SIBLING = BROTHER).",
      contacts: [{ t: 450, right: "index", target: faTarget }],
      keyframes: [k(0, shift(fa, -20, 60)), k(450, fa, { ease: "out" }), k(950, shift(fa, -14, 0)), k(1400, shift(fa, -14, 0))],
    },
    {
      id: "baby",
      gloss: "BABY",
      label: "Baby",
      category: "family",
      motion: "dynamic",
      authoringBasis: "iconic",
      view: "avatar",
      twoHanded: true,
      trail: false,
      description: "Forearms held across the body as if cradling a baby, rocking gently side to side.",
      keyframes: [
        k(0, bR(0, 0), { left: bL(0, 0) }),
        k(400, bR(-10, -8), { left: bL(-10, -8), face: "smile" }),
        k(800, bR(10, 8), { left: bL(10, 8), face: "smile" }),
        k(1200, bR(-10, -8), { left: bL(-10, -8), face: "smile" }),
        k(1600, bR(0, 0), { left: bL(0, 0), face: "smile" }),
        k(1900, bR(0, 0), { left: bL(0, 0), face: "smile" }),
      ],
    },
    {
      id: "what",
      gloss: "WHAT",
      label: "What",
      category: "question",
      motion: "dynamic",
      authoringBasis: "recalled",
      view: "avatar",
      twoHanded: false,
      trail: false,
      description:
        "Open hand twists at the wrist side to side with lowered brows (question face). In ISL the palm is usually described as facing up; the 2D rig shows it toward the viewer.",
      keyframes: [
        k(0, what(-16), { face: "brows-down" }),
        k(300, what(16), { face: "brows-down" }),
        k(600, what(-16), { face: "brows-down" }),
        k(900, what(16), { face: "brows-down" }),
        k(1200, what(0), { face: "brows-down" }),
        k(1500, what(0), { face: "brows-down" }),
      ],
    },
  ];
}

export const SIGN_CLIPS: SignClip[] = [
  numberClip("num-1", "One", "index", "one", "Close-up: index finger extended, other fingers folded, palm toward viewer."),
  numberClip("num-2", "Two", "two", "two", "Close-up: index and middle fingers extended and apart, palm toward viewer."),
  numberClip("num-3", "Three", "three", "three", "Close-up: index, middle and ring fingers extended, palm toward viewer."),
  numberClip("num-4", "Four", "four", "four", "Close-up: four fingers extended, thumb folded across the palm."),
  numberClip("num-5", "Five", "open", "five", "Close-up: open hand, all five digits extended and spread."),

  {
    id: "hello",
    gloss: "HELLO",
    label: "Hello",
    category: "greeting",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: false,
    trail: true,
    description: "Flat dominant hand, palm out, starts beside the forehead and moves outward and away from the head.",
    keyframes: [
      k(0, h(160, 188, -10, "flat")),
      k(450, h(160, 188, -10, "flat"), { face: "smile" }),
      k(1050, h(118, 178, -32, "flat"), { face: "smile", ease: "inOut" }),
      k(1500, h(118, 178, -32, "flat"), { face: "smile" }),
    ],
  },
  {
    id: "thank-you",
    gloss: "THANK-YOU",
    label: "Thank you",
    category: "greeting",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: false,
    trail: true,
    description: "Flat dominant hand starts with fingertips near the chin, then moves forward and down toward the viewer (shown as growing slightly larger).",
    keyframes: [
      k(0, h(214, 232, 8, "flat", "back")),
      k(400, h(214, 232, 8, "flat", "back"), { face: "smile" }),
      k(1100, h(204, 300, 32, "flat", "palm", 1.18), { face: "smile", head: { rot: -3, dy: 2 } }),
      k(1550, h(204, 300, 32, "flat", "palm", 1.18), { face: "smile", head: { rot: -3, dy: 2 } }),
    ],
  },
  {
    id: "good",
    gloss: "GOOD",
    label: "Good",
    category: "common",
    motion: "static",
    authoringBasis: "legacy",
    recognitionClass: "good",
    view: "avatar",
    twoHanded: false,
    trail: false,
    description: "Dominant hand in a fist with the thumb raised, held in front of the chest with a short forward push.",
    keyframes: [
      k(0, h(204, 300, 0, "thumbUp", "back")),
      k(450, h(204, 292, 0, "thumbUp", "back", 1.1), { face: "smile", ease: "out" }),
      k(1400, h(204, 292, 0, "thumbUp", "back", 1.1), { face: "smile" }),
    ],
  },
  {
    id: "yes",
    gloss: "YES",
    label: "Yes",
    category: "daily",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: false,
    trail: false,
    description: "Closed fist in front of the chest bends down twice at the wrist, together with a head nod.",
    keyframes: [
      k(0, h(206, 290, 0, "fist", "back")),
      k(350, h(206, 290, 26, "fist", "back"), { head: { dy: 6, rot: 0 }, face: "brows-up" }),
      k(650, h(206, 290, 0, "fist", "back"), { face: "brows-up" }),
      k(950, h(206, 290, 26, "fist", "back"), { head: { dy: 6 }, face: "brows-up" }),
      k(1250, h(206, 290, 0, "fist", "back")),
      k(1600, h(206, 290, 0, "fist", "back")),
    ],
  },
  {
    id: "no",
    gloss: "NO",
    label: "No",
    category: "daily",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: false,
    trail: false,
    description: "Index finger raised in front of the chest wags side to side while the head shakes.",
    keyframes: [
      k(0, h(206, 280, 0, "index")),
      k(300, h(206, 280, -18, "index"), { head: { dx: -5, rot: -4 }, face: "concern" }),
      k(600, h(206, 280, 18, "index"), { head: { dx: 5, rot: 4 }, face: "concern" }),
      k(900, h(206, 280, -18, "index"), { head: { dx: -5, rot: -4 }, face: "concern" }),
      k(1200, h(206, 280, 0, "index"), { face: "concern" }),
      k(1550, h(206, 280, 0, "index"), { face: "concern" }),
    ],
  },
  {
    id: "help",
    gloss: "HELP",
    label: "Help",
    category: "emergency",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: true,
    trail: true,
    description: "Two hands: dominant thumb-up fist rests on the flat, palm-up non-dominant hand; both rise together.",
    keyframes: [
      k(0, h(236, 300, 0, "thumbUp", "back"), { left: h(262, 318, -88, "flat", "back") }),
      k(400, h(236, 300, 0, "thumbUp", "back"), { left: h(262, 318, -88, "flat", "back"), face: "brows-up" }),
      k(1100, h(236, 252, 0, "thumbUp", "back"), { left: h(262, 270, -88, "flat", "back"), face: "brows-up", ease: "inOut" }),
      k(1550, h(236, 252, 0, "thumbUp", "back"), { left: h(262, 270, -88, "flat", "back"), face: "brows-up" }),
    ],
  },
  {
    id: "please",
    gloss: "PLEASE",
    label: "Please",
    category: "greeting",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: false,
    trail: true,
    description: "Flat dominant hand, palm against the chest, moves in a small circle on the chest.",
    keyframes: [
      k(0, h(222, 296, -12, "flat", "back")),
      k(250, h(222, 296, -12, "flat", "back"), { face: "brows-up" }),
      k(550, h(240, 280, -12, "flat", "back"), { face: "brows-up", ease: "linear" }),
      k(850, h(222, 264, -12, "flat", "back"), { face: "brows-up", ease: "linear" }),
      k(1150, h(204, 280, -12, "flat", "back"), { face: "brows-up", ease: "linear" }),
      k(1450, h(222, 296, -12, "flat", "back"), { face: "brows-up", ease: "linear" }),
      k(1800, h(222, 296, -12, "flat", "back"), { face: "brows-up" }),
    ],
  },
  {
    id: "sorry",
    gloss: "SORRY",
    label: "Sorry",
    category: "greeting",
    motion: "dynamic",
    authoringBasis: "legacy",
    view: "avatar",
    twoHanded: false,
    trail: true,
    description: "Closed fist on the chest moves in a small circle, with a concerned facial expression.",
    keyframes: [
      k(0, h(222, 296, 0, "fist", "back")),
      k(250, h(222, 296, 0, "fist", "back"), { face: "concern" }),
      k(550, h(240, 280, 0, "fist", "back"), { face: "concern", ease: "linear", head: { rot: 4 } }),
      k(850, h(222, 264, 0, "fist", "back"), { face: "concern", ease: "linear", head: { rot: 4 } }),
      k(1150, h(204, 280, 0, "fist", "back"), { face: "concern", ease: "linear", head: { rot: 4 } }),
      k(1450, h(222, 296, 0, "fist", "back"), { face: "concern", ease: "linear" }),
      k(1800, h(222, 296, 0, "fist", "back"), { face: "concern" }),
    ],
  },
  ...BATCH2_CLIPS(),
];

export const SIGN_CLIP_MAP: Record<string, SignClip> = Object.fromEntries(SIGN_CLIPS.map((c) => [c.id, c]));
