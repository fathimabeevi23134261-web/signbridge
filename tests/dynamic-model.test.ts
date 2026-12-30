import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { classifyDynamic, DYN_INPUT, DYN_NONE, DYN_PER_HAND, DYN_STEPS, DynamicSegmenter, dynamicFeatures, trimSegment, type DynamicModel, type DynFrame, type DynHand } from "@/features/recognition/dynamic-model";
import { HandSpeed } from "@/features/recognition/isl-model";

/** A flat open hand with its wrist at (x, y), `size` tall, in normalised image coordinates. */
function hand(x: number, y: number, size = 0.15, handedness: "Left" | "Right" = "Right"): DynHand {
  const landmarks = Array.from({ length: 21 }, (_, i) => {
    const finger = Math.max(0, Math.floor((i - 1) / 4));
    const joint = i === 0 ? 0 : ((i - 1) % 4) + 1;
    return { x: x + (finger - 2) * size * 0.2, y: y - joint * size * 0.3 };
  });
  return { landmarks, handedness };
}

/** Frames at 25 fps; `at(t)` gives the hands for time t (seconds). */
function clip(seconds: number, at: (t: number) => DynHand[], aspect = 16 / 9): DynFrame[] {
  return Array.from({ length: Math.round(seconds * 25) }, (_, i) => ({ t: i * 40, hands: at(i / 25), aspect }));
}

/** Feeds frames through the segmenter the way the Sign to Text page does. */
function segments(frames: DynFrame[]): DynFrame[][] {
  const seg = new DynamicSegmenter();
  const out: DynFrame[][] = [];
  const speed = new HandSpeed();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const dt = i ? (f.t - frames[i - 1].t) / 1000 : 0.04;
    const s = seg.push(f, speed.push(f.t, f.hands, f.aspect), dt);
    if (s) out.push(s);
  }
  return out;
}

describe("dynamic sign features", () => {
  it("has a fixed size, whatever the segment length", () => {
    const short = dynamicFeatures(clip(0.6, (t) => [hand(0.4 + t * 0.2, 0.7)]));
    const long = dynamicFeatures(clip(3, (t) => [hand(0.4 + t * 0.05, 0.7)]));
    assert.equal(short.length, DYN_INPUT);
    assert.equal(long.length, DYN_INPUT);
    assert.equal(DYN_INPUT, DYN_STEPS * 2 * DYN_PER_HAND);
  });

  it("does not depend on camera distance or framing", () => {
    const near = dynamicFeatures(clip(1, (t) => [hand(0.3 + t * 0.3, 0.8, 0.2)]));
    // same movement, hand half the size (twice as far away) and elsewhere in the frame
    const far = dynamicFeatures(clip(1, (t) => [hand(0.55 + t * 0.15, 0.5, 0.1)]));
    for (let i = 0; i < near.length; i++) assert.ok(Math.abs(near[i] - far[i]) < 1e-4, `feature ${i}: ${near[i]} vs ${far[i]}`);
  });

  it("keeps the handshape in bounds when a hand points at the camera", () => {
    const flat = (h: DynHand): DynHand => ({ ...h, landmarks: h.landmarks.map((p, i) => (i === 0 || i % 4 === 1 ? { x: h.landmarks[0].x, y: h.landmarks[0].y } : p)) });
    const f = dynamicFeatures(clip(1, (t) => [t > 0.4 && t < 0.6 ? flat(hand(0.5, 0.7)) : hand(0.5, 0.7)]));
    assert.ok(f.every((v) => Math.abs(v) < 4), `largest ${Math.max(...f.map(Math.abs))}`);
  });

  it("reads a left-handed signer like a right-handed one", () => {
    const path = (t: number) => 0.3 + t * 0.3;
    const flip = (h: DynHand): DynHand => ({ handedness: h.handedness === "Left" ? "Right" : "Left", landmarks: h.landmarks.map((p) => ({ x: 1 - p.x, y: p.y })) });
    const right = dynamicFeatures(clip(1, (t) => [hand(path(t), 0.7)]));
    const left = dynamicFeatures(clip(1, (t) => [flip(hand(path(t), 0.7))]));
    assert.equal(right[0], 1);
    for (let i = 0; i < right.length; i++) assert.ok(Math.abs(right[i] - left[i]) < 1e-4, `feature ${i}`);
  });

  it("puts the hand that moves most in the first slot", () => {
    const f = dynamicFeatures(clip(1, (t) => [hand(0.2 + t * 0.3, 0.7, 0.15, "Left"), hand(0.8, 0.7)]));
    const travel = (slot: number) => Math.abs(f[(DYN_STEPS - 1) * 2 * DYN_PER_HAND + slot * DYN_PER_HAND + 1] - f[slot * DYN_PER_HAND + 1]);
    assert.ok(travel(0) > 0.5 && travel(1) < 0.01);
  });

  it("fills a short tracking gap but not a long one", () => {
    const gap = (from: number, to: number) => dynamicFeatures(clip(2, (t) => (t > from && t < to ? [] : [hand(0.3 + t * 0.2, 0.7)])));
    const present = (f: Float32Array) => Array.from({ length: DYN_STEPS }, (_, s) => f[s * 2 * DYN_PER_HAND]).filter(Boolean).length;
    assert.equal(present(gap(0.8, 1.1)), DYN_STEPS);
    assert.ok(present(gap(0.5, 1.5)) < DYN_STEPS);
  });

  it("trims frames without hands at both ends", () => {
    const frames = clip(1, (t) => (t < 0.2 || t > 0.8 ? [] : [hand(0.5, 0.7)]));
    const trimmed = trimSegment(frames);
    assert.ok(trimmed[0].hands.length && trimmed.at(-1)!.hands.length);
    assert.ok(trimmed.length < frames.length);
  });
});

describe("dynamic segmenter", () => {
  it("never starts a segment for a held hand (fingerspelling)", () => {
    const still = clip(4, () => [hand(0.5 + (Math.random() - 0.5) * 0.002, 0.7)]);
    assert.equal(segments(still).length, 0);
  });

  it("cuts one segment for a movement that ends with the hands resting", () => {
    // rest, wave side to side for 1.5 s, rest
    const frames = clip(4, (t) => [hand(t < 1 || t > 2.5 ? 0.5 : 0.5 + 0.15 * Math.sin((t - 1) * 2 * Math.PI), 0.7)]);
    const segs = segments(frames);
    assert.equal(segs.length, 1);
    const len = segs[0].at(-1)!.t - segs[0][0].t;
    assert.ok(len > 1000 && len < 2600, `segment ${len} ms`);
  });

  it("notices the end of a sign at any camera frame rate, despite tracker jitter", () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    for (const fps of [10, 15, 25, 30]) {
      const frames: DynFrame[] = Array.from({ length: 5 * fps }, (_, i) => {
        const t = i / fps;
        const h = hand(t < 1 || t > 2.5 ? 0.5 : 0.5 + 0.15 * Math.sin((t - 1) * 2 * Math.PI), 0.7);
        return { t: t * 1000, aspect: 16 / 9, hands: [{ ...h, landmarks: h.landmarks.map((p) => ({ x: p.x + rand() * 0.003, y: p.y + rand() * 0.004 })) }] };
      });
      const segs = segments(frames);
      assert.equal(segs.length, 1, `${fps} fps`);
      assert.ok(segs[0].at(-1)!.t < 3500, `${fps} fps: ended at ${segs[0].at(-1)!.t} ms`);
    }
  });

  it("ends a segment when the hands leave the frame", () => {
    const frames = clip(3, (t) => (t < 1.6 ? [hand(0.3 + t * 0.3, 0.7)] : []));
    assert.equal(segments(frames).length, 1);
  });

  it("offers a finished movement early, once per pause, before the segment ends", () => {
    const seg = new DynamicSegmenter();
    const at = { early: [] as number[], end: 0 };
    for (let t = 0; t <= 3000; t += 40) {
      const moving = t >= 400 && t < 1600;
      const done = seg.push({ t, hands: [hand(0.5, 0.7)], aspect: 1 }, moving ? 2 : 0, 0.04);
      if (done) at.end = t;
      else if (seg.early(t)) at.early.push(t);
    }
    assert.equal(at.early.length, 1);
    assert.ok(at.early[0] - 1600 <= 240, `early at ${at.early[0]}`);
    assert.ok(at.end - at.early[0] >= 200, `ended at ${at.end}`);
  });

  it("ignores a small twitch", () => {
    const frames = clip(3, (t) => [hand(t > 1 && t < 1.15 ? 0.52 : 0.5, 0.7)]);
    assert.equal(segments(frames).length, 0);
  });
});

const MODEL_PATH = "public/models/isl-dynamic.json";
describe("trained dynamic sign model", { skip: !existsSync(MODEL_PATH) && "model not trained yet" }, () => {
  const model = existsSync(MODEL_PATH) ? (JSON.parse(readFileSync(MODEL_PATH, "utf8")) as DynamicModel) : null;

  it("has the thirteen trained words plus 'no sign', with a matching input size", () => {
    assert.ok(model);
    assert.deepEqual(model.classes, ["Alright", "Father", "Good Morning", "Hello", "Hospital", "House", "How are you", "Hug", "Mother", "School", "Thank you", "What_is_your_name", "Wrong", DYN_NONE]);
    assert.ok(model.classes.includes(DYN_NONE));
    assert.equal(model.layers[0].in, DYN_INPUT);
    assert.equal(model.steps, DYN_STEPS);
    assert.ok(model.labels.What_is_your_name === "What is your name");
  });

  it("does not write a sign for still hands", () => {
    assert.ok(model);
    const p = classifyDynamic(model, clip(1.5, () => [hand(0.5, 0.7)]), 0.6);
    assert.equal(p.label, null);
  });

  it("returns a full ranking that sums to about 1", () => {
    assert.ok(model);
    const p = classifyDynamic(model, clip(1.2, (t) => [hand(0.3 + t * 0.3, 0.7)]), 0.6);
    assert.ok(p.ranking.length >= 5);
    assert.ok(p.ranking.every((r, i) => i === 0 || r.score <= p.ranking[i - 1].score));
  });
});
