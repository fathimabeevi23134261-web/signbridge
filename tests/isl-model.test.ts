import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyIsl, handMotion, islFeatures, islProbabilities, type IslModel } from "@/features/recognition/isl-model";
import type { Pt3 } from "@/features/recognition/features";

const model = JSON.parse(readFileSync("public/models/isl-mlp.json", "utf8")) as IslModel;
// rows sampled from the training CSV: label, then 42 normalised keypoint values
const rows = readFileSync("tests/fixtures/isl-keypoints-sample.csv", "utf8")
  .split(/\r?\n/)
  .filter(Boolean)
  .map((l) => {
    const [label, ...v] = l.split(",");
    return { label, v: v.map(Number) };
  });

/** Rebuilds camera landmarks (unmirrored, normalised image coords) that produce a CSV row. */
function toLandmarks(v: number[], aspect: number): Pt3[] {
  return Array.from({ length: 21 }, (_, i) => ({ x: 0.5 - (v[2 * i] * 0.2) / aspect, y: 0.6 + v[2 * i + 1] * 0.2, z: 0 }));
}

describe("ISL model", () => {
  it("covers A–Z and 1–9", () => {
    assert.equal(model.classes.length, 35);
    assert.ok(model.validationAccuracy > 0.95, `validation ${model.validationAccuracy}`);
  });

  it("live features match the training representation (mirroring, aspect, scale)", () => {
    for (const { v } of rows.slice(0, 20)) {
      const f = islFeatures(toLandmarks(v, 16 / 9), 16 / 9);
      v.forEach((x, i) => assert.ok(Math.abs(f[i] - x) < 1e-5, `index ${i}: ${f[i]} vs ${x}`));
    }
  });

  it("probabilities sum to 1", () => {
    const p = islProbabilities(model, Float32Array.from(rows[0].v));
    assert.ok(Math.abs(p.reduce((s, x) => s + x, 0) - 1) < 1e-4);
  });

  it("recognises sample rows from every class", () => {
    let ok = 0;
    const wrong: string[] = [];
    for (const { label, v } of rows) {
      const pred = classifyIsl(model, [{ landmarks: toLandmarks(v, 4 / 3) }], 4 / 3, 0.5);
      if (pred?.best === label) ok++;
      else wrong.push(`${label}->${pred?.best}`);
    }
    assert.ok(ok / rows.length >= 0.95, `${ok}/${rows.length}; wrong: ${wrong.join(" ")}`);
  });

  it("an idle second hand does not hide a one-handed sign", () => {
    const row = rows.find((r) => r.label === "L") ?? rows[0];
    const idle = toLandmarks(rows.find((r) => r.label !== row.label)!.v, 1);
    const pred = classifyIsl(model, [{ landmarks: toLandmarks(row.v, 1) }, { landmarks: idle }], 1, 0.5);
    assert.ok(pred);
    assert.ok(pred.ranking.some((r) => r.label === row.label && r.score > 0.5));
  });

  it("returns nothing when no hand is visible", () => {
    assert.equal(classifyIsl(model, [], 1, 0.5), null);
  });

  it("does not read hands hanging at rest as a letter", () => {
    // fingers straight down from the wrist, as when the arms are at the sides
    const down = toLandmarks(rows[0].v, 1).map((p, i, all) => ({ x: p.x, y: 2 * all[0].y - p.y, z: 0 }));
    assert.equal(classifyIsl(model, [{ landmarks: down }, { landmarks: down }], 1, 0.5), null);
  });

  it("still reads a letter when the other hand points up", () => {
    const f = rows.filter((r) => r.label === "F");
    const up = f.find((r) => r.v[19] < 0)!;
    const hanging = toLandmarks(rows[0].v, 1).map((p, i, all) => ({ x: p.x, y: 2 * all[0].y - p.y, z: 0 }));
    assert.ok(classifyIsl(model, [{ landmarks: toLandmarks(up.v, 1) }, { landmarks: hanging }], 1, 0.5));
  });
});

describe("hand motion", () => {
  const still = rows[0].v;
  const hand = (dx: number) => ({ landmarks: Array.from({ length: 21 }, (_, i) => ({ x: 0.5 - still[2 * i] * 0.1 + dx, y: 0.5 + still[2 * i + 1] * 0.1, z: 0 })) });

  it("is near zero for a held hand and large for a moving one", () => {
    assert.ok(handMotion([hand(0)], [hand(0.001)], 1) < 0.07);
    assert.ok(handMotion([hand(0)], [hand(0.03)], 1) > 0.07);
  });

  it("matches hands by position even when MediaPipe swaps their order", () => {
    const left = hand(-0.3);
    const right = hand(0.3);
    assert.ok(handMotion([left, right], [right, left], 1) < 1e-9);
  });
});
