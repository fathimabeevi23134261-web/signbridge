// User data: history, training samples and AI-generated signs. Kept in
// Supabase when it is configured, otherwise in the local SQLite database.
// The curated vocabulary is always local (lib/db.ts).
import type { HistoryRow, SampleRow } from "@/lib/api-types";
import * as local from "@/lib/db";
import { getDb, jsonError, type AiSignRow } from "@/lib/db";
import { StoreError, supabase, supabaseAll, supabaseConfigured, toSqlUtc } from "@/lib/supabase";

export type NewEvent = Omit<HistoryRow, "id" | "created_at">;

const q = encodeURIComponent;
const utc = <T extends { created_at: string }>(r: T): T => ({ ...r, created_at: toSqlUtc(r.created_at) });

/** Runs a route handler and turns storage failures into a readable 503. */
export async function withStore(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof StoreError) return jsonError(e.message, 503);
    throw e;
  }
}

export async function checkStore(): Promise<"supabase" | "sqlite"> {
  getDb().prepare("SELECT 1").get();
  if (!supabaseConfigured()) return "sqlite";
  await supabase("recognition_history?select=id&limit=1");
  return "supabase";
}

// ---- History -----------------------------------------------------------------

export async function listHistory(limit: number): Promise<HistoryRow[]> {
  if (supabaseConfigured()) return (await supabaseAll<HistoryRow>("recognition_history?select=*&order=id.desc", limit)).map(utc);
  return getDb().prepare("SELECT * FROM recognition_history ORDER BY id DESC LIMIT ?").all(limit) as unknown as HistoryRow[];
}

export async function addEvent(e: NewEvent): Promise<number> {
  if (supabaseConfigured()) {
    const [row] = await supabase<{ id: number }>("recognition_history?select=id", { method: "POST", body: e, prefer: "return=representation" });
    return row.id;
  }
  const res = getDb()
    .prepare("INSERT INTO recognition_history (event_type, predicted_label, confidence, corrected_label, input_text, classifier) VALUES (?, ?, ?, ?, ?, ?)")
    .run(e.event_type, e.predicted_label, e.confidence, e.corrected_label, e.input_text, e.classifier);
  return Number(res.lastInsertRowid);
}

/** False when there is no such event. */
export async function correctEvent(id: number, label: string): Promise<boolean> {
  if (!Number.isSafeInteger(id)) return false;
  if (supabaseConfigured()) {
    const rows = await supabase(`recognition_history?id=eq.${id}&select=id`, { method: "PATCH", body: { corrected_label: label }, prefer: "return=representation" });
    return rows.length > 0;
  }
  return Number(getDb().prepare("UPDATE recognition_history SET corrected_label = ? WHERE id = ?").run(label, id).changes) > 0;
}

export async function deleteEvent(id: number): Promise<boolean> {
  if (!Number.isSafeInteger(id)) return false;
  if (supabaseConfigured()) {
    const rows = await supabase(`recognition_history?id=eq.${id}&select=id`, { method: "DELETE", prefer: "return=representation" });
    return rows.length > 0;
  }
  return Number(getDb().prepare("DELETE FROM recognition_history WHERE id = ?").run(id).changes) > 0;
}

export async function clearHistory(): Promise<void> {
  if (supabaseConfigured()) await supabase("recognition_history?id=not.is.null", { method: "DELETE" });
  else getDb().exec("DELETE FROM recognition_history");
}

// ---- Training samples ----------------------------------------------------------

export async function listSamples(): Promise<SampleRow[]> {
  if (supabaseConfigured()) return (await supabaseAll<SampleRow>("gesture_samples?select=*&order=id.asc")).map(utc);
  const rows = getDb().prepare("SELECT id, class_id, feature_json, source, session_id, created_at FROM gesture_samples ORDER BY id").all() as unknown as (Omit<SampleRow, "features"> & { feature_json: string })[];
  return rows.map(({ feature_json, ...r }) => ({ ...r, features: JSON.parse(feature_json) as number[] }));
}

/** Length of the stored vectors for a class; null when it has none, -1 when unreadable. */
export async function sampleDimension(classId: string): Promise<number | null> {
  if (supabaseConfigured()) {
    const [row] = await supabase<{ features: unknown }>(`gesture_samples?select=features&class_id=eq.${q(classId)}&limit=1`);
    return row ? (Array.isArray(row.features) ? row.features.length : -1) : null;
  }
  const row = getDb().prepare("SELECT feature_json FROM gesture_samples WHERE class_id = ? LIMIT 1").get(classId) as { feature_json: string } | undefined;
  if (!row) return null;
  try {
    return (JSON.parse(row.feature_json) as unknown[]).length;
  } catch {
    return -1;
  }
}

/** Stores a batch: all of it or none of it. */
export async function addSamples(classId: string, sessionId: string, source: string, samples: number[][]): Promise<void> {
  if (supabaseConfigured()) {
    await supabase("gesture_samples", { method: "POST", body: samples.map((features) => ({ class_id: classId, session_id: sessionId, source, features })), prefer: "return=minimal" });
    return;
  }
  const db = getDb();
  const ins = db.prepare("INSERT INTO gesture_samples (class_id, feature_json, source, session_id) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const s of samples) ins.run(classId, JSON.stringify(s), source, sessionId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Deletes one recording session, or every sample. */
export async function deleteSamples(session?: string | null): Promise<void> {
  if (supabaseConfigured()) await supabase(session ? `gesture_samples?session_id=eq.${q(session)}` : "gesture_samples?id=not.is.null", { method: "DELETE" });
  else if (session) getDb().prepare("DELETE FROM gesture_samples WHERE session_id = ?").run(session);
  else getDb().exec("DELETE FROM gesture_samples");
}

// ---- AI-generated signs ----------------------------------------------------------

const signKey = (language: string, gloss: string) => `language=eq.${q(language)}&gloss=eq.${q(gloss)}`;

export async function listAiSigns(language?: string, limit = 500): Promise<AiSignRow[]> {
  if (!supabaseConfigured()) return local.listAiSigns(getDb(), language, limit);
  const path = language ? `ai_signs?select=*&language=eq.${q(language)}&order=uses.desc,created_at.desc,gloss.asc` : "ai_signs?select=*&order=created_at.desc,language.asc,gloss.asc";
  return (await supabaseAll<AiSignRow>(path, limit)).map(utc);
}

export async function getAiSign(language: string, gloss: string): Promise<AiSignRow | undefined> {
  if (!supabaseConfigured()) return local.getAiSign(getDb(), language, gloss);
  const [row] = await supabase<AiSignRow>(`ai_signs?select=*&${signKey(language, gloss)}`);
  return row && utc(row);
}

export async function saveAiSign(language: string, gloss: string, word: string, clipJson: string): Promise<void> {
  if (!supabaseConfigured()) return local.saveAiSign(getDb(), language, gloss, word, clipJson);
  await supabase("ai_signs?on_conflict=language,gloss", {
    method: "POST",
    body: { language, gloss, word, clip_json: clipJson, uses: 1, created_at: new Date().toISOString() },
    prefer: "resolution=merge-duplicates,return=minimal",
  });
}

/** Counts one more use of a stored sign. */
export async function touchAiSign(row: AiSignRow): Promise<void> {
  if (!supabaseConfigured()) return local.touchAiSign(getDb(), row.language, row.gloss);
  await supabase(`ai_signs?${signKey(row.language, row.gloss)}`, { method: "PATCH", body: { uses: row.uses + 1 }, prefer: "return=minimal" });
}

export async function deleteAiSign(language: string, gloss: string): Promise<boolean> {
  if (!supabaseConfigured()) return local.deleteAiSign(getDb(), language, gloss);
  return (await supabase(`ai_signs?${signKey(language, gloss)}&select=gloss`, { method: "DELETE", prefer: "return=representation" })).length > 0;
}
