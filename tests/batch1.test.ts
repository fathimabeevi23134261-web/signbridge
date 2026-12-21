import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BODY } from "@/animation/body";
import { fingerGeom, handPointLocal, handPointWorld, placeHand, rotateAbout, thumbGeom, type HandPoint } from "@/animation/hand-poses/geometry";
import { HAND_SHAPES } from "@/animation/hand-poses/shapes";
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import { FACE_STATES, SIGN_CATEGORIES, type Facing, type HandKey } from "@/animation/types";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";
import { initDatabase, listColumns, MIGRATIONS } from "@/lib/db";
import { parseReview } from "@/lib/review";

// The schema exactly as it existed before Batch 1.
const LEGACY_SCHEMA = `
CREATE TABLE gesture_classes (id TEXT PRIMARY KEY, label TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE gesture_samples (id INTEGER PRIMARY KEY AUTOINCREMENT, class_id TEXT NOT NULL REFERENCES gesture_classes(id) ON DELETE CASCADE, feature_json TEXT NOT NULL, source TEXT NOT NULL, session_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE sign_animations (id TEXT PRIMARY KEY, label TEXT NOT NULL, category TEXT NOT NULL, timeline_json TEXT NOT NULL, validation_status TEXT NOT NULL DEFAULT 'unverified', reference_note TEXT NOT NULL DEFAULT '');
CREATE TABLE phrase_mappings (id TEXT PRIMARY KEY, phrase TEXT NOT NULL UNIQUE, sequence_json TEXT NOT NULL, validation_status TEXT NOT NULL DEFAULT 'unverified');
CREATE TABLE recognition_history (id INTEGER PRIMARY KEY AUTOINCREMENT, event_type TEXT NOT NULL, predicted_label TEXT, confidence REAL, corrected_label TEXT, input_text TEXT, classifier TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`;

function legacyDb(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(LEGACY_SCHEMA);
  db.exec("INSERT INTO gesture_classes (id, label, category, description) VALUES ('one', 'One', 'number', 'old')");
  db.exec("INSERT INTO gesture_samples (class_id, feature_json, source, session_id) VALUES ('one', '[1,2]', 'manual', 's1')");
  const h = db.prepare("INSERT INTO recognition_history (event_type, predicted_label, confidence, corrected_label) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 43; i++) h.run(i < 23 ? "recognition" : "text_to_sign", "one", 0.9, i < 5 ? "two" : null);
  // a sign reviewed in the old version, with the exact timeline the code has today
  const hello = SIGN_CLIPS.find((c) => c.id === "hello")!;
  db.prepare("INSERT INTO sign_animations (id, label, category, timeline_json, validation_status, reference_note) VALUES (?, ?, ?, ?, 'verified', 'Checked by X')").run(
    "hello",
    "Hello",
    "word",
    JSON.stringify(hello.keyframes),
  );
  // a reviewed sign whose stored timeline differs from the code
  db.prepare("INSERT INTO sign_animations (id, label, category, timeline_json, validation_status, reference_note) VALUES ('yes', 'Yes', 'word', '[]', 'verified', 'Checked by Y')").run();
  return db;
}

const count = (db: DatabaseSync, sql: string) => (db.prepare(sql).get() as { n: number }).n;

describe("database migration (non-destructive)", () => {
  it("adds every new column and keeps history, corrections, samples and reviews", () => {
    const db = legacyDb();
    const applied = initDatabase(db);
    assert.deepEqual(applied, MIGRATIONS.map((m) => m.id));
    for (const m of MIGRATIONS) for (const c of m.addColumns) assert.ok(listColumns(db, c.table).includes(c.column), `${c.table}.${c.column}`);
    assert.equal(count(db, "SELECT COUNT(*) n FROM recognition_history"), 43);
    assert.equal(count(db, "SELECT COUNT(*) n FROM recognition_history WHERE corrected_label IS NOT NULL"), 5);
    assert.equal(count(db, "SELECT COUNT(*) n FROM gesture_samples"), 1);
    const hello = db.prepare("SELECT validation_status, reference_note FROM sign_animations WHERE id = 'hello'").get() as Record<string, string>;
    assert.deepEqual({ ...hello }, { validation_status: "verified", reference_note: "Checked by X" });
  });

  it("is idempotent: a second start applies nothing and changes no data", () => {
    const db = legacyDb();
    initDatabase(db);
    const before = JSON.stringify(db.prepare("SELECT * FROM sign_animations ORDER BY id").all());
    assert.deepEqual(initDatabase(db), []);
    assert.equal(JSON.stringify(db.prepare("SELECT * FROM sign_animations ORDER BY id").all()), before);
    assert.equal(count(db, "SELECT COUNT(*) n FROM recognition_history"), 43);
  });

  it("a review is tied to the animation: a changed timeline drops back to unverified", () => {
    const db = legacyDb();
    initDatabase(db);
    const yes = db.prepare("SELECT validation_status, reference_note FROM sign_animations WHERE id = 'yes'").get() as Record<string, string>;
    assert.equal(yes.validation_status, "unverified");
    assert.match(yes.reference_note, /needs a new review/);
    assert.match(yes.reference_note, /Checked by Y/, "the old note is kept");
  });

  it("snapshots an existing database before migrating", () => {
    const dir = mkdtempSync(join(tmpdir(), "sb-mig-"));
    try {
      const db = legacyDb(join(dir, "test.db"));
      initDatabase(db, { backupDir: join(dir, "backups") });
      db.close();
      const files = readdirSync(join(dir, "backups"));
      assert.equal(files.length, 1);
      const snap = new DatabaseSync(join(dir, "backups", files[0]), { readOnly: true });
      assert.equal(count(snap, "SELECT COUNT(*) n FROM recognition_history"), 43);
      assert.ok(!listColumns(snap, "sign_animations").includes("motion"), "snapshot is the pre-migration schema");
      snap.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("separate capabilities", () => {
  const RECOGNITION_SQL = `SELECT s.id, CASE WHEN g.id IS NOT NULL AND g.enabled = 1 THEN 1 ELSE 0 END AS rec, s.animation_supported AS anim, s.validation_status AS val
     FROM sign_animations s LEFT JOIN gesture_classes g ON g.id = s.recognition_class_id`;

  it("animation does not imply recognition, and recognition follows the gesture table", () => {
    const db = new DatabaseSync(":memory:");
    initDatabase(db);
    const rows = Object.fromEntries((db.prepare(RECOGNITION_SQL).all() as { id: string; rec: number; anim: number; val: string }[]).map((r) => [r.id, r]));
    assert.equal(rows.hello.anim, 1);
    assert.equal(rows.hello.rec, 0, "hello is animated but not camera-recognisable");
    assert.equal(rows.good.rec, 1);
    assert.equal(rows["num-3"].rec, 1);
    db.exec("UPDATE gesture_classes SET enabled = 0 WHERE id = 'good'");
    const good = db.prepare(`${RECOGNITION_SQL} WHERE s.id = 'good'`).get() as { rec: number; anim: number; val: string };
    assert.equal(good.rec, 0);
    assert.equal(good.anim, 1, "disabling recognition leaves the animation");
    assert.equal(good.val, "unverified", "neither capability marks a sign as reviewed");
  });

  it("every linked recognition class exists, and all clips start unverified in a fresh database", () => {
    const ids = new Set(GESTURE_CLASSES.map((g) => g.id));
    for (const c of SIGN_CLIPS) if (c.recognitionClass) assert.ok(ids.has(c.recognitionClass), c.id);
    assert.equal(SIGN_CLIPS.filter((c) => c.recognitionClass).length, 6, "no new sign gains camera recognition just by being animated");
    const db = new DatabaseSync(":memory:");
    initDatabase(db);
    assert.equal(count(db, "SELECT COUNT(*) n FROM sign_animations WHERE validation_status <> 'unverified'"), 0);
  });

  it("every clip has a known category and motion type", () => {
    for (const c of SIGN_CLIPS) {
      assert.ok((SIGN_CATEGORIES as readonly string[]).includes(c.category), `${c.id}: ${c.category}`);
      assert.ok(c.motion === "static" || c.motion === "dynamic", c.id);
    }
  });
});

describe("review submissions", () => {
  it("refuses to mark a sign reviewed without a source or reviewer", () => {
    assert.equal(parseReview({ validation_status: "verified", reference_note: "looks fine" }).ok, false);
    assert.equal(parseReview({ validation_status: "verified", reference_source: "  ", reviewed_by: "a" }).ok, false);
    assert.equal(parseReview({ validation_status: "maybe" }).ok, false);
    assert.equal(parseReview(null).ok, false);
  });
  it("accepts a cited source or a named reviewer, and allows reverting to unverified", () => {
    assert.equal(parseReview({ validation_status: "verified", reference_source: "ISLRTC dictionary entry" }).ok, true);
    assert.equal(parseReview({ validation_status: "verified", reviewed_by: "R. Reviewer" }).ok, true);
    assert.equal(parseReview({ validation_status: "unverified" }).ok, true);
  });
});

describe("animation rig geometry", () => {
  const FACINGS: Facing[] = ["palm", "back", "side"];
  const finite = (p: { x: number; y: number }) => Number.isFinite(p.x) && Number.isFinite(p.y);

  it("has the 15 Batch 1 handshapes, each with a readable name", () => {
    const added = ["fistThumbSide", "cShape", "oShape", "flatO", "cupped", "claw", "lShape", "yShape", "pinkyUp", "twoTogether", "bentV", "hookIndex", "pinch", "ringPinch", "threeThumb"];
    for (const id of added) assert.ok(HAND_SHAPES[id], id);
    assert.equal(Object.keys(HAND_SHAPES).length, 9 + added.length + 1); // + pointForward (Batch 2)
    for (const s of Object.values(HAND_SHAPES)) assert.ok(s.name.length > 5 && s.id.length > 0);
  });

  it("every shape produces finite geometry in palm, back and side views", () => {
    for (const s of Object.values(HAND_SHAPES))
      for (const f of FACINGS) {
        s.fingers.forEach((st, i) => {
          const g = fingerGeom(i, st, s.spread, f);
          assert.ok(g.segs.length > 0 && g.segs.every((seg) => finite(seg.a) && finite(seg.b)) && finite(g.tip), `${s.id} ${f} finger ${i}`);
        });
        assert.ok(finite(thumbGeom(s, f).tip), `${s.id} ${f} thumb`);
      }
  });

  it("a touching thumb meets its fingertip (O, flat O, pinch)", () => {
    const names = ["index", "middle", "ring", "pinky"] as const;
    for (const s of Object.values(HAND_SHAPES).filter((x) => x.thumb === "touch"))
      for (const f of FACINGS) {
        const tip = handPointLocal(s.id, f, names[s.touches ?? 0]);
        const t = handPointLocal(s.id, f, "thumb");
        assert.ok(Math.hypot(tip.x - t.x, tip.y - t.y) <= 3, `${s.id} ${f}`);
      }
  });

  it("the flat hand keeps its exact geometry, with the index finger beside the thumb", () => {
    // Index finger of the flat hand: rect from y=-36 to y=-82 at x=14.5, turned +2 degrees about (14.5,-46).
    // (Mirrored on 19 Dec 2026: the index previously sat at x=-15, beside the little finger's side, opposite the thumb.)
    const g = fingerGeom(0, "ext", false, "palm");
    const a = rotateAbout({ x: 14.5, y: -36 }, { x: 14.5, y: -46 }, 2);
    const b = rotateAbout({ x: 14.5, y: -82 }, { x: 14.5, y: -46 }, 2);
    assert.ok(Math.hypot(g.segs[0].a.x - a.x, g.segs[0].a.y - a.y) < 1e-9);
    assert.ok(Math.hypot(g.segs[0].b.x - b.x, g.segs[0].b.y - b.y) < 1e-9);
  });

  it("is anatomically ordered: thumb, index, middle, ring, little finger", () => {
    const thumbX = thumbGeom(HAND_SHAPES.open, "palm").segs[0].a.x;
    const xs = [0, 1, 2, 3].map((i) => fingerGeom(i, "ext", false, "palm").segs[0].a.x);
    // index is the finger nearest the thumb, the little finger the farthest
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(thumbX - xs[i]) < Math.abs(thumbX - xs[i + 1]), `finger ${i} should be nearer the thumb than finger ${i + 1}`);
  });

  it("placeHand puts the chosen point exactly on a body location", () => {
    const cases: [Omit<HandKey, "x" | "y">, HandPoint, "right" | "left"][] = [
      [{ rot: 0, shape: "index", facing: "palm" }, "index", "right"],
      [{ rot: -35, shape: "flat", facing: "back", scale: 1.15 }, "middle", "right"],
      [{ rot: 80, shape: "oShape", facing: "side" }, "thumb", "left"],
      [{ rot: 10, shape: "fist", facing: "back" }, "palm", "left"],
    ];
    for (const [key, point, side] of cases)
      for (const target of [BODY.chin, BODY.chest, BODY.templeR]) {
        const placed = placeHand(key, point, target, side);
        const got = handPointWorld(placed, point, side);
        assert.ok(Math.hypot(got.x - target.x, got.y - target.y) < 1e-9, `${key.shape} ${point} ${side}`);
      }
  });

  it("defines the new facial states alongside the original 4", () => {
    assert.deepEqual(FACE_STATES, ["neutral", "smile", "brows-up", "concern", "brows-down", "sad", "fear", "anger", "eyes-closed"]);
  });
});
