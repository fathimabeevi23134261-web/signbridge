import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stageOf, stepsDone, type StageInput } from "@/features/recognition/stage";

const base: StageInput = { cam: "running", reading: "words", model: true, hands: 1, handsMissing: false, state: "settling", moving: false, segmenting: false, outcome: null };
const at = (o: Partial<StageInput>) => stageOf({ ...base, ...o });

describe("recognition status", () => {
  it("follows the camera first, whatever the models said before", () => {
    assert.equal(at({ cam: "idle", outcome: "read" }), "inactive");
    assert.equal(at({ cam: "requesting" }), "starting");
    assert.equal(at({ cam: "loading-model" }), "starting");
    for (const cam of ["denied", "no-camera", "in-use", "unsupported", "error"] as const) assert.equal(at({ cam, outcome: "read" }), "unavailable");
  });
  it("needs the model", () => {
    assert.equal(at({ model: null }), "starting");
    assert.equal(at({ model: false }), "unavailable");
  });
  it("words: hands, movement, then the outcome", () => {
    assert.equal(at({ hands: 0, state: "no-hand" }), "detecting");
    assert.equal(at({ hands: 0, state: "no-hand", handsMissing: true }), "no-hand");
    assert.equal(at({}), "ready");
    assert.equal(at({ segmenting: true, outcome: "read" }), "recognising");
    assert.equal(at({ hands: 0, outcome: "read" }), "recognised");
    assert.equal(at({ outcome: "not-read" }), "unsure");
    assert.equal(at({ reading: "sentences", segmenting: true }), "recognising");
    assert.equal(at({ reading: "sentences", outcome: "read" }), "recognised");
  });
  it("letters: only a stabilised result counts as recognised", () => {
    const l = (o: Partial<StageInput>) => at({ reading: "letters", ...o });
    assert.equal(l({ state: "settling" }), "recognising");
    assert.equal(l({ state: "recognised" }), "recognised");
    assert.equal(l({ state: "not-recognised" }), "unsure");
    assert.equal(l({ state: "not-recognised", moving: true }), "ready");
    assert.equal(l({ state: "settling", outcome: "read" }), "recognising");
  });
  it("only a recognised sign completes every step", () => {
    assert.equal(stepsDone("recognised"), 4);
    assert.ok((["inactive", "starting", "unavailable", "detecting", "no-hand", "ready", "recognising", "unsure"] as const).every((s) => stepsDone(s) < 4));
  });
});
