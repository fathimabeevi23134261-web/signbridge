import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyKnn } from "@/features/recognition/classifiers";

describe("kNN dataset integrity", () => {
  it("declines samples whose feature dimensions do not match the live vector", () => {
    const prediction = classifyKnn(
      [0, 0, 0],
      [
        { label: "one", vector: [0, 0] },
        { label: "two", vector: [1, 1, 1, 1] },
      ],
      0.5,
    );
    assert.equal(prediction.label, null);
    assert.equal(prediction.confidence, 0);
  });

  it("still recognises a close sample with a matching feature schema", () => {
    const prediction = classifyKnn(
      [0, 0, 0],
      [
        { label: "one", vector: [0, 0, 0] },
        { label: "two", vector: [1, 1, 1] },
      ],
      0.5,
    );
    assert.equal(prediction.label, "one");
  });

  it("declines an empty feature vector", () => {
    const prediction = classifyKnn([], [{ label: "one", vector: [] }], 0.5);
    assert.equal(prediction.label, null);
  });
});
