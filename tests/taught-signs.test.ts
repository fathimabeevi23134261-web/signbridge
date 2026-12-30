import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dynamicFeatures, type DynamicModel, type DynFrame } from "@/features/recognition/dynamic-model";
import { matchTaught, withSign, type TaughtSign } from "@/features/recognition/taught-signs";

const model = JSON.parse(readFileSync("public/models/isl-dynamic.json", "utf8")) as DynamicModel;

/** One hand moving along (x(u), y(u)), u from 0 to 1; `curl` folds the fingers. */
function move(x: (u: number) => number, y: (u: number) => number, curl = 0, seconds = 1.2): Float32Array {
  const n = Math.round(seconds * 20);
  const frames: DynFrame[] = Array.from({ length: n }, (_, i) => {
    const u = i / (n - 1);
    const landmarks = Array.from({ length: 21 }, (_, k) => {
      const joint = k === 0 ? 0 : ((k - 1) % 4) + 1;
      const finger = Math.max(0, Math.floor((k - 1) / 4));
      const up = joint > 2 ? 2 - (joint - 2) * (2 * curl - 1) : joint;
      return { x: x(u) + (finger - 2) * 0.03 * (joint ? 1 : 0), y: y(u) - up * 0.045 };
    });
    return { t: i * 50, aspect: 1, hands: [{ landmarks, handedness: "Right" as const }] };
  });
  return dynamicFeatures(frames);
}
const across = (d: number, s?: number) => move((u) => 0.3 + (0.3 + d) * u, () => 0.6, 0, s);
const circle = (d: number, s?: number) => move((u) => 0.5 + (0.1 + d) * Math.cos(6.28 * u), (u) => 0.6 + (0.1 + d) * Math.sin(6.28 * u), 1, s);
const down = move(() => 0.5, (u) => 0.3 + 0.5 * u, 1);

describe("taught signs", () => {
  let signs: TaughtSign[] = withSign([], "Sorry", [circle(0), circle(0.01), circle(-0.01)]);
  signs = withSign(signs, "Please", [across(0), across(0.02), across(-0.02)]);

  it("reads a taught sign again, also when signed slower", () => {
    assert.equal(matchTaught(model, circle(0.005, 2), signs).word, "Sorry");
    assert.equal(matchTaught(model, across(0.01, 2), signs).word, "Please");
  });
  it("does not read a different movement as a taught sign", () => {
    assert.equal(matchTaught(model, down, [signs[0]]).word, null);
  });
  it("reads nothing when no sign is taught or the recordings do not fit this version", () => {
    assert.equal(matchTaught(model, down, []).word, null);
    assert.equal(matchTaught(model, down, [{ word: "Old", takes: [[1, 2, 3]] }]).word, null);
  });
  it("replaces a sign taught again under the same name", () => {
    const again = withSign(signs, "sorry", [down, down, down]);
    assert.deepEqual(again.map((s) => s.word), ["sorry", "Please"]);
  });
});
