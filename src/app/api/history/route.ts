import { connection } from "next/server";
import { getDb, jsonError } from "@/lib/db";
import type { HistoryRow } from "@/lib/api-types";

export async function GET(request: Request) {
  await connection();
  const limit = Math.min(Number(new URL(request.url).searchParams.get("limit")) || 200, 2000);
  const rows = getDb().prepare("SELECT * FROM recognition_history ORDER BY id DESC LIMIT ?").all(limit) as unknown as HistoryRow[];
  return Response.json({ rows });
}

export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as Partial<HistoryRow> | null;
  if (!b || (b.event_type !== "recognition" && b.event_type !== "text_to_sign")) return jsonError("event_type must be 'recognition' or 'text_to_sign'");
  const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : null);
  const conf = typeof b.confidence === "number" && Number.isFinite(b.confidence) ? b.confidence : null;
  const res = getDb()
    .prepare(
      "INSERT INTO recognition_history (event_type, predicted_label, confidence, corrected_label, input_text, classifier) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(b.event_type, str(b.predicted_label), conf, str(b.corrected_label), str(b.input_text, 500), str(b.classifier, 40));
  return Response.json({ id: Number(res.lastInsertRowid) }, { status: 201 });
}

export async function DELETE() {
  getDb().exec("DELETE FROM recognition_history");
  return Response.json({ ok: true });
}
