import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SIGN_CLIPS, SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { HAND_SHAPES } from "@/animation/hand-poses/shapes";
import { clipIndexAt, compileTimeline, resolvePose } from "@/animation/timeline";
import { parseText } from "@/features/text-to-sign/parse";
import { PHRASES, WORD_ALIASES } from "@/features/vocabulary/data";
import { classifyKnn, classifyRules } from "@/features/recognition/classifiers";
import { analyseHand, type Pt3 } from "@/features/recognition/features";
import { buildReport, evaluateKnnBySession } from "@/features/recognition/metrics";
import { Stabiliser } from "@/features/recognition/stabiliser";

describe("text to sign lookup (TC-07, TC-08)", () => {
  it("maps supported words and curated phrases", () => {
    assert.deepEqual(parseText("Hello"), [{ kind: "sign", text: "hello", clipIds: ["hello"], source: "word" }]);
    assert.deepEqual(parseText("Please help!")[0], { kind: "sign", text: "please help", clipIds: ["please", "help"], source: "phrase" });
    assert.deepEqual(parseText("thank you")[0], { kind: "sign", text: "thank you", clipIds: ["thank-you"], source: "phrase" });
    assert.deepEqual(parseText("3")[0], { kind: "sign", text: "3", clipIds: ["num-3"], source: "word" });
  });

  it("flags unsupported words and never substitutes a sign", () => {
    assert.deepEqual(parseText("hello banana")[1], { kind: "unsupported", text: "banana" });
    assert.ok(parseText("xylophone quantum").every((x) => x.kind === "unsupported"));
    assert.deepEqual(parseText("   "), []);
  });

  it("every mapped clip exists", () => {
    for (const id of Object.values(WORD_ALIASES)) assert.ok(SIGN_CLIP_MAP[id], id);
    for (const p of PHRASES) for (const id of p.sequence) assert.ok(SIGN_CLIP_MAP[id], id);
  });
});

describe("animation timelines", () => {
  it("clips use known handshapes and strictly ascending keyframe times", () => {
    for (const c of SIGN_CLIPS) {
      let last = -1;
      for (const k of c.keyframes) {
        assert.ok(HAND_SHAPES[k.right.shape], `${c.id}: unknown right shape ${k.right.shape}`);
        if (k.left) assert.ok(HAND_SHAPES[k.left.shape], `${c.id}: unknown left shape`);
        assert.ok(k.t > last, `${c.id}: keyframe times must increase`);
        last = k.t;
      }
      assert.equal(c.twoHanded, c.keyframes.some((k) => k.left !== null), `${c.id}: twoHanded flag`);
    }
  });

  it("compiles a sequence with rest pose, transitions and correct clip spans", () => {
    const tl = compileTimeline([SIGN_CLIP_MAP.please, SIGN_CLIP_MAP.help]);
    assert.equal(tl.clips.length, 2);
    assert.ok(tl.clips[1].start > tl.clips[0].end);
    assert.ok(tl.duration > tl.clips[1].end);
    assert.equal(clipIndexAt(tl, 0), 0);
    assert.equal(clipIndexAt(tl, tl.clips[1].start + 10), 1);
    const mid = resolvePose(tl, (tl.clips[0].start + tl.clips[0].end) / 2);
    assert.ok(Number.isFinite(mid.right.x));
    assert.notEqual(mid.left, null);
  });

  it("switches between close-up and avatar views", () => {
    const tl = compileTimeline([SIGN_CLIP_MAP["num-2"], SIGN_CLIP_MAP.good]);
    assert.equal(resolvePose(tl, tl.clips[0].start + 100).view, "closeup");
    assert.equal(resolvePose(tl, tl.clips[1].start + 100).view, "avatar");
  });
});

// Synthetic landmarks: wrist at the bottom, fingers pointing up.
function synthHand(ext: boolean[], thumb: "folded" | "out" | "up"): Pt3[] {
  const p: Pt3[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  p[0] = { x: 0.5, y: 0.8, z: 0 };
  const bases = [0.44, 0.48, 0.52, 0.56];
  [5, 9, 13, 17].forEach((mcp, i) => {
    const x = bases[i];
    p[mcp] = { x, y: 0.62, z: 0 };
    if (ext[i]) {
      p[mcp + 1] = { x, y: 0.55, z: 0 };
      p[mcp + 2] = { x, y: 0.5, z: 0 };
      p[mcp + 3] = { x, y: 0.45, z: 0 };
    } else {
      p[mcp + 1] = { x, y: 0.56, z: -0.03 };
      p[mcp + 2] = { x, y: 0.6, z: -0.06 };
      p[mcp + 3] = { x, y: 0.65, z: -0.04 };
    }
  });
  p[1] = { x: 0.46, y: 0.76, z: 0 };
  p[2] = { x: 0.42, y: 0.72, z: 0 };
  if (thumb === "out") {
    p[3] = { x: 0.37, y: 0.68, z: 0 };
    p[4] = { x: 0.32, y: 0.64, z: 0 };
  } else if (thumb === "up") {
    p[3] = { x: 0.42, y: 0.64, z: 0 };
    p[4] = { x: 0.42, y: 0.56, z: 0 };
  } else {
    p[3] = { x: 0.46, y: 0.68, z: -0.02 };
    p[4] = { x: 0.5, y: 0.66, z: -0.03 };
  }
  return p;
}

const ALL = ["one", "two", "three", "four", "five", "good"];
const CASES: [string, boolean[], "folded" | "out" | "up"][] = [
  ["one", [true, false, false, false], "folded"],
  ["two", [true, true, false, false], "folded"],
  ["three", [true, true, true, false], "folded"],
  ["four", [true, true, true, true], "folded"],
  ["five", [true, true, true, true], "out"],
  ["good", [false, false, false, false], "up"],
];

describe("rule classifier", () => {
  for (const [label, ext, thumb] of CASES) {
    it(`recognises ${label}`, () => {
      const p = classifyRules(analyseHand(synthHand(ext, thumb), 1, false), 0.7, ALL);
      assert.equal(p.label, label, `scores: ${JSON.stringify(p.ranking.slice(0, 3))}`);
    });
  }

  it("is invariant to left/right hand mirroring", () => {
    const right = synthHand([true, true, false, false], "folded");
    const left = right.map((q) => ({ ...q, x: 1 - q.x }));
    assert.equal(classifyRules(analyseHand(left, 1, true), 0.7, ALL).label, "two");
  });

  it("declines an unsupported handshape (TC-05)", () => {
    const a = analyseHand(synthHand([false, false, false, true], "folded"), 1, false);
    assert.equal(classifyRules(a, 0.7, ALL).label, null);
  });
});

describe("kNN, metrics and stability", () => {
  it("kNN votes for the nearest class and declines far-away input", () => {
    const set = [
      ...Array.from({ length: 5 }, () => ({ label: "a", vector: [0, 0, 0] })),
      ...Array.from({ length: 5 }, () => ({ label: "b", vector: [1, 1, 1] })),
    ];
    assert.equal(classifyKnn([0.05, 0, 0], set, 0.6).label, "a");
    assert.equal(classifyKnn([9, 9, 9], set, 0.6).label, null);
  });

  it("leave-one-session-out tests every session against the others only", () => {
    const s = [
      { label: "a", vector: [0], session: "s1" },
      { label: "b", vector: [5], session: "s2" },
    ];
    // s1 can only be matched against s2's "b" sample, which is far away: declined
    const pairs = evaluateKnnBySession(s, 0.5);
    assert.equal(pairs.length, 2);
    assert.ok(pairs.every((p) => p.predicted === "unknown"));
  });

  it("computes precision, recall, F1 and accuracy", () => {
    const r = buildReport(
      [
        { actual: "one", predicted: "one" },
        { actual: "one", predicted: "two" },
        { actual: "two", predicted: "two" },
        { actual: "none", predicted: "unknown" },
      ],
      ["one", "two"],
    );
    const one = r.perClass.find((c) => c.label === "one")!;
    const two = r.perClass.find((c) => c.label === "two")!;
    assert.equal(one.precision, 1);
    assert.equal(one.recall, 0.5);
    assert.equal(two.precision, 0.5);
    assert.equal(r.accuracy, 0.75);
    assert.ok(r.rows.includes("none"));
  });

  it("stabiliser shows a clear sign after four agreeing frames, also right after movement", () => {
    const hit = { label: "two", best: "two", confidence: 0.9, ranking: [] };
    const moving = { label: null, best: "__moving__", confidence: 0, ranking: [] };
    const s = new Stabiliser(8, 6);
    for (let i = 0; i < 8; i++) s.push(moving);
    for (let i = 0; i < 3; i++) assert.notEqual(s.push(hit).kind, "recognised");
    assert.equal(s.push(hit).kind, "recognised");
  });

  it("stabiliser needs agreement before showing a result", () => {
    const hit = { label: "two", best: "two", confidence: 0.9, ranking: [] };
    const s = new Stabiliser(10, 7);
    let state = s.push(hit);
    assert.equal(state.kind, "no-hand");
    for (let i = 0; i < 9; i++) state = s.push(hit);
    assert.equal(state.kind, "recognised");
    if (state.kind === "recognised") {
      assert.equal(state.label, "two");
      assert.ok(Math.abs(state.confidence - 0.9) < 1e-9);
    }
    const t = new Stabiliser(10, 7);
    for (let i = 0; i < 10; i++) state = t.push(i % 2 ? hit : { ...hit, label: "one", best: "one" });
    assert.equal(state.kind, "not-recognised");
  });
});
