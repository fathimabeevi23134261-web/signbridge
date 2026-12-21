import { connection } from "next/server";
import { geminiConfigured, geminiModel, SIGN_LANGUAGES } from "@/lib/gemini";
import type { AiStatus } from "@/features/ai/types";

export async function GET() {
  await connection();
  const body: AiStatus = { enabled: geminiConfigured(), model: geminiModel(), languages: SIGN_LANGUAGES };
  return Response.json(body);
}
