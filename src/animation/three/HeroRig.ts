import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { ARM, SHOULDERS, chainFrames, fingerChain, handMatrix, solveArm, thumbChain } from "./kinematics";
import type { Hand3D, Pose3D } from "./pose3d";

// The character on the home page (public/avatar/hero.glb, see the README beside
// it). A normal skinned glTF with its own proportions, so it follows the
// directions of the resolved poses: arms, palm and every finger joint point the
// same way as on the signer, but fingertips are not placed to the millimetre.
// Use HumanRig for signs that touch the face or the other hand.

const MODEL_URL = "/avatar/hero.glb";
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
      if (o instanceof THREE.Mesh) {
        o.frustumCulled = false;
        o.castShadow = o.receiveShadow = true;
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
  }

  private bone(name: string): THREE.Object3D {
    const b = this.bones.get(name);
    if (!b) throw new Error(`The character has no bone ${name}`);
    return b;
  }

  setPose(pose: Pose3D) {
    this.rest.forEach((q, bone) => bone.quaternion.copy(q));
    this.group.updateMatrixWorld(true);
    this.setArm(pose.right, "right");
    if (pose.left) this.setArm(pose.left, "left");
    turn(this.bone("Head"), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-pose.head.rot * Math.PI) / 180));
  }

  private setArm(h: Hand3D, side: Side) {
    const p = side === "right" ? "R_" : "L_";
    const [upper, fore, hand] = ["Upperarm", "Forearm", "Hand"].map((n) => this.bone(p + n));

    // the character may be narrower than the signer: keep the hand's place relative to the shoulder
    const shoulder = position(upper);
    const target = new THREE.Vector3(h.x, h.y, h.z).sub(SHOULDERS[side]).add(shoulder);
    const { elbow, wrist } = solveArm(shoulder, target, side);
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

  setFirstPerson() {}
  setMirrored() {}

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
