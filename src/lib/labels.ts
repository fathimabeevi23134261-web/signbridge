import type { HistoryRow } from "./api-types";
import { SIGNS } from "@/features/recognition/sign-loader";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";

// How saved history rows are worded, on the dashboard and the History page.

const LABEL: Record<string, string> = { ...Object.fromEntries([...SIGNS.words, ...SIGNS.sentences].map((s) => [s.id, s.label])), ...Object.fromEntries(GESTURE_CLASSES.map((g) => [g.id, g.label])), unknown: "Not recognised", none: "Not a supported sign", I_me: "I" };

/** Moving signs are stored by class id, e.g. "What_is_your_name". */
export const labelOf = (id: string) => LABEL[id] ?? id.replace(/_/g, " ");

const READERS: Record<string, string> = { knn: "kNN", rules: "handshape rules", isl: "letters and numbers", dynamic: "words and sentences", taught: "a sign you taught", gemini: "AI guess you chose" };
/** Which recogniser read the sign. */
export const readerOf = (classifier: string | null) => (classifier ? (READERS[classifier] ?? classifier) : null);

/** The text a row is about: what was typed, or the sign that was read (corrected if it was). */
export function rowText(r: HistoryRow): string {
  if (r.event_type === "text_to_sign") return r.input_text ?? "";
  return labelOf(r.corrected_label ?? r.predicted_label ?? "unknown");
}
