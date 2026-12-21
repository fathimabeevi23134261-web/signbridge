import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { HAND_SHAPES } from "@/animation/hand-poses/shapes";
import {
  ALL_SHAPE_IDS,
  ARM,
  FINGER_DIMS,
  LIMITS,
  PALM,
  SHOULDERS,
  chainFrames,
  fingerChain,
  fingertip,
  handMatrix,
  handPointWorld3d,
  jointsForShape,
  mixJoints,
  palmNormal,
  solveArm,
  surfaceZ,
  thumbChain,
  thumbTip,
  toWorld,
  type HandPlacement,
} from "@/animation/three/kinematics";
import { FACE_PARAMS, keys3d, resolvePose3d, sampleTrail3d } from "@/animation/three/pose3d";
import { compileTimeline } from "@/animation/timeline";
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import { FACE_STATES } from "@/animation/types";

const within = (v: number, [lo, hi]: readonly [number, number], label: string) => assert.ok(v >= lo - 1e-6 && v <= hi + 1e-6, `${label}: ${v.toFixed(1)} not in [${lo}, ${hi}]`);
const finite = (v: Vector3, label: string) => assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), label);

describe("3D hand: anatomy", () => {
  it("every handshape stays within human joint ranges", () => {
    for (const id of ALL_SHAPE_IDS) {
      const j = jointsForShape(id);
      j.fingers.forEach((f, i) => {
        within(f.abd, LIMITS.abd, `${id} finger ${i} abduction`);
        within(f.mcp, LIMITS.mcp, `${id} finger ${i} MCP`);
        within(f.pip, LIMITS.pip, `${id} finger ${i} PIP`);
        within(f.dip, LIMITS.dip, `${id} finger ${i} DIP`);
      });
      within(j.thumb.radial, LIMITS.radial, `${id} thumb radial`);
      within(j.thumb.palmar, LIMITS.palmar, `${id} thumb palmar`);
      within(j.thumb.mcp, LIMITS.tmcp, `${id} thumb MCP`);
      within(j.thumb.ip, LIMITS.tip, `${id} thumb IP`);
    }
  });

  it("thumb-touch shapes really close: the thumb pad meets the fingertip pad", () => {
    const touch = ALL_SHAPE_IDS.filter((id) => HAND_SHAPES[id].thumb === "touch");
    assert.ok(touch.length >= 4);
    for (const id of touch) {
      const j = jointsForShape(id);
      const gap = thumbTip(j).distanceTo(fingertip(j, HAND_SHAPES[id].touches ?? 0));
      assert.ok(gap < 3, `${id}: thumb and fingertip are ${gap.toFixed(1)} apart`);
    }
  });

  it("the thumb is on the index side, and the fingers are in anatomical order", () => {
    const j = jointsForShape("open");
    const tips = [0, 1, 2, 3].map((i) => fingertip(j, i));
    const thumb = thumbTip(j);
    for (let i = 0; i < 3; i++) assert.ok(thumb.distanceTo(tips[i]) < thumb.distanceTo(tips[i + 1]), `finger ${i} nearer the thumb than finger ${i + 1}`);
    // the middle finger is the longest
    assert.ok(tips[1].y > tips[0].y && tips[1].y > tips[2].y && tips[2].y > tips[3].y);
  });

  it("extended fingers never overlap: adjacent tips are at least a finger apart", () => {
    for (const id of ALL_SHAPE_IDS) {
      const s = HAND_SHAPES[id];
      const j = jointsForShape(id);
      for (let i = 0; i < 3; i++) {
        if (s.fingers[i] !== "ext" || s.fingers[i + 1] !== "ext") continue;
        const gap = fingertip(j, i).distanceTo(fingertip(j, i + 1));
        const need = (FINGER_DIMS[i].radius + FINGER_DIMS[i + 1].radius) * (s.spread ? 1.3 : 0.95);
        assert.ok(gap >= need, `${id}: fingers ${i} and ${i + 1} tips ${gap.toFixed(1)} apart (need ${need.toFixed(1)})`);
      }
    }
  });

  it("curled fingers fold in front of the palm, not through it", () => {
    for (const id of ALL_SHAPE_IDS) {
      const s = HAND_SHAPES[id];
      const j = jointsForShape(id);
      s.fingers.forEach((state, i) => {
        if (state !== "curl") return;
        const frames = chainFrames(fingerChain(i, j.fingers[i]));
        for (const m of frames.slice(1)) {
          const p = new Vector3().applyMatrix4(m);
          // joints of a folded finger stay in front of the palm's mid-plane by at least the finger's radius
          if (p.y < PALM.length - 2) assert.ok(p.z >= FINGER_DIMS[i].radius * 0.9, `${id}: folded finger ${i} joint at z=${p.z.toFixed(1)} sinks into the palm`);
        }
      });
    }
  });

  it("the thumb folded across the fist lies in front of the fingers", () => {
    for (const id of ["fist", "index", "two", "four"]) {
      const j = jointsForShape(id);
      const frames = chainFrames(thumbChain(j.thumb));
      const tip = new Vector3().applyMatrix4(frames[3]);
      assert.ok(tip.z > PALM.halfThickness, `${id}: thumb tip z=${tip.z.toFixed(1)} should be in front of the palm`);
      assert.ok(tip.x < 10, `${id}: thumb tip x=${tip.x.toFixed(1)} should cross toward the fingers`);
    }
  });

  it("mixing two shapes moves joints smoothly and keeps the end poses", () => {
    const a = jointsForShape("fist");
    const b = jointsForShape("open");
    assert.deepEqual(mixJoints(a, b, 0), a);
    assert.deepEqual(mixJoints(a, b, 1), b);
    const half = mixJoints(a, b, 0.5);
    assert.ok(Math.abs(half.fingers[0].mcp - (a.fingers[0].mcp + b.fingers[0].mcp) / 2) < 1e-9);
  });
});

describe("3D hand: orientation", () => {
  const P: HandPlacement = { x: 0, y: 0, z: 0, rot: 0, yaw: 0, scale: 1 };
  const near = (v: Vector3, x: number, y: number, z: number) => v.distanceTo(new Vector3(x, y, z)) < 1e-6;

  it("palm, back and side facings point the palm the right way for both hands", () => {
    assert.ok(near(palmNormal({ ...P, yaw: 0 }, "right"), 0, 0, 1), "palm faces the viewer");
    assert.ok(near(palmNormal({ ...P, yaw: 180 }, "right"), 0, 0, -1), "back of the hand faces the viewer");
    assert.ok(near(palmNormal({ ...P, yaw: 90 }, "right"), 1, 0, 0), "right palm faces the midline (+X)");
    assert.ok(near(palmNormal({ ...P, yaw: 90 }, "left"), -1, 0, 0), "left palm faces the midline (-X)");
  });

  it("the right hand seen palm-on has its thumb toward the midline, the left hand mirrored", () => {
    const j = jointsForShape("open");
    const r = handPointWorld3d(P, "right", j, "thumb");
    const l = handPointWorld3d(P, "left", j, "thumb");
    assert.ok(r.x > 0 && l.x < 0);
    assert.ok(Math.abs(r.x + l.x) < 1e-6 && Math.abs(r.y - l.y) < 1e-6 && Math.abs(r.z - l.z) < 1e-6);
  });

  it("rot turns the fingers clockwise as the viewer sees it", () => {
    const m = handMatrix({ ...P, rot: 90 }, "right");
    const up = new Vector3(0, 10, 0).applyMatrix4(m);
    assert.ok(up.x > 9.99 && Math.abs(up.y) < 1e-6);
  });
});

describe("3D arm", () => {
  it("two-bone IK keeps bone lengths and lets the elbow hang down", () => {
    for (const target of [new Vector3(-20, 250, 70), new Vector3(30, 180, 60), new Vector3(-90, 40, 20)]) {
      const { elbow, wrist } = solveArm(SHOULDERS.right, target, "right");
      assert.ok(Math.abs(elbow.distanceTo(SHOULDERS.right) - ARM.upper) < 0.01);
      assert.ok(Math.abs(elbow.distanceTo(wrist) - ARM.fore) < 0.01);
      assert.ok(wrist.distanceTo(target) < 0.01, "target in reach is reached exactly");
      const mid = SHOULDERS.right.clone().lerp(wrist, 0.5);
      assert.ok(elbow.y <= mid.y + 1e-6, "elbow below the shoulder–wrist line");
    }
  });
});

describe("3D signer over every clip", () => {
  const SHOULDER_SLACK = 2;

  it("is finite, within arm's reach and in front of the body at every frame", () => {
    for (const clip of SIGN_CLIPS) {
      const tl = compileTimeline([clip]);
      for (let t = 0; t <= tl.duration; t += 40) {
        const pose = resolvePose3d(tl, t);
        for (const side of ["right", "left"] as const) {
          const h = pose[side];
          if (!h) continue;
          const wrist = new Vector3(h.x, h.y, h.z);
          finite(wrist, `${clip.id} ${side} t=${t}`);
          if (pose.view !== "avatar") continue;
          const reach = wrist.distanceTo(SHOULDERS[side]);
          assert.ok(reach <= ARM.upper + ARM.fore + SHOULDER_SLACK, `${clip.id} ${side} t=${t}: wrist ${reach.toFixed(0)} from the shoulder`);
          for (const pt of ["palm", "index", "middle", "ring", "pinky", "thumb"] as const) {
            const p = handPointWorld3d(h, side, h.joints, pt);
            const s = surfaceZ(p.x, p.y);
            if (s > 0) assert.ok(p.z >= s - 3, `${clip.id} ${side} ${pt} t=${t}: ${(s - p.z).toFixed(1)} inside the body`);
          }
        }
      }
    }
  });

  it("declared contacts touch exactly in 3D", () => {
    let checked = 0;
    for (const clip of SIGN_CLIPS) {
      if (!clip.contacts) continue;
      const tl = compileTimeline([clip]);
      for (const c of clip.contacts) {
        const pose = resolvePose3d(tl, tl.clips[0].start + c.t);
        const p = handPointWorld3d(pose.right, "right", pose.right.joints, c.right);
        let target: Vector3;
        if ("left" in c.target) target = handPointWorld3d(pose.left!, "left", pose.left!.joints, c.target.left);
        else {
          const { X, Y } = toWorld(c.target.x, c.target.y);
          target = new Vector3(X, Y, surfaceZ(X, Y) + 1);
        }
        const gap = p.distanceTo(target);
        assert.ok(gap < 1.5, `${clip.id} contact at ${c.t}ms: ${gap.toFixed(2)} apart`);
        checked++;
      }
    }
    assert.ok(checked >= 9, `checked ${checked} contacts`);
  });

  it("caches per timeline and samples a trail for clips that show one", () => {
    const clip = SIGN_CLIPS.find((c) => c.trail)!;
    const tl = compileTimeline([clip]);
    assert.equal(keys3d(tl), keys3d(tl));
    const trail = sampleTrail3d(tl, 0);
    assert.ok(trail.length > 10);
    trail.forEach((p, i) => finite(p, `trail ${i}`));
  });

  it("every facial state has drawing parameters", () => {
    for (const f of FACE_STATES) assert.ok(FACE_PARAMS[f], f);
    assert.equal(FACE_PARAMS["eyes-closed"].lid, 0);
  });
});
