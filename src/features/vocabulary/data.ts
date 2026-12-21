// Curated demo vocabulary. This file is the seed source for SQLite; the
// database then becomes the record of validation status and reviewer notes.
import type { SignCategory } from "@/animation/types";

export type ValidationStatus = "unverified" | "verified";

export interface GestureClassSeed {
  id: string;
  label: string;
  category: SignCategory;
  description: string; // the handshape the recogniser looks for
  motion: "static" | "dynamic";
  handsRequired: 1 | 2;
}

/**
 * Gestures the webcam recogniser can return. This list is independent of the
 * animation library: a sign with an animation is NOT recognisable unless it
 * appears here and a sign clip links to it via `recognitionClass`.
 */
export const GESTURE_CLASSES: GestureClassSeed[] = [
  { id: "one", label: "One", category: "number", motion: "static", handsRequired: 1, description: "Index finger extended; other fingers and thumb folded." },
  { id: "two", label: "Two", category: "number", motion: "static", handsRequired: 1, description: "Index and middle fingers extended; others folded." },
  { id: "three", label: "Three", category: "number", motion: "static", handsRequired: 1, description: "Index, middle and ring fingers extended; pinky and thumb folded." },
  { id: "four", label: "Four", category: "number", motion: "static", handsRequired: 1, description: "All four fingers extended; thumb folded across the palm." },
  { id: "five", label: "Five", category: "number", motion: "static", handsRequired: 1, description: "Open hand: all five digits extended." },
  { id: "good", label: "Good", category: "common", motion: "static", handsRequired: 1, description: "Fist with the thumb pointing up." },
];

export interface PhraseSeed {
  id: string;
  phrase: string; // normalised English text the user can type
  sequence: string[]; // sign clip ids in curated order
}

/**
 * Text -> sign lookup. Single words map to one clip; phrases are curated
 * sequences. Phrase order is a curated choice, NOT a claim that English word
 * order equals ISL grammar.
 */
export const WORD_ALIASES: Record<string, string> = {
  "1": "num-1", one: "num-1",
  "2": "num-2", two: "num-2",
  "3": "num-3", three: "num-3",
  "4": "num-4", four: "num-4",
  "5": "num-5", five: "num-5",
  hello: "hello", hi: "hello",
  good: "good",
  yes: "yes",
  no: "no",
  help: "help",
  please: "please",
  sorry: "sorry",
  // Batch 2 (unverified). Only direct synonyms: no word is mapped to a sign
  // with a different meaning.
  namaste: "namaste", namaskar: "namaste",
  bye: "bye", goodbye: "bye",
  me: "me", i: "me",
  you: "you",
  come: "come",
  go: "go",
  sleep: "sleep",
  time: "time",
  phone: "phone", telephone: "phone",
  toilet: "toilet", bathroom: "toilet", washroom: "toilet",
  house: "house", home: "house",
  eat: "eat",
  drink: "drink",
  doctor: "doctor",
  stop: "stop",
  male: "male", man: "male",
  baby: "baby",
  what: "what",
};

export const PHRASES: PhraseSeed[] = [
  { id: "thank-you", phrase: "thank you", sequence: ["thank-you"] },
  { id: "thanks", phrase: "thanks", sequence: ["thank-you"] },
  { id: "please-help", phrase: "please help", sequence: ["please", "help"] },
  { id: "help-please", phrase: "help please", sequence: ["help", "please"] },
  { id: "hello-thank-you", phrase: "hello thank you", sequence: ["hello", "thank-you"] },
];

// ---- Unsupported entries ------------------------------------------------------
// Planned or retired vocabulary that has NO animation. They are stored in
// SQLite (animation_supported = 0) so the Vocabulary page can list them,
// clearly labelled, with the reason. Text to Sign never plays anything for them.

export type UnsupportedReason = "awaiting-reference" | "retired";

export interface UnsupportedEntrySeed {
  id: string;
  label: string;
  gloss: string;
  category: SignCategory;
  reason: UnsupportedReason;
  /** Why there is no animation, and what is needed. */
  note: string;
}

const NIOS_L2 = "NIOS 230 Indian Sign Language, Lesson 2";
const NIOS_L9 = "NIOS 230 Indian Sign Language, Lesson 9";

const LETTER_NOTE = `Two-handed ISL fingerspelling letter. Not authored: ${NIOS_L2} says ISL fingerspelling resembles BSL but differs in letters such as A, E, I, O, U, and no ISL alphabet chart has been available to author from. Building it from BSL would substitute another sign language.`;
const NUMBER_NOTE = "No credible written ISL description was found, and course material mentions one-handed and two-handed variants. Needs an ISL reference (e.g. ISLRTC material).";
const WORD_NOTE = "The ISL form could not be described with reasonable confidence, so it was not guessed. Needs an ISL reference (e.g. an ISLRTC dictionary entry) or an ISL-competent reviewer.";
const COMPOUND_NOTE = (parts: string) => `${NIOS_L9} describes this as a two-sign compound (${parts}). The component signs are not yet available, so it is not authored.`;

const word = (id: string, label: string, category: SignCategory, note = WORD_NOTE): UnsupportedEntrySeed => ({
  id,
  label,
  gloss: id.toUpperCase(),
  category,
  reason: "awaiting-reference",
  note,
});

export const UNSUPPORTED_ENTRIES: UnsupportedEntrySeed[] = [
  ...Array.from({ length: 26 }, (_, i) => {
    const L = String.fromCharCode(65 + i);
    return { id: `letter-${L.toLowerCase()}`, label: L, gloss: L, category: "alphabet" as const, reason: "awaiting-reference" as const, note: LETTER_NOTE };
  }),
  ...(
    [
      ["0", "Zero"],
      ["6", "Six"],
      ["7", "Seven"],
      ["8", "Eight"],
      ["9", "Nine"],
    ] as const
  ).map(([n, label]) => ({ id: `num-${n}`, label, gloss: label.toUpperCase(), category: "number" as const, reason: "awaiting-reference" as const, note: NUMBER_NOTE })),
  word("welcome", "Welcome", "greeting"),
  word("wait", "Wait", "daily"),
  word("understand", "Understand", "daily"),
  word("finish", "Finish", "daily"),
  word("name", "Name", "common"),
  word("money", "Money", "common"),
  word("water", "Water", "food"),
  word("hungry", "Hungry", "food"),
  word("tea", "Tea", "food"),
  word("milk", "Milk", "food"),
  word("pain", "Pain", "emergency"),
  word("hospital", "Hospital", "emergency"),
  word("police", "Police", "emergency"),
  word("danger", "Danger", "emergency"),
  word("happy", "Happy", "emotion"),
  word("sad", "Sad", "emotion"),
  word("angry", "Angry", "emotion"),
  word("afraid", "Afraid", "emotion"),
  word("love", "Love", "emotion"),
  word("mother", "Mother", "family"),
  word("friend", "Friend", "family"),
  word("brother", "Brother", "family", COMPOUND_NOTE("MALE + SIBLING")),
  word("sister", "Sister", "family", COMPOUND_NOTE("FEMALE + SIBLING")),
  word("who", "Who", "question", COMPOUND_NOTE("FACE + QUESTION")),
  word("where", "Where", "question", COMPOUND_NOTE("PLACE + QUESTION")),
  word("when", "When", "question", COMPOUND_NOTE("TIME + QUESTION, or DAY + QUESTION")),
  word("why", "Why", "question"),
  word("how", "How", "question"),
  {
    id: "father",
    label: "Father",
    gloss: "FATHER",
    category: "family",
    reason: "retired",
    note: `Retired. This animation (a moustache gesture) was renamed to MALE because ${NIOS_L9}, Figure 9.1 shows that gesture as MALE. FATHER needs its own ISL reference.`,
  },
];

export const EXAMPLE_INPUTS = ["Hello", "Thank you", "Please help", "Namaste", "Doctor", "Eat", "3"];
