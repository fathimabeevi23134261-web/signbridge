import { errorResponse, generateJson, rateLimited } from "@/lib/gemini";
import { jsonError } from "@/lib/db";
import type { AiTranscription } from "@/features/ai/types";

// Speech to text. The browser records 16 kHz mono WAV (every browser can make
// it, and Gemini reads it), capped at about 30 seconds.
const MAX_B64 = 1_400_000;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests. Wait a minute.", 429);
  const body = (await req.json().catch(() => null)) as { audio?: unknown } | null;
  const audio = body?.audio;
  if (typeof audio !== "string" || audio.length < 1000 || audio.length > MAX_B64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) {
    return jsonError("Send a short audio clip (up to 30 seconds).");
  }
  try {
    const out = await generateJson<AiTranscription>({
      system:
        "You transcribe short voice messages for a sign-language communication app. Write exactly what was said, with normal punctuation. If the speech is not in English, transcribe it in its own script and also give the language name. If there is no speech, return an empty text.",
      parts: [{ inlineData: { mimeType: "audio/wav", data: audio } }, { text: "Transcribe this recording." }],
      schema: {
        type: "object",
        properties: { text: { type: "string" }, spokenLanguage: { type: "string" } },
        required: ["text", "spokenLanguage"],
      },
      temperature: 0,
      thinkingBudget: 0,
    });
    return Response.json({ text: String(out.text ?? "").slice(0, 1000), spokenLanguage: String(out.spokenLanguage ?? "") } satisfies AiTranscription);
  } catch (e) {
    return errorResponse(e);
  }
}
