import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { surfaceZ } from "@/animation/three/kinematics";
import { mapHeight, mapPoint, placeWrist } from "@/animation/three/retarget";
import { resolvePose3d } from "@/animation/three/pose3d";
import { compileTimeline } from "@/animation/timeline";
import { SIGN_CLIPS } from "@/animation/timelines/signs";

const flat = () => 40;
const near = (a: Vector3, b: Vector3) => assert.ok(a.distanceTo(b) < 1e-6, `${a.toArray()} is not ${b.toArray()}`);

describe("putting signs on the character's body", () => {
  it("matches the features of the face in order", () => {
    assert.equal(mapHeight(281), 245); // mouth
    assert.equal(mapHeight(315), 271); // eyes
    for (let y = -20; y < 400; y += 5) assert.ok(mapHeight(y + 5) > mapHeight(y));
  });
  it("keeps a touch on the body exact, whatever the size of the hand", () => {
    const tip = new Vector3(0, 281, surfaceZ(0, 281) + 1);
    const hand = { from: [new Vector3(-40, 230, 60), tip], offset: [new Vector3(), new Vector3(25, 40, -10)] };
    const wrist = placeWrist(hand, flat, undefined, { point: 1, amount: 1 });
    near(wrist.add(hand.offset[1]), mapPoint(tip, flat));
  });
  it("makes the hands meet at the declared points", () => {
    const from = [new Vector3(-30, 150, 70), new Vector3(0, 190, 70)];
    const other = { from: [new Vector3(30, 150, 70), new Vector3(0, 190, 70)], at: [new Vector3(28, 145, 66), new Vector3(3, 180, 64)] };
    const offset = [new Vector3(), new Vector3(20, 36, 0)];
    near(placeWrist({ from, offset }, flat, other, { point: 1, left: 1, amount: 1 }).add(offset[1]), other.at[1]);
  });
  it("tells the character about every declared contact, and moves into it without a jump", () => {
    for (const clip of SIGN_CLIPS.filter((c) => c.view === "avatar" && c.contacts?.length)) {
      const tl = compileTimeline([clip]);
      for (const c of clip.contacts!) {
        const touch = resolvePose3d(tl, tl.clips[0].start + c.t).touch;
        assert.equal(touch?.point, c.right, clip.id);
        assert.ok(touch!.amount > 0.99, clip.id);
      }
      let last = resolvePose3d(tl, 0).touch?.amount ?? 0;
      for (let t = 10; t <= tl.duration; t += 10) {
        const now = resolvePose3d(tl, t).touch?.amount ?? 0;
        assert.ok(Math.abs(now - last) < 0.35, `${clip.id} at ${t} ms`);
        last = now;
      }
    }
  });
});
