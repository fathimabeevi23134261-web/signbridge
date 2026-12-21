import type { AiRecognition } from "@/features/ai/types";
import { jsonError } from "@/lib/db";
import { errorResponse, generateJson, rateLimited, readFrames, readLanguage, SIGN_LANGUAGES } from "@/lib/gemini";

// Sign to text with Gemini vision: a short burst of camera frames (in order)
// is read as one sign or a short signed phrase.
export async function POST(req: Request) {
  if (rateLimited(req, 40)) return jsonError("Too many requests. Wait a minute.", 429);
  const body = (await req.json().catch(() => null)) as { frames?: unknown; language?: unknown; context?: unknown } | null;
  const frames = readFrames(body?.frames, 10);
  if (!frames) return jsonError("Send 1 to 10 JPEG frames.");
  const language = readLanguage(body?.language);
  const context = typeof body?.context === "string" ? body.context.slice(0, 300) : "";

  try {
    const out = await generateJson<AiRecognition>({
      system: `You are a fluent ${SIGN_LANGUAGES[language]} interpreter. You receive camera frames taken in time order, about 0.3 s apart, of a person signing (the image may be mirrored like a selfie). Identify the sign or short phrase.
- text: natural English for what was signed. Empty if no clear sign.
- gloss: upper-case gloss(es).
- confidence: 0 to 1. Be honest: static frames lose movement, so lower it when the movement is ambiguous.
- alternatives: up to 3 other likely readings.
- handsVisible: false if no hands are clearly visible.
- notes: short advice if the frames are unclear (lighting, hands out of view), else "". The frames are cropped close around the signer's hands and face: do not complain that the person is too far or too close.
- If "Conversation so far" ends with the same sign these frames show (a sign still being held), return an empty text.`,
      parts: [
        ...frames.map((data) => ({ inlineData: { mimeType: "image/jpeg", data } })),
        { text: context ? `Conversation so far: ${context}\nWhat was signed in these frames?` : "What was signed in these frames?" },
      ],
      schema: {
        type: "object",
        properties: {
          text: { type: "string" },
          gloss: { type: "string" },
          confidence: { type: "number" },
          alternatives: { type: "array", items: { type: "string" } },
          handsVisible: { type: "boolean" },
          notes: { type: "string" },
        },
        required: ["text", "gloss", "confidence", "alternatives", "handsVisible", "notes"],
      },
      temperature: 0.1,
      effort: "balanced",
    });
    const clean: AiRecognition = {
      text: String(out.text ?? "").slice(0, 200),
      gloss: String(out.gloss ?? "").slice(0, 100),
      confidence: Math.min(1, Math.max(0, Number(out.confidence) || 0)),
      alternatives: (Array.isArray(out.alternatives) ? out.alternatives : []).slice(0, 3).map((a) => String(a).slice(0, 60)),
      handsVisible: Boolean(out.handsVisible),
      notes: String(out.notes ?? "").slice(0, 300),
    };
    return Response.json(clean);
  } catch (e) {
    return errorResponse(e);
  }
}
