import type { SignAnimationRow } from "@/lib/api-types";

// Official ISLRTC learning material linked from the app. See docs/ISL_REFERENCE_VIDEOS.md.

export const ISLRTC_DICTIONARY_SEARCH = "https://divyangjan.depwd.gov.in/islrtc/search.php?search=";

export interface ReferenceLesson {
  title: string;
  topic: string;
  videoId: string;
  source: string;
  note: string;
}

const SOURCE = "Indian Sign Language Research and Training Centre (ISLRTC)";
const NOTE = "Official ISLRTC learning module. It is a topic-level learning reference; use the dictionary lookup below to check the exact word and any regional variants.";

export const REFERENCE_LESSONS: Record<"manners" | "greeting", ReferenceLesson> = {
  manners: { title: "Module 1.1 — Manners and etiquettes", topic: "Manners and etiquettes", videoId: "n42ohSmbAFI", source: SOURCE, note: NOTE },
  greeting: { title: "Module 1.2 — Greeting and salutations in Indian Sign Language", topic: "Greetings and salutations", videoId: "5vHmvYA8Z6Q", source: SOURCE, note: NOTE },
};

export function referenceLessonFor(sign: Pick<SignAnimationRow, "id" | "label">): ReferenceLesson | null {
  const id = sign.id.toLowerCase();
  if (["hello", "namaste", "bye", "welcome"].includes(id)) return REFERENCE_LESSONS.greeting;
  if (["please", "sorry", "thank-you"].includes(id) || ["please", "sorry", "thank you"].includes(sign.label.toLowerCase())) return REFERENCE_LESSONS.manners;
  return null;
}
