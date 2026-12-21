import { connection } from "next/server";
import { getDb, listVocabulary, vocabularySummary } from "@/lib/db";
import type { GestureClassRow, PhraseRow, VocabularyResponse } from "@/lib/api-types";

export async function GET() {
  await connection();
  const db = getDb();
  const gestures = db
    .prepare("SELECT id, label, category, description, enabled, motion, hands_required FROM gesture_classes ORDER BY rowid")
    .all() as unknown as GestureClassRow[];
  const phrases = (
    db.prepare("SELECT id, phrase, sequence_json, validation_status, reference_note FROM phrase_mappings ORDER BY rowid").all() as unknown as (Omit<PhraseRow, "sequence"> & {
      sequence_json: string;
    })[]
  ).map(({ sequence_json, ...p }) => ({ ...p, sequence: JSON.parse(sequence_json) as string[] }));
  const body: VocabularyResponse = { gestures, signs: listVocabulary(db), phrases, summary: vocabularySummary(db) };
  return Response.json(body);
}
