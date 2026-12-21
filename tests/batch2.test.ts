import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { handPointWorld } from "@/animation/hand-poses/geometry";
import { SIGN_CLIPS, SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import { parseText } from "@/features/text-to-sign/parse";
import { WORD_ALIASES } from "@/features/vocabulary/data";
import { initDatabase } from "@/lib/db";

const BATCH2 = ["namaste", "bye", "me", "you", "come", "go", "sleep", "time", "phone", "toilet", "house", "eat", "drink", "doctor", "stop", "male", "baby", "what"];

describe("Batch 2 vocabulary", () => {
  it("adds the 18 word signs, each with a non-legacy authoring basis and no camera recognition", () => {
    for (const id of BATCH2) {
      const c = SIGN_CLIP_MAP[id];
      assert.ok(c, id);
      assert.ok(c.authoringBasis !== "legacy", `${id}: ${c.authoringBasis}`);
      if (c.authoringBasis === "illustrated") assert.ok((c.sourceNote ?? "").length > 20, `${id}: an illustrated clip must cite its source`);
      assert.equal(c.recognitionClass, undefined, `${id} must not claim recognition`);
      assert.ok(c.description.length > 30, `${id} needs a real description`);
    }
    assert.equal(SIGN_CLIPS.length, 13 + BATCH2.length);
    assert.equal(new Set(SIGN_CLIPS.map((c) => c.id)).size, SIGN_CLIPS.length, "ids are unique");
  });

  it("every new sign is stored unverified with its authoring basis", () => {
    const db = new DatabaseSync(":memory:");
    initDatabase(db);
    const rows = db.prepare(`SELECT id, validation_status, authoring_basis FROM sign_animations WHERE id IN (${BATCH2.map(() => "?").join(",")})`).all(...BATCH2) as {
      id: string;
      validation_status: string;
      authoring_basis: string;
    }[];
    assert.equal(rows.length, BATCH2.length);
    for (const r of rows) {
      assert.equal(r.validation_status, "unverified", r.id);
      assert.equal(r.authoring_basis, SIGN_CLIP_MAP[r.id].authoringBasis, r.id);
    }
  });

  it("declared contacts really touch (within 6 px on the stage)", () => {
    let checked = 0;
    for (const c of SIGN_CLIPS)
      for (const ct of c.contacts ?? []) {
        const kf = c.keyframes.find((k) => k.t === ct.t);
        assert.ok(kf, `${c.id}: no keyframe at ${ct.t}`);
        const p = handPointWorld(kf.right, ct.right, "right");
        let q: { x: number; y: number };
        if ("left" in ct.target) {
          assert.ok(kf.left, `${c.id}: contact with the left hand needs a left hand`);
          q = handPointWorld(kf.left, ct.target.left, "left");
        } else q = ct.target;
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        assert.ok(d <= 6, `${c.id}: ${ct.right} is ${d.toFixed(1)} px from its target`);
        checked++;
      }
    assert.ok(checked >= 9, `expected contacts to be declared, found ${checked}`);
  });

  it("every avatar hand position is reachable by the arm and stays on the stage", () => {
    const REACH = 92 + 90; // upper arm + forearm
    const SR = { x: 176, y: 222 };
    const SL = { x: 304, y: 222 };
    for (const c of SIGN_CLIPS.filter((x) => x.view === "avatar"))
      for (const k of c.keyframes) {
        assert.ok(Math.hypot(k.right.x - SR.x, k.right.y - SR.y) <= REACH, `${c.id} @${k.t}: right hand out of reach`);
        if (k.left) assert.ok(Math.hypot(k.left.x - SL.x, k.left.y - SL.y) <= REACH, `${c.id} @${k.t}: left hand out of reach`);
        for (const hk of [k.right, k.left]) if (hk) assert.ok(hk.x > 20 && hk.x < 460 && hk.y > 20 && hk.y < 410, `${c.id} @${k.t}: off stage`);
      }
  });

  it("each clip compiles and resolves to finite poses throughout", () => {
    for (const c of SIGN_CLIPS) {
      const tl = compileTimeline([c]);
      for (let t = 0; t <= tl.duration; t += 50) {
        const p = resolvePose(tl, t);
        assert.ok(Number.isFinite(p.right.x) && Number.isFinite(p.right.y) && Number.isFinite(p.right.rot), `${c.id} @${t}`);
      }
    }
  });

  it("maps the new words and synonyms, and still refuses unknown words", () => {
    for (const id of BATCH2) assert.ok(Object.values(WORD_ALIASES).includes(id), `${id} has no text mapping`);
    assert.deepEqual(
      parseText("Namaste doctor banana").map((t) => (t.kind === "sign" ? t.clipIds[0] : `?${t.text}`)),
      ["namaste", "doctor", "?banana"],
    );
    assert.deepEqual(parseText("washroom")[0], { kind: "sign", text: "washroom", clipIds: ["toilet"], source: "word" });
    // deferred signs are not silently substituted
    for (const w of ["mother", "father", "water", "happy", "where", "hospital"]) assert.equal(parseText(w)[0].kind, "unsupported", w);
  });
});

describe("renaming a sign is non-destructive", () => {
  it("keeps a retired record (and its review) but marks it as having no animation", () => {
    const db = new DatabaseSync(":memory:");
    initDatabase(db);
    // the retired FATHER record is seeded (Batch 4); a note on it must survive restarts
    db.exec("UPDATE sign_animations SET reference_note = 'kept' WHERE id = 'father'");
    initDatabase(db);
    const row = db.prepare("SELECT animation_supported, reference_note FROM sign_animations WHERE id = 'father'").get() as { animation_supported: number; reference_note: string };
    assert.equal(row.animation_supported, 0);
    assert.equal(row.reference_note, "kept");
    assert.equal((db.prepare("SELECT animation_supported FROM sign_animations WHERE id = 'male'").get() as { animation_supported: number }).animation_supported, 1);
  });
});