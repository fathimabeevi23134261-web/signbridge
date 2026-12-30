import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyRules } from "@/features/recognition/classifiers";
import { analyseHand, describeHand, LandmarkSmoother, type Pt3 } from "@/features/recognition/features";
import { Stabiliser } from "@/features/recognition/stabiliser";

// A more natural synthetic hand than core.test.ts: curled fingers fold back
// towards the palm, and the thumb has a "loose" in-between pose.
function hand(ext: boolean[], thumb: "folded" | "loose" | "out" | "up"): Pt3[] {
  const p: Pt3[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  p[0] = { x: 0.5, y: 0.8, z: 0 };
  const bases = [0.445, 0.48, 0.515, 0.55];
  [5, 9, 13, 17].forEach((mcp, i) => {
    const x = bases[i];
    const top = i === 3 ? 0.64 : 0.62;
    p[mcp] = { x, y: top, z: 0 };
    if (ext[i]) {
      const l = i === 3 ? 0.04 : 0.055;
      p[mcp + 1] = { x, y: top - l, z: 0 };
      p[mcp + 2] = { x, y: top - 2 * l * 0.9, z: 0 };
      p[mcp + 3] = { x, y: top - 3 * l * 0.82, z: 0 };
    } else {
      p[mcp + 1] = { x, y: top - 0.045, z: -0.035 };
      p[mcp + 2] = { x, y: top - 0.01, z: -0.065 };
      p[mcp + 3] = { x, y: top + 0.025, z: -0.045 };
    }
  });
  p[1] = { x: 0.46, y: 0.77, z: 0 };
  p[2] = { x: 0.42, y: 0.73, z: 0 };
  if (thumb === "out") {
    p[3] = { x: 0.38, y: 0.69, z: 0 };
    p[4] = { x: 0.34, y: 0.655, z: 0 };
  } else if (thumb === "up") {
    p[3] = { x: 0.415, y: 0.65, z: 0 };
    p[4] = { x: 0.41, y: 0.57, z: 0 };
  } else if (thumb === "loose") {
    p[3] = { x: 0.42, y: 0.68, z: -0.01 };
    p[4] = { x: 0.44, y: 0.655, z: -0.02 };
  } else {
    p[3] = { x: 0.46, y: 0.69, z: -0.02 };
    p[4] = { x: 0.5, y: 0.67, z: -0.03 };
  }
  return p;
}

function rotate(points: Pt3[], deg: number): Pt3[] {
  const r = (deg * Math.PI) / 180;
  const c = points[0];
  return points.map((q) => ({
    x: c.x + (q.x - c.x) * Math.cos(r) - (q.y - c.y) * Math.sin(r),
    y: c.y + (q.x - c.x) * Math.sin(r) + (q.y - c.y) * Math.cos(r),
    z: q.z,
  }));
}

// deterministic pseudo-random jitter
function jitter(points: Pt3[], amount: number, seed: number): Pt3[] {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * amount;
  return points.map((q) => ({ x: q.x + rnd(), y: q.y + rnd(), z: q.z + rnd() }));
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
const classify = (p: Pt3[]) => classifyRules(analyseHand(p, 1, false), 0.65, ALL);

describe("rule classifier robustness", () => {
  for (const [label, ext, thumb] of CASES) {
    it(`recognises ${label} when the hand is tilted ±25°`, () => {
      // thumbs-up is defined relative to the image, so it is only tilted a little
      for (const deg of label === "good" ? [-12, 12] : [-25, 25]) {
        const pred = classify(rotate(hand(ext, thumb), deg));
        assert.equal(pred.label, label, `${deg}°: ${JSON.stringify(pred.ranking.slice(0, 3))}`);
      }
    });

    it(`recognises ${label} with landmark jitter`, () => {
      let hits = 0;
      for (let seed = 1; seed <= 20; seed++) if (classify(jitter(hand(ext, thumb), 0.004, seed)).label === label) hits++;
      assert.ok(hits >= 18, `${label}: ${hits}/20`);
    });
  }

  it("tolerates a loose thumb for One, Two and Three", () => {
    assert.equal(classify(hand([true, false, false, false], "loose")).label, "one");
    assert.equal(classify(hand([true, true, false, false], "loose")).label, "two");
    assert.equal(classify(hand([true, true, true, false], "loose")).label, "three");
  });

  it("never mistakes a clearly spread thumb (Five) for Four", () => {
    assert.notEqual(classify(hand([true, true, true, true], "out")).label, "four");
    assert.notEqual(classify(hand([true, true, true, true], "folded")).label, "five");
  });

  it("describes a handshape in plain words", () => {
    assert.match(describeHand(analyseHand(hand([true, true, false, false], "folded"), 1, false)), /index\+middle extended.*thumb folded/);
    assert.match(describeHand(analyseHand(hand([false, false, false, false], "up"), 1, false)), /fist.*thumb pointing up/);
  });
});

describe("stabiliser soft vote", () => {
  it("recognises a steady sign even when some frames fall just under the threshold", () => {
    const s = new Stabiliser(10, 7, 0.65);
    const ranking = (top: number) => [
      { label: "four", score: top },
      { label: "five", score: 0.3 },
    ];
    let state = s.push(null);
    for (let i = 0; i < 10; i++) {
      const conf = i % 2 ? 0.72 : 0.62; // half the frames are individually declined
      state = s.push({ label: conf >= 0.65 ? "four" : null, best: "four", confidence: conf, ranking: ranking(conf) });
    }
    assert.equal(state.kind, "recognised");
    if (state.kind === "recognised") assert.equal(state.label, "four");
  });

  it("does not recognise two signs that keep trading places", () => {
    const s = new Stabiliser(10, 7, 0.65);
    let state = s.push(null);
    for (let i = 0; i < 10; i++) {
      const [a, b] = i % 2 ? ["four", "five"] : ["five", "four"];
      state = s.push({ label: null, best: a, confidence: 0.7, ranking: [{ label: a, score: 0.7 }, { label: b, score: 0.66 }] });
    }
    assert.equal(state.kind, "not-recognised");
  });
});

describe("landmark smoother", () => {
  it("reduces jitter on a still hand", () => {
    const base = hand([true, true, false, false], "folded");
    const sm = new LandmarkSmoother();
    let raw = 0;
    let smooth = 0;
    for (let i = 0; i < 30; i++) {
      const noisy = jitter(base, 0.01, i + 7);
      const out = sm.filter(noisy, i * 66);
      if (i > 10) {
        raw += Math.abs(noisy[8].x - base[8].x);
        smooth += Math.abs(out[8].x - base[8].x);
      }
    }
    assert.ok(smooth < raw * 0.7, `smooth ${smooth} vs raw ${raw}`);
  });
});
