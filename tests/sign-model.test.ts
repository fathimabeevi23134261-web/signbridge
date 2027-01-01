import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { DynHand } from "@/features/recognition/dynamic-model";
import { DynamicSegmenter } from "@/features/recognition/dynamic-model";
import { HandSpeed } from "@/features/recognition/isl-model";
import { SIGNS, unpackModel } from "@/features/recognition/sign-loader";
import { classifySign, PER_HAND, SIGN_NONE, signFeatures, signInputs, signProbabilities, type SignFrame, type SignSet } from "@/features/recognition/sign-model";
import { SEGMENT_MS } from "@/features/recognition/sign-timing";

function hand(x: number, y: number, size = 0.1, handedness: "Left" | "Right" = "Right"): DynHand {
  const landmarks = Array.from({ length: 21 }, (_, i) => {
    const finger = Math.max(0, Math.floor((i - 1) / 4));
    const joint = i === 0 ? 0 : ((i - 1) % 4) + 1;
    return { x: x + (finger - 2) * size * 0.2, y: y - joint * size * 0.3 };
  });
  return { landmarks, handedness };
}
const BODY = [{ x: 0.5, y: 0.2 }, { x: 0.62, y: 0.4 }, { x: 0.38, y: 0.4 }];
const clip = (seconds: number, at: (t: number) => DynHand[], body: SignFrame["body"] = BODY): SignFrame[] =>
  Array.from({ length: Math.round(seconds * 25) }, (_, i) => ({ t: i * 40, hands: at(i / 25), aspect: 1, body: i % 12 === 0 ? body : null }));
const close = (a: Float32Array, b: Float32Array, eps = 1e-3) => a.every((v, i) => Math.abs(v - b[i]) < eps);

describe("word and sentence features", () => {
  it("have a fixed size", () => {
    assert.equal(signFeatures(clip(0.6, (t) => [hand(0.4 + t * 0.2, 0.7)]), 16).length, signInputs(16));
    assert.equal(signFeatures([], 16).length, signInputs(16));
  });
  it("tell the chin from the chest", () => {
    const at = (y: number) => signFeatures(clip(1, (t) => [hand(0.4 + t * 0.1, y)]), 16);
    assert.ok(Math.abs(at(0.3)[4] - at(0.7)[4]) > 0.5);
  });
  it("still work when the body is not found", () => {
    const f = signFeatures(clip(1, (t) => [hand(0.4 + t * 0.1, 0.6)], null), 16);
    assert.equal(f[f.length - 2], 0);
    assert.equal(f[3], 0);
    assert.equal(f[0], 1);
  });
  it("read a left-handed signer like a right-handed one", () => {
    const flip = (h: DynHand): DynHand => ({ handedness: "Left", landmarks: h.landmarks.map((p) => ({ x: 1 - p.x, y: p.y })) });
    const right = signFeatures(clip(1, (t) => [hand(0.3 + t * 0.2, 0.6)]), 16);
    const left = signFeatures(clip(1, (t) => [flip(hand(0.3 + t * 0.2, 0.6))], BODY.map((p) => ({ x: 1 - p.x, y: p.y }))), 16);
    assert.ok(close(right, left));
  });
  it("bridge a hand that is lost for a moment", () => {
    const f = signFeatures(clip(1, (t) => (t > 0.45 && t < 0.6 ? [] : [hand(0.3 + t * 0.3, 0.6)])), 16);
    for (let s = 0; s < 16; s++) assert.equal(f[s * 2 * PER_HAND], 1, `step ${s}`);
  });
});

describe("cutting sentences", () => {
  it("keeps a sentence with a short pause in one piece", () => {
    const move = (t: number) => (t < 1 ? t : t < 1.35 ? 1 : t < 2.35 ? t - 0.35 : 2);
    const run = (set: SignSet) => {
      const seg = new DynamicSegmenter(...SEGMENT_MS[set]);
      const speed = new HandSpeed();
      let n = 0;
      for (const f of clip(5, (t) => (t < 3.5 ? [hand(0.2 + 0.25 * move(t), 0.6)] : []))) if (seg.push(f, speed.push(f.t, f.hands, f.aspect), 0.04)) n++;
      return n;
    };
    assert.equal(run("sentences"), 1);
  });
});

for (const set of ["words", "sentences"] as const)
  describe(`the ${set} model`, () => {
    const model = unpackModel(JSON.parse(readFileSync(`public/models/isl-${set}.json`, "utf8")));
    it("knows exactly the 100 listed signs", () => {
      assert.equal(SIGNS[set].length, 100);
      assert.deepEqual(model.classes.filter((c) => c !== SIGN_NONE).sort(), SIGNS[set].map((s) => s.id).sort());
      assert.equal(new Set(SIGNS[set].map((s) => s.label)).size, 100);
    });
    it("gives probabilities", () => {
      assert.equal(model.nets[0][0].in, signInputs(model.steps));
      const p = signProbabilities(model, signFeatures(clip(1, (t) => [hand(0.3 + t * 0.2, 0.6)]), model.steps));
      assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-4);
    });
    it("does not read still hands as a sign", () => {
      assert.equal(classifySign(model, clip(1, () => [hand(0.45, 0.7)])).label, null);
    });
    it("answers within a few milliseconds", () => {
      const c = clip(3, (t) => [hand(0.3 + t * 0.1, 0.6), hand(0.7, 0.6, 0.1, "Left")]);
      classifySign(model, c);
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) classifySign(model, c);
      assert.ok((performance.now() - t0) / 20 < 40);
    });
  });
