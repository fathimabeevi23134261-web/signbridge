import { connection } from "next/server";
import { getDb, jsonError } from "@/lib/db";
import type { SampleRow } from "@/lib/api-types";

// Landmark feature vectors only — never images or video.

export async function GET() {
  await connection();
  const rows = (getDb().prepare("SELECT id, class_id, feature_json, source, session_id, created_at FROM gesture_samples ORDER BY id").all() as unknown as (Omit<SampleRow, "features"> & { feature_json: string })[]).map(
    ({ feature_json, ...r }) => ({ ...r, features: JSON.parse(feature_json) as number[] }),
  );
  return Response.json({ rows });
}

export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { class_id?: string; session_id?: string; source?: string; samples?: number[][] } | null;
  if (!b || !b.class_id || !b.session_id || !Array.isArray(b.samples) || b.samples.length === 0) return jsonError("class_id, session_id and samples[] are required");
  if (b.samples.length > 200) return jsonError("Too many samples in one batch");
  const dimensions = b.samples[0]?.length;
  const valid = Number.isInteger(dimensions) && dimensions! > 0 && dimensions! < 200 &&
    b.samples.every((s) => Array.isArray(s) && s.length === dimensions && s.every((v) => typeof v === "number" && Number.isFinite(v)));
  if (!valid) return jsonError("samples must be finite numeric vectors with one consistent dimension (1–199) per batch");
  const db = getDb();
  const exists = db.prepare("SELECT 1 FROM gesture_classes WHERE id = ?").get(b.class_id);
  if (!exists) return jsonError("Unknown gesture class", 404);
  // Never mix feature schemas for one class: kNN must compare like-for-like vectors.
  const prior = db.prepare("SELECT feature_json FROM gesture_samples WHERE class_id = ? LIMIT 1").get(b.class_id) as { feature_json: string } | undefined;
  if (prior) {
    let priorLength = -1;
    try { priorLength = (JSON.parse(prior.feature_json) as unknown[]).length; } catch { /* rejected below */ }
    if (priorLength !== dimensions) return jsonError(`Feature dimension mismatch for ${b.class_id}: existing samples have ${priorLength}, new samples have ${dimensions}. Clear that class's samples before changing feature format.`, 409);
  }
  const ins = db.prepare("INSERT INTO gesture_samples (class_id, feature_json, source, session_id) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const s of b.samples) ins.run(b.class_id, JSON.stringify(s.map((v) => Math.round(v * 10000) / 10000)), (b.source ?? "webcam").slice(0, 120), b.session_id.slice(0, 60));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return Response.json({ inserted: b.samples.length }, { status: 201 });
}

export async function DELETE(request: Request) {
  const session = new URL(request.url).searchParams.get("session");
  const db = getDb();
  if (session) db.prepare("DELETE FROM gesture_samples WHERE session_id = ?").run(session);
  else db.exec("DELETE FROM gesture_samples");
  return Response.json({ ok: true });
}
