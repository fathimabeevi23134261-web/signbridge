import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getShape } from "@/animation/hand-poses/shapes";
import { resolvePose3d } from "@/animation/three/pose3d";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import { UNSUPPORTED_ENTRIES } from "@/features/vocabulary/data";

// Audit of every vocabulary entry: an entry either has a clip that really
// plays, or is listed as unsupported with a reason. Nothing in between.
describe("vocabulary animation audit", () => {
  it("covers all 91 entries exactly once: animated or unsupported, never both", () => {
    const animated = new Set(SIGN_CLIPS.map((c) => c.id));
    const unsupported = new Set(UNSUPPORTED_ENTRIES.map((e) => e.id));
    for (const id of unsupported) assert.ok(!animated.has(id), `${id} is both animated and unsupported`);
    assert.equal(animated.size, SIGN_CLIPS.length, "duplicate clip ids");
    assert.equal(animated.size + unsupported.size, 91);
  });

  it("every unsupported entry gives a reason and a note", () => {
    for (const e of UNSUPPORTED_ENTRIES) {
      assert.ok(e.reason === "awaiting-reference" || e.reason === "retired", e.id);
      assert.ok(e.note.trim().length > 10, `${e.id} has no note`);
    }
  });

  for (const clip of SIGN_CLIPS) {
    it(`${clip.id} plays: known shapes, real movement, finite 3D pose`, () => {
      assert.ok(clip.keyframes.length >= 2, "needs at least two keyframes");
      for (const k of clip.keyframes) for (const h of [k.right, k.left]) if (h) assert.ok(getShape(h.shape), `unknown shape ${h.shape}`);
      const tl = compileTimeline([clip]);
      const { start, end } = tl.clips[0];
      assert.ok(end - start >= 600, "too short to follow");
      const p0 = resolvePose(tl, start).right!;
      let move = 0;
      let shapeChange = false;
      for (let t = start; t <= end; t += 40) {
        const p = resolvePose(tl, t).right!;
        move = Math.max(move, Math.hypot(p.x - p0.x, p.y - p0.y, (p.rot - p0.rot) / 3));
        if (p.shapeA !== p.shapeB) shapeChange = true;
        const q = resolvePose3d(tl, t);
        for (const h of [q.right, q.left]) if (h) assert.ok([h.x, h.y, h.z, h.yaw, h.rot, h.flex ?? 0].every(Number.isFinite), `non-finite 3D pose at ${t}`);
      }
      assert.ok(move >= 3 || shapeChange, "frozen: no movement and no handshape change");
    });
  }

  it("no two words share the same hand movement", () => {
    const seen = new Map<string, string>();
    for (const c of SIGN_CLIPS) {
      const sig = JSON.stringify(c.keyframes.map((k) => [k.right, k.left]));
      assert.ok(!seen.has(sig), `${c.id} repeats ${seen.get(sig)}`);
      seen.set(sig, c.id);
    }
  });
});
