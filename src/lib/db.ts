// Local SQLite storage via Node's built-in `node:sqlite` (no native build step).
// Server-side only: imported by Route Handlers, never by client components.
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import { GESTURE_CLASSES, PHRASES, UNSUPPORTED_ENTRIES } from "@/features/vocabulary/data";
import type { SignAnimationRow, VocabularySummary } from "@/lib/api-types";
import type { ReviewInput } from "@/lib/review";

const DATA_DIR = join(process.cwd(), "data");
const DB_PATH = join(DATA_DIR, "signbridge.db");
export const BACKUP_DIR = join(DATA_DIR, "backups");

// Base schema (unchanged since the first build, so existing databases match).
const SCHEMA = `
CREATE TABLE IF NOT EXISTS gesture_classes (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS gesture_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id TEXT NOT NULL REFERENCES gesture_classes(id) ON DELETE CASCADE,
  feature_json TEXT NOT NULL,
  source TEXT NOT NULL,
  session_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sign_animations (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  timeline_json TEXT NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'unverified',
  reference_note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS phrase_mappings (
  id TEXT PRIMARY KEY,
  phrase TEXT NOT NULL UNIQUE,
  sequence_json TEXT NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'unverified'
);
CREATE TABLE IF NOT EXISTS recognition_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  predicted_label TEXT,
  confidence REAL,
  corrected_label TEXT,
  input_text TEXT,
  classifier TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_history_created ON recognition_history(created_at);
CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// ---- Migrations ------------------------------------------------------------
// Additive only: columns are added with defaults, nothing is dropped,
// renamed or rewritten. Each migration runs once and is recorded.

interface Migration {
  id: string;
  description: string;
  addColumns: { table: string; column: string; ddl: string }[];
}

export const MIGRATIONS: Migration[] = [
  {
    id: "001-vocabulary-capabilities",
    description: "Separate animation, recognition and validation metadata for the vocabulary expansion",
    addColumns: [
      // sign_animations: code-owned descriptive fields
      { table: "sign_animations", column: "gloss", ddl: "TEXT NOT NULL DEFAULT ''" },
      { table: "sign_animations", column: "description", ddl: "TEXT NOT NULL DEFAULT ''" },
      { table: "sign_animations", column: "motion", ddl: "TEXT NOT NULL DEFAULT 'static'" },
      { table: "sign_animations", column: "hands_required", ddl: "INTEGER NOT NULL DEFAULT 1" },
      { table: "sign_animations", column: "non_manual", ddl: "TEXT NOT NULL DEFAULT ''" },
      { table: "sign_animations", column: "animation_supported", ddl: "INTEGER NOT NULL DEFAULT 1" },
      { table: "sign_animations", column: "recognition_class_id", ddl: "TEXT" },
      // sign_animations: review fields, owned by the database (never seeded)
      { table: "sign_animations", column: "reference_source", ddl: "TEXT NOT NULL DEFAULT ''" },
      { table: "sign_animations", column: "reviewed_by", ddl: "TEXT NOT NULL DEFAULT ''" },
      { table: "sign_animations", column: "reviewed_at", ddl: "TEXT" },
      // gesture_classes: what the recogniser needs to see
      { table: "gesture_classes", column: "motion", ddl: "TEXT NOT NULL DEFAULT 'static'" },
      { table: "gesture_classes", column: "hands_required", ddl: "INTEGER NOT NULL DEFAULT 1" },
      // phrase_mappings: room for a reviewer's reference
      { table: "phrase_mappings", column: "reference_note", ddl: "TEXT NOT NULL DEFAULT ''" },
    ],
  },
  {
    id: "002-authoring-basis",
    description: "Record where each animation's movement came from (legacy / iconic / recalled); not a review",
    addColumns: [{ table: "sign_animations", column: "authoring_basis", ddl: "TEXT NOT NULL DEFAULT 'legacy'" }],
  },
  {
    id: "003-unsupported-entries",
    description: "List planned and retired vocabulary without an animation, with the reason ('' when animated)",
    addColumns: [{ table: "sign_animations", column: "unsupported_reason", ddl: "TEXT NOT NULL DEFAULT ''" }],
  },
];

export function listColumns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

function hasUserData(db: DatabaseSync) {
  const n = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
  return n("recognition_history") + n("gesture_samples") + n("sign_animations") > 0;
}

/** Applies pending migrations. Returns the ids applied in this call. */
export function migrate(db: DatabaseSync, opts: { backupDir?: string } = {}): string[] {
  const done = new Set((db.prepare("SELECT id FROM schema_migrations").all() as { id: string }[]).map((r) => r.id));
  const pending = MIGRATIONS.filter((m) => !done.has(m.id));
  if (pending.length === 0) return [];

  // Snapshot an existing database before changing its schema.
  if (opts.backupDir && hasUserData(db)) {
    mkdirSync(opts.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const target = join(opts.backupDir, `signbridge-before-${pending[0].id}-${stamp}.db`);
    if (!existsSync(target)) db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  }

  const applied: string[] = [];
  for (const m of pending) {
    db.exec("BEGIN");
    try {
      for (const c of m.addColumns) {
        if (!listColumns(db, c.table).includes(c.column)) db.exec(`ALTER TABLE ${c.table} ADD COLUMN ${c.column} ${c.ddl}`);
      }
      db.prepare("INSERT INTO schema_migrations (id) VALUES (?)").run(m.id);
      db.exec("COMMIT");
      applied.push(m.id);
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return applied;
}

// ---- Seeding -----------------------------------------------------------------

const DEFAULT_NOTE = "Not yet reviewed. Compare against a reliable ISL reference (e.g. ISLRTC dictionary) or an ISL-competent reviewer.";
const CHANGED_NOTE = "[Animation changed after it was reviewed: needs a new review.] ";

export function seed(db: DatabaseSync) {
  const gc = db.prepare(
    `INSERT INTO gesture_classes (id, label, category, description, motion, hands_required) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET label = excluded.label, category = excluded.category, description = excluded.description,
       motion = excluded.motion, hands_required = excluded.hands_required`,
  );
  for (const g of GESTURE_CLASSES) gc.run(g.id, g.label, g.category, g.description, g.motion, g.handsRequired);

  // Descriptive fields and timelines follow the code. Review fields (status,
  // note, source, reviewer, date) are owned by the database and never
  // overwritten, except: a review belongs to one specific animation, so if a
  // reviewed timeline changes the sign drops back to unverified with a note.
  const sa = db.prepare(
    `INSERT INTO sign_animations (id, label, category, timeline_json, reference_note, gloss, description, motion, hands_required, non_manual, animation_supported, recognition_class_id, authoring_basis)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       validation_status = CASE WHEN validation_status = 'verified' AND timeline_json <> excluded.timeline_json THEN 'unverified' ELSE validation_status END,
       reference_note = CASE WHEN validation_status = 'verified' AND timeline_json <> excluded.timeline_json THEN '${CHANGED_NOTE}' || reference_note ELSE reference_note END,
       label = excluded.label, category = excluded.category, timeline_json = excluded.timeline_json,
       gloss = excluded.gloss, description = excluded.description, motion = excluded.motion,
       hands_required = excluded.hands_required, non_manual = excluded.non_manual,
       animation_supported = 1, recognition_class_id = excluded.recognition_class_id, authoring_basis = excluded.authoring_basis,
       unsupported_reason = ''`,
  );
  for (const c of SIGN_CLIPS) {
    const faces = [...new Set(c.keyframes.map((k) => k.face).filter((f) => f !== "neutral"))].join(",");
    sa.run(c.id, c.label, c.category, JSON.stringify(c.keyframes), DEFAULT_NOTE, c.gloss, c.description, c.motion, c.twoHanded ? 2 : 1, faces, c.recognitionClass ?? null, c.authoringBasis);
  }

  // Planned and retired entries: listed, never animated. The timeline of a
  // retired row is left as it was stored (history), but never played.
  const ue = db.prepare(
    `INSERT INTO sign_animations (id, label, category, timeline_json, reference_note, gloss, description, motion, hands_required, non_manual, animation_supported, recognition_class_id, authoring_basis, unsupported_reason)
     VALUES (?, ?, ?, '[]', '', ?, ?, 'static', 1, '', 0, NULL, 'none', ?)
     ON CONFLICT(id) DO UPDATE SET label = excluded.label, category = excluded.category, gloss = excluded.gloss, description = excluded.description,
       animation_supported = 0, recognition_class_id = NULL, authoring_basis = 'none', unsupported_reason = excluded.unsupported_reason`,
  );
  for (const u of UNSUPPORTED_ENTRIES) ue.run(u.id, u.label, u.category, u.gloss, u.note, u.reason);

  // A sign removed or renamed in the code is never deleted (its review
  // history stays); it is marked as no longer having an animation.
  const ids = SIGN_CLIPS.map((c) => c.id);
  db.prepare(
    `UPDATE sign_animations SET animation_supported = 0, unsupported_reason = CASE WHEN unsupported_reason = '' THEN 'retired' ELSE unsupported_reason END
     WHERE id NOT IN (${ids.map(() => "?").join(",")})`,
  ).run(...ids);

  const pm = db.prepare(
    `INSERT INTO phrase_mappings (id, phrase, sequence_json) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET phrase = excluded.phrase, sequence_json = excluded.sequence_json`,
  );
  for (const p of PHRASES) pm.run(p.id, p.phrase, JSON.stringify(p.sequence));
}

// ---- Queries shared by the API and the tests ---------------------------------

/** Every vocabulary entry; recognition_supported is derived so it cannot drift from the gesture table. */
export function listVocabulary(db: DatabaseSync): SignAnimationRow[] {
  return db
    .prepare(
      `SELECT s.id, s.label, s.gloss, s.category, s.description, s.motion, s.hands_required, s.non_manual,
              s.animation_supported, s.unsupported_reason, s.recognition_class_id, s.authoring_basis,
              CASE WHEN g.id IS NOT NULL AND g.enabled = 1 THEN 1 ELSE 0 END AS recognition_supported,
              s.validation_status, s.reference_note, s.reference_source, s.reviewed_by, s.reviewed_at
       FROM sign_animations s LEFT JOIN gesture_classes g ON g.id = s.recognition_class_id
       ORDER BY s.rowid`,
    )
    .all() as unknown as SignAnimationRow[];
}

/** All counts shown in the UI, computed by SQLite. */
export function vocabularySummary(db: DatabaseSync): VocabularySummary {
  const base = `FROM sign_animations s LEFT JOIN gesture_classes g ON g.id = s.recognition_class_id`;
  const cols = `COUNT(*) AS total,
       COALESCE(SUM(s.animation_supported = 1), 0) AS animated,
       COALESCE(SUM(s.animation_supported = 0), 0) AS unsupported,
       COALESCE(SUM(s.animation_supported = 0 AND s.unsupported_reason = 'retired'), 0) AS retired,
       COALESCE(SUM(g.id IS NOT NULL AND g.enabled = 1), 0) AS recognisable,
       COALESCE(SUM(s.animation_supported = 1 AND s.validation_status = 'verified'), 0) AS verified,
       COALESCE(SUM(s.animation_supported = 1 AND s.validation_status <> 'verified'), 0) AS unverified`;
  const totals = db.prepare(`SELECT ${cols} ${base}`).get() as unknown as Omit<VocabularySummary, "byCategory">;
  const rows = db.prepare(`SELECT s.category AS category, ${cols} ${base} GROUP BY s.category`).all() as unknown as ({ category: string } & VocabularySummary["byCategory"][string])[];
  const byCategory: VocabularySummary["byCategory"] = {};
  for (const { category, ...r } of rows) byCategory[category] = { ...r };
  return { ...totals, byCategory };
}

/** Stores a review. An entry with no animation has nothing to review. */
export function recordReview(db: DatabaseSync, id: string, r: ReviewInput): { ok: true } | { ok: false; status: number; error: string } {
  const row = db.prepare("SELECT animation_supported FROM sign_animations WHERE id = ?").get(id) as { animation_supported: number } | undefined;
  if (!row) return { ok: false, status: 404, error: "Sign not found" };
  if (!row.animation_supported) return { ok: false, status: 409, error: "This entry has no animation, so there is nothing to review yet" };
  db.prepare(
    `UPDATE sign_animations
     SET validation_status = ?, reference_note = ?, reference_source = ?, reviewed_by = ?,
         reviewed_at = CASE WHEN ? = 'verified' THEN datetime('now') ELSE NULL END
     WHERE id = ?`,
  ).run(r.validation_status, r.reference_note, r.reference_source, r.reviewed_by, r.validation_status, id);
  return { ok: true };
}

// Signs generated by Gemini, kept so a word is generated once and then plays
// the same way every time (and offline). Separate from the curated library:
// these rows never count as vocabulary and are never seeded.
const AI_SCHEMA = `
CREATE TABLE IF NOT EXISTS ai_signs (
  language TEXT NOT NULL,
  gloss TEXT NOT NULL,
  word TEXT NOT NULL,
  clip_json TEXT NOT NULL,
  uses INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (language, gloss)
);
`;

export interface AiSignRow {
  language: string;
  gloss: string;
  word: string;
  clip_json: string;
  uses: number;
  created_at: string;
}

export function getAiSign(db: DatabaseSync, language: string, gloss: string): AiSignRow | undefined {
  return db.prepare("SELECT * FROM ai_signs WHERE language = ? AND gloss = ?").get(language, gloss) as AiSignRow | undefined;
}

export function saveAiSign(db: DatabaseSync, language: string, gloss: string, word: string, clipJson: string) {
  db.prepare("INSERT INTO ai_signs (language, gloss, word, clip_json) VALUES (?, ?, ?, ?) ON CONFLICT(language, gloss) DO UPDATE SET word = excluded.word, clip_json = excluded.clip_json, uses = 1, created_at = datetime('now')").run(language, gloss, word, clipJson);
}

export function touchAiSign(db: DatabaseSync, language: string, gloss: string) {
  db.prepare("UPDATE ai_signs SET uses = uses + 1 WHERE language = ? AND gloss = ?").run(language, gloss);
}

export function listAiSigns(db: DatabaseSync, language?: string, limit = 500): AiSignRow[] {
  return (
    language
      ? db.prepare("SELECT * FROM ai_signs WHERE language = ? ORDER BY uses DESC, created_at DESC LIMIT ?").all(language, limit)
      : db.prepare("SELECT * FROM ai_signs ORDER BY created_at DESC LIMIT ?").all(limit)
  ) as unknown as AiSignRow[];
}

export function deleteAiSign(db: DatabaseSync, language: string, gloss: string): boolean {
  return Number(db.prepare("DELETE FROM ai_signs WHERE language = ? AND gloss = ?").run(language, gloss).changes) > 0;
}

// One row per run of a scheduled task (lib/scheduler.ts). The keys prevent
// duplicates: one row per task and time slot, and one running row per task.
const JOBS_SCHEMA = `
CREATE TABLE IF NOT EXISTS job_runs (
  job_id TEXT NOT NULL,
  scheduled_for TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  error TEXT,
  PRIMARY KEY (job_id, scheduled_for)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_job_runs_running ON job_runs(job_id) WHERE status = 'running';
`;

const BACKUP_PREFIX = "signbridge-scheduled-";

/** Writes a copy of the database and keeps the newest `keep` scheduled copies. Other backups are never touched. */
export function backupDatabase(db: DatabaseSync, dir: string, keep: number): string {
  mkdirSync(dir, { recursive: true });
  const name = `${BACKUP_PREFIX}${new Date().toISOString().replace(/[:.]/g, "-")}.db`;
  db.exec(`VACUUM INTO '${join(dir, name).replace(/'/g, "''")}'`);
  const copies = readdirSync(dir).filter((f) => f.startsWith(BACKUP_PREFIX) && f.endsWith(".db")).sort();
  for (const old of copies.slice(0, -keep)) rmSync(join(dir, old));
  return name;
}

/** Creates the base schema, applies migrations and seeds. Safe to run on every start. */
export function initDatabase(db: DatabaseSync, opts: { backupDir?: string } = {}) {
  db.exec(SCHEMA);
  db.exec(AI_SCHEMA);
  db.exec(JOBS_SCHEMA);
  const applied = migrate(db, opts);
  seed(db);
  return applied;
}

const globalForDb = globalThis as unknown as { __signbridgeDb?: DatabaseSync };

/** Vercel's disk is read-only: there the vocabulary is built in memory and nothing written to SQLite lasts. */
export function dbIsTemporary(): boolean {
  return Boolean(process.env.VERCEL);
}

export function getDb(): DatabaseSync {
  if (!globalForDb.__signbridgeDb && dbIsTemporary()) {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    initDatabase(db);
    globalForDb.__signbridgeDb = db;
  }
  if (!globalForDb.__signbridgeDb) {
    mkdirSync(DATA_DIR, { recursive: true });
    const db = new DatabaseSync(DB_PATH, { timeout: 5000 });
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    const applied = initDatabase(db, { backupDir: BACKUP_DIR });
    if (applied.length) console.log(`[signbridge] applied database migrations: ${applied.join(", ")}`);
    globalForDb.__signbridgeDb = db;
  }
  return globalForDb.__signbridgeDb;
}

export function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
