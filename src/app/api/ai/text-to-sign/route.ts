import { SIGN_CLIP_MAP, SIGN_CLIPS } from "@/animation/timelines/signs";
import type { SignClip } from "@/animation/types";
import { GEN_VERSION, KEYFRAMES_SCHEMA, rigGuide, toClip, toCompact, type AiKeyframe } from "@/features/ai/ai-sign";
import type { AiSignItem, AiTextToSign } from "@/features/ai/types";
import { jsonError } from "@/lib/db";
import { errorResponse, generateJson, rateLimited, readLanguage, SIGN_LANGUAGES } from "@/lib/gemini";
import { getAiSign, listAiSigns, saveAiSign, touchAiSign } from "@/lib/store";

interface GeminiSign {
  word: string;
  gloss: string;
  libraryId: string;
  alreadyLearned: boolean;
  description: string;
  confidence: "high" | "medium" | "low";
  keyframes: AiKeyframe[];
}

const SCHEMA = {
  type: "object",
  properties: {
    glossOrder: { type: "string" },
    notes: { type: "string" },
    signs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          word: { type: "string" },
          gloss: { type: "string" },
          libraryId: { type: "string" },
          alreadyLearned: { type: "boolean" },
          description: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          keyframes: KEYFRAMES_SCHEMA,
        },
        required: ["word", "gloss", "libraryId", "alreadyLearned", "description", "confidence", "keyframes"],
      },
    },
  },
  required: ["glossOrder", "signs", "notes"],
};

const EXAMPLE_IDS = ["bye", "me", "namaste", "eat"];

/** Stored signs are a cache: when storage fails, log it and translate anyway. */
function storeFailed<T>(fallback: T) {
  return (e: unknown): T => {
    console.error("[text-to-sign] storage:", e instanceof Error ? e.message : e);
    return fallback;
  };
}

export async function POST(req: Request) {
  if (rateLimited(req, 15)) return jsonError("Too many requests. Wait a minute.", 429);
  const body = (await req.json().catch(() => null)) as { text?: unknown; language?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 500) return jsonError("Enter 1 to 500 characters.");
  const language = readLanguage(body?.language);

  // The curated library is ISL: offer it to the model only for ISL.
  const library = language === "ISL" ? SIGN_CLIPS.map((c) => `${c.id} = ${c.gloss} (${c.label}): ${c.description}`).join("\n") : "";
  // only signs made with the current generator count as learned
  const learned = (await listAiSigns(language, 300).catch(storeFailed([])))
    .filter((r) => (JSON.parse(r.clip_json) as SignClip).genVersion === GEN_VERSION)
    .map((r) => r.gloss);
  const examples = EXAMPLE_IDS.map((id) => SIGN_CLIP_MAP[id])
    .filter(Boolean)
    .map((c) => JSON.stringify(toCompact(c)))
    .join("\n");

  const nativeNote =
    language === "ISL"
      ? `ISL is NOT ASL. Use the ISL forms taught by ISLRTC (Indian Sign Language Research and Training Centre) and used by Deaf people in India. Never use an ASL initialised sign (for example a "W" hand for WATER or a thumb-on-chin for MOTHER): ISL has its own signs, often based on Indian gestures and culture (for example MOTHER is a pinch at the side of the nose, for a nose ring). ISL fingerspelling is two-handed.`
      : `Use the native ${SIGN_LANGUAGES[language]} forms, not ASL forms, unless the language really shares them.`;

  const system = `You are an expert, fluent Deaf signer and sign-language teacher for ${SIGN_LANGUAGES[language]}. You convert English (or any spoken-language) text into a sequence of signs in that sign language, and you describe and animate each sign for a 2D avatar.

${nativeNote}

Rules:
1. Reorder and drop words to follow ${language} grammar (for example topic-comment order, no articles or copulas where the language omits them). Give the result as glossOrder, in upper-case glosses.
2. One entry in "signs" per sign, in signing order. "word" = the source word(s) the sign stands for.
3. ${language === "ISL" ? 'If a CURATED LIBRARY sign has the same meaning, set libraryId to its id and leave keyframes empty. Otherwise libraryId = "".' : 'libraryId is always "".'}
4. If the gloss is in ALREADY LEARNED, set alreadyLearned = true, use exactly that gloss and leave keyframes empty.
5. Otherwise animate the real, standard ${language} sign as you know it: give 3-8 keyframes following the ANIMATION RIG. Put the hand at the correct body location, with the correct handshape, palm orientation and movement. Never invent a sign: for names or words with no known sign, fingerspell is acceptable but describe it as fingerspelling.
6. description: one or two plain sentences a beginner can follow (handshape, where, movement, facial expression).
7. confidence: how sure you are that this is the standard sign. Use "low" if regional variants differ a lot.
8. notes: one short sentence on grammar choices or variants, or "".

${rigGuide()}

WORKED EXAMPLES (curated ISL clips in the same format):
${examples}
${library ? `\nCURATED LIBRARY (id = GLOSS (label): description):\n${library}\n` : ""}
ALREADY LEARNED: ${learned.length ? learned.join(", ") : "(none)"}`;

  let out: { glossOrder: string; notes: string; signs: GeminiSign[] };
  try {
    out = await generateJson({ system, parts: [{ text: `Text: ${text}` }], schema: SCHEMA, temperature: 0.2, effort: "balanced" });
  } catch (e) {
    return errorResponse(e);
  }

  const signs: AiSignItem[] = await Promise.all((Array.isArray(out.signs) ? out.signs : []).slice(0, 40).map(async (s): Promise<AiSignItem> => {
    const gloss = String(s.gloss || s.word || "").toUpperCase().trim().slice(0, 40);
    const base = { word: String(s.word ?? "").slice(0, 60), gloss, description: String(s.description ?? "").slice(0, 400), confidence: (["high", "medium", "low"] as const).includes(s.confidence) ? s.confidence : "low" };
    if (language === "ISL" && s.libraryId && SIGN_CLIP_MAP[s.libraryId]) {
      return { ...base, source: "library", clipId: s.libraryId, description: SIGN_CLIP_MAP[s.libraryId].description };
    }
    const cached = gloss ? await getAiSign(language, gloss).catch(storeFailed(undefined)) : undefined;
    const cachedClip = cached ? (JSON.parse(cached.clip_json) as SignClip) : undefined;
    if (cached && cachedClip && cachedClip.genVersion === GEN_VERSION) {
      await touchAiSign(cached).catch(storeFailed(undefined));
      return { ...base, source: "learned", clip: cachedClip, description: cachedClip.description || base.description };
    }
    const clip = toClip({ gloss, word: base.word, description: base.description, language, keyframes: s.keyframes });
    if (!clip) return { ...base, source: "missing" };
    await saveAiSign(language, gloss, base.word, JSON.stringify(clip)).catch(storeFailed(undefined));
    return { ...base, source: "new", clip };
  }));

  const response: AiTextToSign = { glossOrder: String(out.glossOrder ?? "").slice(0, 400), notes: String(out.notes ?? "").slice(0, 400), signs };
  return Response.json(response);
}
