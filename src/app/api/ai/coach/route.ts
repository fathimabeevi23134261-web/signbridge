import type { AiCoaching } from "@/features/ai/types";
import { jsonError } from "@/lib/db";
import { errorResponse, generateJson, rateLimited, readFrames, readLanguage, SIGN_LANGUAGES } from "@/lib/gemini";

// Learner correction: compares a short burst of frames of the learner's
// attempt with the target sign and returns kind, specific corrections.
const ASPECTS = ["handshape", "location", "movement", "palm orientation", "facial expression", "other"];
const VERDICTS = ["correct", "almost", "try-again", "no-sign-seen"];

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests. Wait a minute.", 429);
  const body = (await req.json().catch(() => null)) as {
    frames?: unknown;
    language?: unknown;
    target?: { gloss?: unknown; label?: unknown; description?: unknown };
    localCheck?: unknown;
  } | null;
  const frames = readFrames(body?.frames, 10);
  if (!frames) return jsonError("Send 1 to 10 JPEG frames.");
  const language = readLanguage(body?.language);
  const gloss = typeof body?.target?.gloss === "string" ? body.target.gloss.slice(0, 40) : "";
  const label = typeof body?.target?.label === "string" ? body.target.label.slice(0, 60) : gloss;
  const description = typeof body?.target?.description === "string" ? body.target.description.slice(0, 500) : "";
  const localCheck = typeof body?.localCheck === "string" ? body.localCheck.slice(0, 200) : "";
  if (!gloss) return jsonError("Choose a sign to practise.");

  try {
    const out = await generateJson<AiCoaching>({
      system: `You are a patient, encouraging ${SIGN_LANGUAGES[language]} teacher for complete beginners. You receive camera frames in time order (about 0.3 s apart, possibly mirrored like a selfie) of a learner attempting one sign. Compare the attempt with the target sign and coach them.
- verdict: "correct" (recognisable as the target), "almost" (one or two things to fix), "try-again" (a different or unclear sign), "no-sign-seen" (no hands or the hands are out of frame).
- score: 0-100.
- seenDescription: one sentence on what the learner actually did.
- aspects: check handshape, location, movement, palm orientation, and facial expression if the sign uses one. status "good" or "fix". feedback: short, concrete, in second person ("Move your hand up to your chin"). Never shame.
- topTip: the single most important change, max 15 words.
- encouragement: one warm sentence.
Use simple words: the learner may know nothing about sign language. Remember the image may be mirrored: judge the learner's dominant hand, whichever side it appears on.`,
      parts: [
        ...frames.map((data) => ({ inlineData: { mimeType: "image/jpeg", data } })),
        {
          text: `Target sign: ${label} (gloss ${gloss}).\nHow it is made: ${description || "use your knowledge of the standard sign"}${localCheck ? `\nOn-device handshape check: ${localCheck}` : ""}\nCoach this attempt.`,
        },
      ],
      schema: {
        type: "object",
        properties: {
          verdict: { type: "string", enum: VERDICTS },
          score: { type: "number" },
          seenDescription: { type: "string" },
          aspects: {
            type: "array",
            items: {
              type: "object",
              properties: { aspect: { type: "string", enum: ASPECTS }, status: { type: "string", enum: ["good", "fix"] }, feedback: { type: "string" } },
              required: ["aspect", "status", "feedback"],
            },
          },
          topTip: { type: "string" },
          encouragement: { type: "string" },
        },
        required: ["verdict", "score", "seenDescription", "aspects", "topTip", "encouragement"],
      },
      temperature: 0.2,
      thinkingBudget: 1024,
    });
    const clean: AiCoaching = {
      verdict: VERDICTS.includes(out.verdict) ? out.verdict : "try-again",
      score: Math.round(Math.min(100, Math.max(0, Number(out.score) || 0))),
      seenDescription: String(out.seenDescription ?? "").slice(0, 300),
      aspects: (Array.isArray(out.aspects) ? out.aspects : [])
        .slice(0, 6)
        .map((a) => ({ aspect: ASPECTS.includes(a.aspect) ? a.aspect : "other", status: a.status === "good" ? "good" : "fix", feedback: String(a.feedback ?? "").slice(0, 240) }) as AiCoaching["aspects"][number]),
      topTip: String(out.topTip ?? "").slice(0, 160),
      encouragement: String(out.encouragement ?? "").slice(0, 200),
    };
    return Response.json(clean);
  } catch (e) {
    return errorResponse(e);
  }
}
