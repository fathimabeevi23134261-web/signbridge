import { connection } from "next/server";
import type { SignClip } from "@/animation/types";
import type { LearnedSign } from "@/features/ai/types";
import { deleteAiSign, getDb, jsonError, listAiSigns } from "@/lib/db";
import { readLanguage } from "@/lib/gemini";

// Signs Gemini has generated and the app has stored. DELETE removes a sign
// a learner or reviewer found wrong, so it is generated again next time.
export async function GET(req: Request) {
  await connection();
  const lang = new URL(req.url).searchParams.get("language");
  const rows = listAiSigns(getDb(), lang ? readLanguage(lang) : undefined);
  const signs: LearnedSign[] = rows.map((r) => ({ language: r.language, gloss: r.gloss, word: r.word, uses: r.uses, created_at: r.created_at, clip: JSON.parse(r.clip_json) as SignClip }));
  return Response.json({ signs });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const gloss = url.searchParams.get("gloss") ?? "";
  const language = readLanguage(url.searchParams.get("language"));
  if (!gloss) return jsonError("gloss is required");
  return deleteAiSign(getDb(), language, gloss) ? Response.json({ ok: true }) : jsonError("Not found", 404);
}
