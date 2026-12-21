import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { HAND_SHAPES } from "@/animation/hand-poses/shapes";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import { slug, toClip, toCompact, type AiKeyframe } from "@/features/ai/ai-sign";

const hand = (x: number, y: number, shape = "flat", facing = "palm") => ({ x, y, rot: 0, shape, facing, scale: 1 });

describe("AI sign validator", () => {
  it("turns well-formed Gemini keyframes into a playable clip", () => {
    const clip = toClip({
      gloss: "water",
      word: "water",
      description: "W hand taps the chin.",
      language: "ISL",
      keyframes: [
        { t: 0, right: hand(230, 160, "three") },
        { t: 300, right: hand(236, 152, "three") },
        { t: 600, right: hand(230, 160, "three") },
      ],
    });
    assert.ok(clip);
    assert.equal(clip.id, "ai-isl-water");
    assert.equal(clip.gloss, "WATER");
    assert.equal(clip.authoringBasis, "ai-generated");
    assert.equal(clip.motion, "dynamic");
    const tl = compileTimeline([clip]);
    assert.ok(tl.duration > 0);
    assert.doesNotThrow(() => resolvePose(tl, tl.duration / 2));
  });

  it("clamps out-of-range values and replaces unknown shapes, facings and faces", () => {
    const clip = toClip({
      gloss: "X",
      word: "x",
      description: "",
      language: "ASL",
      keyframes: [{ t: -50, right: { x: 9999, y: -10, rot: 720, shape: "banana", facing: "up", scale: 9 }, left: { x: Number.NaN, y: 200, rot: 0, shape: "fist", facing: "back" }, face: "smirk" }] as AiKeyframe[],
    });
    assert.ok(clip);
    const k = clip.keyframes[0];
    assert.equal(k.t, 0);
    // pulled back inside the right arm's reach and its side of the body
    assert.ok(k.right.x <= 315, `x ${k.right.x}`);
    assert.ok(Math.hypot(k.right.x - 176, k.right.y - 222) <= 166, `reach ${k.right.x},${k.right.y}`);
    assert.equal(k.right.rot, 180);
    assert.equal(k.right.shape, "flat");
    assert.equal(k.right.facing, "palm");
    assert.equal(k.right.scale, 1.6);
    assert.equal(k.face, "neutral");
    assert.equal(k.left?.x, 320, "NaN falls back to the left rest position");
    assert.ok(clip.twoHanded);
    // a single pose gets a hold so it can be read
    assert.ok(clip.keyframes.length >= 2);
  });

  it("orders keyframes, keeps them apart in time and caps the duration", () => {
    const keys = [5000, 0, 10, 20, 3400].map((t) => ({ t, right: hand(200, 200) }));
    const clip = toClip({ gloss: "A", word: "a", description: "", language: "ISL", keyframes: keys });
    assert.ok(clip);
    const ts = clip.keyframes.map((k) => k.t);
    for (let i = 1; i < ts.length; i++) assert.ok(ts[i] - ts[i - 1] >= 120, `${ts}`);
    assert.ok(ts.at(-1)! <= 3500);
  });

  it("returns null when nothing usable came back", () => {
    assert.equal(toClip({ gloss: "A", word: "a", description: "", language: "ISL", keyframes: [] }), null);
    assert.equal(toClip({ gloss: "A", word: "a", description: "", language: "ISL", keyframes: "nope" as unknown as AiKeyframe[] }), null);
  });

  it("round-trips a curated clip through the compact format", () => {
    const src = SIGN_CLIP_MAP.bye;
    const compact = toCompact(src);
    const clip = toClip({ gloss: compact.gloss, word: "bye", description: compact.description, language: "ISL", keyframes: compact.keyframes });
    assert.ok(clip);
    assert.equal(clip.keyframes.length, src.keyframes.length);
    clip.keyframes.forEach((k, i) => {
      assert.ok(Math.abs(k.right.x - src.keyframes[i].right.x) <= 1);
      assert.ok(HAND_SHAPES[k.right.shape]);
    });
  });

  it("makes safe ids from any script", () => {
    assert.equal(slug("Thank you!"), "thank-you");
    assert.equal(slug("नमस्ते"), slug("नमस्ते"));
    assert.ok(slug("नमस्ते").length > 0);
    assert.equal(slug("***"), "sign");
  });
});

describe("AI sign reach limit", () => {
  it("keeps every curated wrist pose reachable (the limit never moves real signs)", async () => {
    const { SIGN_CLIPS } = await import("@/animation/timelines/signs");
    const { reachable } = await import("@/features/ai/ai-sign");
    let moved = 0;
    for (const c of SIGN_CLIPS.filter((c) => c.view === "avatar")) {
      for (const k of c.keyframes) {
        const p = reachable(k.right.x, k.right.y, "right");
        if (Math.hypot(p.x - k.right.x, p.y - k.right.y) > 12) moved++;
      }
    }
    assert.equal(moved, 0);
  });
});
