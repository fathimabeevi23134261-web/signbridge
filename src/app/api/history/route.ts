import { connection } from "next/server";
import { jsonError } from "@/lib/db";
import { addEvent, clearHistory, listHistory, withStore } from "@/lib/store";
import type { HistoryRow } from "@/lib/api-types";

export async function GET(request: Request) {
  await connection();
  const limit = Math.max(1, Math.min(Math.floor(Number(new URL(request.url).searchParams.get("limit"))) || 200, 2000));
  return withStore(async () => Response.json({ rows: await listHistory(limit) }));
}

export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as Partial<HistoryRow> | null;
  const type = b?.event_type;
  if (!b || (type !== "recognition" && type !== "text_to_sign")) return jsonError("event_type must be 'recognition' or 'text_to_sign'");
  const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : null);
  const confidence = typeof b.confidence === "number" && Number.isFinite(b.confidence) ? b.confidence : null;
  return withStore(async () => {
    const id = await addEvent({
      event_type: type,
      predicted_label: str(b.predicted_label),
      confidence,
      corrected_label: str(b.corrected_label),
      input_text: str(b.input_text, 500),
      classifier: str(b.classifier, 40),
    });
    return Response.json({ id }, { status: 201 });
  });
}

export async function DELETE() {
  return withStore(async () => {
    await clearHistory();
    return Response.json({ ok: true });
  });
}
