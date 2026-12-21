import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SIGN_CLIP_MAP, SIGN_CLIPS } from "@/animation/timelines/signs";
import { buildSkipLookup, explainSkipped } from "@/features/text-to-sign/explain";
import { parseText } from "@/features/text-to-sign/parse";
import { filterEntries, initialLetter, letterIndex, type BrowseFilters } from "@/features/vocabulary/browse";
import { UNSUPPORTED_ENTRIES } from "@/features/vocabulary/data";
import { initDatabase, listVocabulary, recordReview, vocabularySummary } from "@/lib/db";

const fresh = () => {
  const db = new DatabaseSync(":memory:");
  initDatabase(db);
  return db;
};
const hasClip = (id: string) => !!SIGN_CLIP_MAP[id];
const F: BrowseFilters = { query: "", category: "all", availability: "all", review: "all", letter: null, sort: "category" };

describe("unsupported entries are listed, never animated", () => {
  it("seeds 26 letters, numbers 0 and 6–9, the deferred words and the retired FATHER, all without animation", () => {
    const rows = listVocabulary(fresh());
    const unsupported = rows.filter((r) => !r.animation_supported);
    assert.equal(unsupported.length, UNSUPPORTED_ENTRIES.length);
    assert.equal(unsupported.filter((r) => r.category === "alphabet").length, 26);
    assert.deepEqual(unsupported.filter((r) => r.category === "number").map((r) => r.id).sort(), ["num-0", "num-6", "num-7", "num-8", "num-9"]);
    for (const r of unsupported) {
      assert.ok(r.unsupported_reason === "awaiting-reference" || r.unsupported_reason === "retired", r.id);
      assert.equal(r.authoring_basis, "none", r.id);
      assert.equal(r.recognition_supported, 0, r.id);
      assert.ok(r.description.length > 30, `${r.id} must explain why it is unsupported`);
    }
    assert.equal(unsupported.find((r) => r.id === "father")?.unsupported_reason, "retired");
  });

  it("no unsupported entry shares an id with an animated clip", () => {
    for (const u of UNSUPPORTED_ENTRIES) assert.equal(SIGN_CLIP_MAP[u.id], undefined, u.id);
  });

  it("animated entries carry no unsupported reason", () => {
    for (const r of listVocabulary(fresh()).filter((x) => x.animation_supported)) assert.equal(r.unsupported_reason, "", r.id);
  });
});

describe("counts come from SQLite", () => {
  it("totals add up and match the data", () => {
    const db = fresh();
    const s = vocabularySummary(db);
    const rows = listVocabulary(db);
    assert.equal(s.total, rows.length);
    assert.equal(s.total, s.animated + s.unsupported);
    assert.equal(s.animated, SIGN_CLIPS.length);
    assert.equal(s.recognisable, 6);
    assert.equal(s.verified, 0);
    assert.equal(s.unverified, s.animated);
    assert.equal(s.retired, 1);
    assert.deepEqual({ a: s.byCategory.alphabet.animated, u: s.byCategory.alphabet.unsupported }, { a: 0, u: 26 });
    assert.equal(s.byCategory.emotion.animated, 0);
  });

  it("follows database changes (disabling a gesture, recording a review)", () => {
    const db = fresh();
    db.exec("UPDATE gesture_classes SET enabled = 0 WHERE id = 'good'");
    assert.equal(vocabularySummary(db).recognisable, 5);
    assert.deepEqual(recordReview(db, "hello", { validation_status: "verified", reference_source: "test source", reviewed_by: "", reference_note: "" }), { ok: true });
    const s = vocabularySummary(db);
    assert.equal(s.verified, 1);
    assert.equal(s.unverified, s.animated - 1);
  });
});

describe("reviews", () => {
  it("refuses to review an entry that has no animation", () => {
    const db = fresh();
    const r = recordReview(db, "water", { validation_status: "verified", reference_source: "x source", reviewed_by: "", reference_note: "" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 409);
    assert.equal(recordReview(db, "nope", { validation_status: "unverified", reference_source: "", reviewed_by: "", reference_note: "" }).ok, false);
    const row = db.prepare("SELECT validation_status FROM sign_animations WHERE id = 'water'").get() as { validation_status: string };
    assert.equal(row.validation_status, "unverified");
  });
});

describe("vocabulary browsing", () => {
  const rows = listVocabulary(fresh());

  it("filters by availability, letter, category and review independently", () => {
    const unsupported = filterEntries(rows, { ...F, availability: "unsupported" }, hasClip);
    assert.ok(unsupported.length > 0 && unsupported.every((r) => !r.animation_supported));
    const camera = filterEntries(rows, { ...F, availability: "camera" }, hasClip);
    assert.equal(camera.length, 6);
    const h = filterEntries(rows, { ...F, letter: "H" }, hasClip);
    assert.ok(h.every((r) => initialLetter(r.label) === "H"));
    assert.ok(["hello", "help", "house", "letter-h"].every((id) => h.some((r) => r.id === id)));
    // review filters only ever return animated entries
    assert.ok(filterEntries(rows, { ...F, review: "unverified" }, hasClip).every((r) => r.animation_supported));
    assert.ok(filterEntries(rows, { ...F, category: "alphabet", availability: "animated" }, hasClip).length === 0);
  });

  it("sorts A–Z on request, and by category with animated entries first otherwise", () => {
    const az = filterEntries(rows, { ...F, sort: "az" }, hasClip).map((r) => r.label);
    assert.deepEqual(az, [...az].sort((a, b) => a.localeCompare(b)));
    const all = filterEntries(rows, F, hasClip);
    const cut = all.findIndex((r) => !r.animation_supported);
    assert.equal(cut, SIGN_CLIPS.length, "every animated sign is listed before any unsupported entry");
    const greet = filterEntries(rows, { ...F, category: "greeting" }, hasClip);
    const firstUnsupported = greet.findIndex((r) => !r.animation_supported);
    assert.ok(firstUnsupported > 0 && greet.slice(firstUnsupported).every((r) => !r.animation_supported));
  });

  it("the A–Z index does not present letters without animations as available", () => {
    const idx = Object.fromEntries(letterIndex(rows, hasClip).map((b) => [b.letter, b]));
    assert.equal(Object.keys(idx).length, 26);
    assert.equal(idx.Z.animated, 0, "only unsupported entries (Z, Zero) start with Z");
    assert.ok(idx.Z.total >= 2);
    assert.ok(idx.H.animated >= 3);
    for (const b of Object.values(idx)) assert.ok(b.animated <= b.total);
  });
});

describe("Text to Sign: skipped words and fingerspelling", () => {
  const lookup = buildSkipLookup(listVocabulary(fresh()));

  it("explains why a word was skipped, without suggesting another sign", () => {
    assert.equal(explainSkipped("water", lookup).kind, "awaiting-reference");
    assert.equal(explainSkipped("Father", lookup).kind, "retired");
    assert.equal(explainSkipped("6", lookup).kind, "awaiting-reference");
    assert.equal(explainSkipped("banana", lookup).kind, "not-in-vocabulary");
    // typed single letters are words, not fingerspelling requests
    assert.equal(explainSkipped("a", lookup).kind, "not-in-vocabulary");
  });

  it("fingerspelling stays disabled: letters and unsupported numbers are never played", () => {
    assert.ok(parseText("a b c z").every((t) => t.kind === "unsupported"));
    assert.ok(parseText("0 6 7 8 9 zero six").every((t) => t.kind === "unsupported"));
    assert.ok(parseText("water father").every((t) => t.kind === "unsupported"));
  });
});
