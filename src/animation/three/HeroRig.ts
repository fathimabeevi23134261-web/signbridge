import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { ARM, SHOULDERS, chainFrames, fingerChain, handMatrix, handPointWorld3d, solveArm, thumbChain } from "./kinematics";
import { faceParams, type FaceParams, type Hand3D, type Pose3D } from "./pose3d";
import { placeWrist, type Surface } from "./retarget";

// The signer on every page (public/avatar/hero.glb, made by scripts/build-hero.mjs,
// see the README beside it). A normal skinned glTF with its own proportions:
// arms, palm and every finger joint take the directions of the resolved poses,
// and retarget.ts puts the hands on the matching place of this body.

const MODEL_URL = "/avatar/hero.glb";
/** Hidden when the camera looks out of the character's own eyes. */
const HEAD_PARTS = /^(Std_(Skin_Head|Eyelash|Eye_|Cornea_|Upper_Teeth|Lower_Teeth)|lambert10)/;
/** Kept when only a hand is shown. */
const ARM_PARTS = /^Std_(Skin_Arm|Nails)/;
const POINTS = ["wrist", "palm", "index", "middle", "ring", "pinky", "thumb"] as const;
const FINGERS = ["Index", "Mid", "Ring", "Pinky"] as const;
type Side = "right" | "left";

let cached: Promise<THREE.Group> | null = null;
/** Load the character once per page; a failed load can be retried. */
export function loadHero(): Promise<THREE.Group> {
  cached ??= new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(MODEL_URL)
    .then((gltf) => gltf.scene)
    .catch((e) => {
      cached = null;
      throw e;
    });
  return cached;
}

const position = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** Turn a bone by a rotation given in world space. */
function turn(bone: THREE.Object3D, q: THREE.Quaternion) {
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
  bone.updateMatrixWorld(true);
}
const between = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());

/** Front of the body in its rest pose, as a depth map of 3-unit cells. */
function measureSurface(meshes: THREE.SkinnedMesh[]): Surface {
  const CELL = 3;
  const W = 60;
  const H = 125;
  const depth = new Float32Array(W * H);
  const v = new THREE.Vector3();
  for (const m of meshes) {
    const name = (m.material as THREE.Material).name;
    const hair = name === "lambert10";
    if (!hair && !/^(Std_Skin_Head|Top|TopLower)$/.test(name)) continue;
    const pos = m.geometry.attributes.position;
    const pts = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).toArray(pts, i * 3);
    const idx = m.geometry.index!;
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t) * 3, idx.getX(t + 1) * 3, idx.getX(t + 2) * 3];
      // sample the triangle finely enough for the cells
      const size = Math.max(Math.abs(pts[a] - pts[b]), Math.abs(pts[a] - pts[c]), Math.abs(pts[a + 1] - pts[b + 1]), Math.abs(pts[a + 1] - pts[c + 1]));
      const n = Math.ceil(size / CELL) + 1;
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n - i; j++) {
          const [p, q, r] = [i / n, j / n, (n - i - j) / n];
          const [x, y, z] = [0, 1, 2].map((k) => pts[a + k] * p + pts[b + k] * q + pts[c + k] * r);
          // a finger may lift the hair at the face, but lies on it elsewhere
          if (hair && y > 228) continue;
          const cx = Math.round(x / CELL) + W / 2;
          const cy = Math.round(y / CELL);
          if (cx >= 0 && cy >= 0 && cx < W && cy < H) depth[cy * W + cx] = Math.max(depth[cy * W + cx], z);
        }
    }
  }
  const at = (cx: number, cy: number) => (cx >= 0 && cy >= 0 && cx < W && cy < H ? depth[cy * W + cx] : 0);
  return (x, y) => {
    const fx = x / CELL + W / 2;
    const fy = y / CELL;
    const [i, j] = [Math.floor(fx), Math.floor(fy)];
    const [u, w] = [fx - i, fy - j];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
  };
}

/** Hand axes as in kinematics.ts: x to the thumb side, y along the fingers, z out of the palm. */
function handAxes(thumbSide: THREE.Vector3, along: THREE.Vector3, side: Side): THREE.Quaternion {
  const y = along.clone().normalize();
  const x = thumbSide.clone().addScaledVector(y, -thumbSide.dot(y)).normalize();
  if (side === "left") x.negate();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

export class HeroRig {
  group = new THREE.Group();
  private bones = new Map<string, THREE.Object3D>();
  private rest = new Map<THREE.Object3D, THREE.Quaternion>();
  private meshes: THREE.SkinnedMesh[] = [];
  private surface: Surface;
  private headAt: THREE.Vector3;
  /** the character's own arm: as long as the signer's, but bent at another place */
  private arm: typeof ARM;
  private firstPerson = false;
  private closeup = false;

  constructor(model: THREE.Group) {
    this.group.add(model);
    model.traverse((o) => {
      // "CC_Base_R_Hand_083" -> "R_Hand"
      const name = /^CC_Base_(.+)_0*\d+$/.exec(o.name)?.[1];
      if (name && !/_0*\d+$/.test(name)) {
        this.bones.set(name, o);
        // the loaded model is shared: a later rig must not take the last pose for the rest pose
        const rest = (o.userData.rest ??= o.quaternion.clone()) as THREE.Quaternion;
        o.quaternion.copy(rest);
        this.rest.set(o, rest);
      }
      if (o instanceof THREE.SkinnedMesh) {
        o.frustumCulled = false;
        const name = (o.material as THREE.Material).name;
        // lashes and hair would draw hard stripes on the eyes
        o.castShadow = name !== "Std_Eyelash" && !name.startsWith("Std_Cornea");
        o.receiveShadow = !/^Std_(Eye|Cornea)/.test(name);
        this.meshes.push(o);
      }
    });

    // stand on the signer's shoulders, at the signer's arm length
    model.position.set(0, 0, 0);
    model.scale.setScalar(1);
    this.group.updateMatrixWorld(true);
    const [r, l, e, w] = ["R_Upperarm", "L_Upperarm", "R_Forearm", "R_Hand"].map((n) => position(this.bone(n)));
    const k = (ARM.upper + ARM.fore) / (r.distanceTo(e) + e.distanceTo(w));
    model.scale.setScalar(k);
    model.position.set((-(r.x + l.x) / 2) * k, SHOULDERS.right.y - r.y * k, (-(r.z + l.z) / 2) * k);
    this.group.updateMatrixWorld(true);
    this.arm = { upper: r.distanceTo(e) * k, fore: e.distanceTo(w) * k };
    const head = this.bone("Head");
    this.headAt = (head.userData.at ??= head.position.clone()) as THREE.Vector3;
    head.position.copy(this.headAt);
    this.group.updateMatrixWorld(true);
    this.surface = (model.userData.surface ??= measureSurface(this.meshes)) as Surface;
  }

  private bone(name: string): THREE.Object3D {
    const b = this.bones.get(name);
    if (!b) throw new Error(`The character has no bone ${name}`);
    return b;
  }

  setPose(pose: Pose3D) {
    this.closeup = pose.view !== "avatar";
    this.rest.forEach((q, bone) => bone.quaternion.copy(q));
    this.group.position.set(0, 0, 0);
    this.group.scale.setScalar(1);
    this.bone("L_Upperarm").scale.setScalar(this.closeup ? 1e-4 : 1);
    this.bone("Head").position.copy(this.headAt);
    this.group.updateMatrixWorld(true);
    this.updateVisibility();
    if (this.closeup) return this.showHand(pose.right);

    // the left hand first: the right one may touch it
    const left = pose.left ? this.setArm(pose.left, "left") : undefined;
    this.setArm(pose.right, "right", left, pose.touch);
    const head = this.bone("Head");
    const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-pose.head.rot * Math.PI) / 360);
    turn(this.bone("NeckTwist01"), lean);
    turn(head, lean);
    const moved = position(head).add(new THREE.Vector3(pose.head.dx * 0.8, -pose.head.dy * 0.8, 0));
    head.position.copy(head.parent!.worldToLocal(moved));
    this.setFace(faceParams(pose));
    this.group.updateMatrixWorld(true);
  }

  /** One hand alone, as large as the clips' own close-up hand, on a straight arm. */
  private showHand(h: Hand3D) {
    const up = new THREE.Vector3(0, 1, 0).transformDirection(handMatrix({ ...h, x: 0, y: 0, z: 0, scale: 1 }, "right"));
    const shoulder = position(this.bone("R_Upperarm"));
    this.aim(h, "right", up.multiplyScalar(ARM.upper + ARM.fore - 0.5).add(shoulder));
    this.setFingers(h, "right");
    const hand = this.bone("R_Hand");
    const palm = position(this.bone("R_Mid1")).distanceTo(position(hand));
    const k = (47 * h.scale) / palm;
    const at = position(hand).multiplyScalar(k);
    this.group.scale.setScalar(k);
    this.group.position.set(h.x, h.y, h.z).sub(at);
    this.group.updateMatrixWorld(true);
  }

  private setArm(h: Hand3D, side: Side, other?: { from: THREE.Vector3[]; at: THREE.Vector3[] }, touch?: Pose3D["touch"]) {
    const from = POINTS.map((p) => handPointWorld3d(h, side, h.joints, p));
    // the shape and direction of the hand do not depend on where it is
    this.aim(h, side, new THREE.Vector3(h.x, h.y, h.z).sub(SHOULDERS[side]).add(position(this.bone(side === "right" ? "R_Upperarm" : "L_Upperarm"))));
    this.setFingers(h, side);
    const here = this.points(h, side);
    const offset = here.map((p) => p.clone().sub(here[0]));
    const id = touch && { point: POINTS.indexOf(touch.point), left: touch.left && POINTS.indexOf(touch.left), amount: touch.amount };
    const target = placeWrist({ from, offset }, this.surface, other, id);
    // no part of the hand inside the body (hands that touch each other move together)
    if (touch?.left === undefined) target.z += Math.max(0, ...offset.map((o) => this.surface(target.x + o.x, target.y + o.y) - (target.z + o.z)));
    this.aim(h, side, target);
    return { from, at: this.points(h, side) };
  }

  /** The hand's named points, in the order of POINTS. */
  private points(h: Hand3D, side: Side): THREE.Vector3[] {
    const at = (name: string) => position(this.bone((side === "right" ? "R_" : "L_") + name));
    const palmOut = new THREE.Vector3(0, 0, 1).transformDirection(handMatrix({ ...h, x: 0, y: 0, z: 0, scale: 1 }, side));
    const wrist = at("Hand");
    const tip = (f: string) => {
      const last = at(f + 3);
      return last.clone().add(last.clone().sub(at(f + 2)).multiplyScalar(0.9));
    };
    return [wrist, wrist.clone().lerp(at("Mid1"), 0.5).addScaledVector(palmOut, 5), ...FINGERS.map(tip), tip("Thumb")];
  }

  /** Put the wrist at `target` and turn the hand as in the pose. */
  private aim(h: Hand3D, side: Side, target: THREE.Vector3) {
    const p = side === "right" ? "R_" : "L_";
    const [upper, fore, hand] = ["Upperarm", "Forearm", "Hand"].map((n) => this.bone(p + n));
    for (const n of ["Upperarm", "Forearm", "ElbowShareBone", "ForearmTwist01", "ForearmTwist02", "Hand"]) {
      const b = this.bone(p + n);
      b.quaternion.copy(this.rest.get(b)!);
    }
    upper.updateMatrixWorld(true);

    const shoulder = position(upper);
    const { elbow, wrist } = solveArm(shoulder, target, side, this.arm);
    turn(upper, between(position(fore).sub(shoulder), elbow.sub(shoulder)));
    const bend = between(position(hand).sub(position(fore)), wrist.sub(position(fore)));
    turn(fore, bend);
    // the skin around the elbow takes half of the bend, which keeps it round
    turn(this.bone(p + "ElbowShareBone"), new THREE.Quaternion().slerp(bend.clone().invert(), 0.5));

    // palm: turn the hand, and spread its roll along the forearm as real bones do
    const at = position(hand);
    const now = handAxes(position(this.bone(p + "Index1")).sub(position(this.bone(p + "Pinky1"))), position(this.bone(p + "Mid1")).sub(at), side);
    const M = handMatrix({ ...h, x: 0, y: 0, z: 0, scale: 1 }, side);
    const axis = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(M);
    const goal = handAxes(axis(1, 0, 0), axis(0, 1, 0), side);
    const q = goal.multiply(now.invert());
    const along = at.clone().sub(position(fore)).normalize();
    let roll = 2 * Math.atan2(along.dot(new THREE.Vector3(q.x, q.y, q.z)), q.w);
    if (roll > Math.PI) roll -= 2 * Math.PI;
    if (roll < -Math.PI) roll += 2 * Math.PI;
    turn(hand, q);
    // the second twist bone is a child of the first, so the two turns add up
    for (const n of ["ForearmTwist01", "ForearmTwist02"]) turn(this.bone(p + n), new THREE.Quaternion().setFromAxisAngle(along, roll * 0.4));

  }

  private setFingers(h: Hand3D, side: Side) {
    const p = side === "right" ? "R_" : "L_";
    const M = handMatrix({ ...h, x: 0, y: 0, z: 0, scale: 1 }, side);
    const chain = (name: string, frames: THREE.Matrix4[]) => {
      const joints = [1, 2, 3].map((k) => this.bone(p + name + k));
      joints.forEach((joint, k) => {
        const dir = new THREE.Vector3(0, 1, 0).transformDirection(frames[k]).transformDirection(M);
        // the last bone has no child: it continues the one before it
        const from = k < 2 ? position(joints[k + 1]).sub(position(joint)) : position(joint).sub(position(joints[1]));
        turn(joint, between(from, dir));
      });
    };
    FINGERS.forEach((f, i) => chain(f, chainFrames(fingerChain(i, h.joints.fingers[i]))));
    chain("Thumb", chainFrames(thumbChain(h.joints.thumb)));
  }

  /** Facial expressions: the drawing parameters mapped to the face shapes of hero.glb. */
  private setFace(f: FaceParams) {
    const pos = (v: number, max = 1) => Math.min(max, Math.max(0, v));
    const w: Record<string, number> = {
      browInnerUp: pos(f.browLift / 6 + f.browInner / 13),
      browOuterUp: pos(f.browLift / 6),
      browDown: pos(-f.browLift / 8 - f.browInner / 16),
      blink: pos((1 - f.lid) * (f.lid < 0.5 ? 1 : 0.5)),
      wide: pos((f.lid - 1) * 2.6),
      squint: pos(f.smile * 0.25) + pos(-f.browInner / 40),
      smile: pos(f.smile * 0.6),
      // the resting mouth has a slight smile
      frown: pos(-f.smile * 1.1),
      upperUp: pos(f.smile * f.mouthOpen * 2.4, 0.3),
      lowerDown: pos(f.mouthOpen * 0.3),
      stretch: pos((f.mouthWidth - 1) * 0.5),
      pucker: pos((1 - f.mouthWidth) * 1.6),
    };
    for (const m of this.meshes) {
      const dict = m.morphTargetDictionary;
      if (!dict || !m.morphTargetInfluences) continue;
      for (const name in dict) m.morphTargetInfluences[dict[name]] = w[name] ?? 0;
    }
    // closed lids pass close to the eyeball
    for (const n of ["L_Eye", "R_Eye"]) this.bone(n).scale.setScalar(1 - 0.14 * w.blink);
    turn(this.bone("JawRoot"), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), f.mouthOpen * 0.3));
  }

  /** In the first-person view the camera is inside the head, which is hidden. */
  setFirstPerson(on: boolean) {
    this.firstPerson = on;
    this.updateVisibility();
  }
  setMirrored() {}

  private updateVisibility() {
    for (const m of this.meshes) {
      const name = (m.material as THREE.Material).name;
      m.visible = this.closeup ? ARM_PARTS.test(name) : !(this.firstPerson && HEAD_PARTS.test(name));
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const mat = o.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.normalMap?.dispose();
      mat.dispose();
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    });
  }
}
