import { connection } from "next/server";
import { getDb, jsonError } from "@/lib/db";
import { addSamples, deleteSamples, listSamples, sampleDimension, withStore } from "@/lib/store";

// Landmark feature vectors only — never images or video.

export async function GET() {
  await connection();
  return withStore(async () => Response.json({ rows: await listSamples() }));
}

export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { class_id?: string; session_id?: string; source?: string; samples?: number[][] } | null;
  if (!b || !b.class_id || !b.session_id || !Array.isArray(b.samples) || b.samples.length === 0) return jsonError("class_id, session_id and samples[] are required");
  if (b.samples.length > 200) return jsonError("Too many samples in one batch");
  const dimensions = b.samples[0]?.length;
  const valid = Number.isInteger(dimensions) && dimensions! > 0 && dimensions! < 200 &&
    b.samples.every((s) => Array.isArray(s) && s.length === dimensions && s.every((v) => typeof v === "number" && Number.isFinite(v)));
  if (!valid) return jsonError("samples must be finite numeric vectors with one consistent dimension (1–199) per batch");
  const { class_id: classId, session_id: sessionId, samples } = b;
  const source = (b.source ?? "webcam").slice(0, 120);
  const exists = getDb().prepare("SELECT 1 FROM gesture_classes WHERE id = ?").get(classId);
  if (!exists) return jsonError("Unknown gesture class", 404);
  return withStore(async () => {
    // Never mix feature schemas for one class: kNN must compare like-for-like vectors.
    const prior = await sampleDimension(classId);
    if (prior !== null && prior !== dimensions) return jsonError(`Feature dimension mismatch for ${classId}: existing samples have ${prior}, new samples have ${dimensions}. Clear that class's samples before changing feature format.`, 409);
    await addSamples(classId, sessionId.slice(0, 60), source, samples.map((s) => s.map((v) => Math.round(v * 10000) / 10000)));
    return Response.json({ inserted: samples.length }, { status: 201 });
  });
}

export async function DELETE(request: Request) {
  const session = new URL(request.url).searchParams.get("session");
  return withStore(async () => {
    await deleteSamples(session);
    return Response.json({ ok: true });
  });
}
