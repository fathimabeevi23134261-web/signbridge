import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { SHOULDERS, fingerChain, handMatrix, chainFrames, solveArm, thumbChain } from "./kinematics";
import { faceParams, type FaceParams, type Hand3D, type Pose3D } from "./pose3d";

// The signer's body: a skinned human character (public/avatar/signer.glb, see
// the README beside it) driven by the same resolved poses as before. Arms use solveArm
// and every finger bone sits exactly on the joint frames of kinematics.ts, so
// a new character changes the look of a sign but not its positions or timing.

const MODEL_URL = "/avatar/signer.glb";
type Side = "Right" | "Left";
const FINGERS = ["Index", "Middle", "Ring", "Pinky"] as const;

interface ModelData {
  /** joint order used by the skin weights */
  joints: string[];
  /** per hand bone: character bind space to that bone's frame in kinematics.ts */
  segments: Record<string, number[]>;
  bind: Record<Side, { shoulder: number[]; elbow: number[]; wrist: number[] }>;
}
interface Model {
  data: ModelData;
  meshes: THREE.Mesh[];
}

let cached: Promise<Model> | null = null;
/** Load the character once per page; a failed load can be retried. */
export function loadHuman(): Promise<Model> {
  cached ??= new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(MODEL_URL)
    .then((gltf) => {
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) meshes.push(o);
      });
      return { data: gltf.scene.userData as ModelData, meshes };
    })
    .catch((e) => {
      cached = null;
      throw e;
    });
  return cached;
}

const TOP = 0xb3101c;
function materialFor(name: string, map: THREE.Texture | null): THREE.Material {
  switch (name) {
    case "head":
    case "chest":
    case "handR":
    case "handL":
      return new THREE.MeshPhysicalMaterial({ map, color: 0xffeade, roughness: 0.58, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xff9c80) });
    case "top":
      return new THREE.MeshPhysicalMaterial({ color: TOP, vertexColors: true, roughness: 0.85, sheen: 0.5, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xff5a5a), side: THREE.DoubleSide });
    case "inner":
      return new THREE.MeshStandardMaterial({ color: 0xe0202a, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    case "hair":
      return new THREE.MeshPhysicalMaterial({ map, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(0xd9a878), alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide });
    case "eyes":
      return new THREE.MeshPhysicalMaterial({ map, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, alphaTest: 0.5 });
    case "brows":
      return new THREE.MeshStandardMaterial({ color: 0x4a2d1a, roughness: 0.8, side: THREE.DoubleSide });
    case "lashes":
      return new THREE.MeshStandardMaterial({ color: 0x1c120d, roughness: 0.8, side: THREE.DoubleSide });
    case "logo":
      return new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    case "teeth":
      return new THREE.MeshStandardMaterial({ map, roughness: 0.3, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 });
    default:
      return new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide });
  }
}

const vec = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const about = (p: THREE.Vector3, q: THREE.Quaternion, from: THREE.Vector3) => new THREE.Matrix4().makeTranslation(p).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-from.x, -from.y, -from.z));
/** Orientation of a limb segment: along `dir`, hinged about `hinge`. */
function limbFrame(dir: THREE.Vector3, hinge: THREE.Vector3): THREE.Quaternion {
  const y = dir.clone().normalize();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

/** One arm and hand: rest geometry of the character, prepared once. */
class Limb {
  private shoulder: THREE.Vector3;
  private elbow: THREE.Vector3;
  private wrist: THREE.Vector3;
  private upperDir: THREE.Vector3;
  private foreDir: THREE.Vector3;
  private upperRest: THREE.Quaternion;
  private foreRest: THREE.Quaternion;
  /** rotation from bind space to the canonical (right, palm-on) hand */
  private handRest = new THREE.Matrix4();
  private segments: Record<string, THREE.Matrix4> = {};

  constructor(
    private side: Side,
    data: ModelData,
    private set: (joint: string, m: THREE.Matrix4) => void,
  ) {
    const b = data.bind[side];
    this.shoulder = vec(b.shoulder);
    this.elbow = vec(b.elbow);
    this.wrist = vec(b.wrist);
    this.upperDir = this.elbow.clone().sub(this.shoulder).normalize();
    this.foreDir = this.wrist.clone().sub(this.elbow).normalize();
    const hinge = this.upperDir.clone().cross(this.foreDir);
    this.upperRest = limbFrame(this.upperDir, hinge).invert();
    this.foreRest = limbFrame(this.foreDir, hinge).invert();
    for (const [k, v] of Object.entries(data.segments)) if (k.startsWith(side)) this.segments[k.slice(side.length)] = new THREE.Matrix4().fromArray(v);
    // rows of the hand segment without its scale
    const e = this.segments.Hand.elements;
    const y = new THREE.Vector3(e[1], e[5], e[9]).normalize();
    const z = new THREE.Vector3(e[2], e[6], e[10]).normalize();
    const x = y.clone().cross(z).multiplyScalar(side === "Left" ? -1 : 1);
    this.handRest.makeBasis(x, y, z).transpose();
  }

  private forearm(joint: string, elbow: THREE.Vector3, rot: THREE.Quaternion, twist: number, thick: number) {
    const q = rot.clone().multiply(new THREE.Quaternion().setFromAxisAngle(this.foreDir, twist));
    // `thick` widens the limb around its axis, toward the slightly larger hand
    const d = this.foreDir;
    const s = new THREE.Matrix4().set(
      thick + (1 - thick) * d.x * d.x, (1 - thick) * d.x * d.y, (1 - thick) * d.x * d.z, 0,
      (1 - thick) * d.x * d.y, thick + (1 - thick) * d.y * d.y, (1 - thick) * d.y * d.z, 0,
      (1 - thick) * d.x * d.z, (1 - thick) * d.y * d.z, thick + (1 - thick) * d.z * d.z, 0,
      0, 0, 0, 1,
    );
    const m = new THREE.Matrix4().makeTranslation(elbow).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(s);
    this.set(this.side + joint, m.multiply(new THREE.Matrix4().makeTranslation(-this.elbow.x, -this.elbow.y, -this.elbow.z)));
  }

  setPose(h: Hand3D, closeup: boolean) {
    const side = this.side === "Right" ? "right" : "left";
    const M = handMatrix(h, side);
    this.set(this.side + "Hand", M.clone().multiply(this.segments.Hand));
    const chain = (name: string, frames: THREE.Matrix4[]) => {
      for (let k = 0; k < 3; k++) this.set(`${this.side}${name}${k + 1}`, M.clone().multiply(frames[k]).multiply(this.segments[`${name}${k + 1}`]));
    };
    FINGERS.forEach((f, i) => chain(f, chainFrames(fingerChain(i, h.joints.fingers[i]))));
    chain("Thumb", chainFrames(thumbChain(h.joints.thumb)));

    const hand = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(handMatrix({ ...h, x: 0, y: 0, z: 0, scale: 1 }, side)).multiply(this.handRest));
    const target = new THREE.Vector3(h.x, h.y, h.z);
    if (closeup) {
      // no body: a straight forearm behind the hand
      const up = new THREE.Vector3(0, 1, 0).transformDirection(M);
      const q = new THREE.Quaternion().setFromUnitVectors(this.foreDir.clone().applyQuaternion(hand), up).multiply(hand);
      const s = h.scale * 1.2;
      const m = new THREE.Matrix4().compose(target, q, new THREE.Vector3(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-this.wrist.x, -this.wrist.y, -this.wrist.z));
      for (const j of ["F0", "F1", "F2"]) this.set(this.side + j, m);
      return;
    }

    const s = SHOULDERS[side];
    const { elbow, wrist } = solveArm(s, target, side);
    const upper = elbow.clone().sub(s);
    const fore = wrist.clone().sub(elbow);
    const hinge = upper.clone().cross(fore);
    const upperRot = limbFrame(upper, hinge).multiply(this.upperRest);
    const foreRot = limbFrame(fore, hinge).multiply(this.foreRest);
    // the shoulder follows the direction of the arm but only half of its roll
    const swing = new THREE.Quaternion().setFromUnitVectors(this.upperDir, upper.normalize());
    this.set(this.side + "U0", about(s, swing.slerp(upperRot, 0.5), this.shoulder));
    this.set(this.side + "U1", about(s, upperRot, this.shoulder));
    // forearm rotation is spread from elbow to wrist, as the two forearm bones do
    const rel = foreRot.clone().invert().multiply(hand);
    let twist = 2 * Math.atan2(rel.x * this.foreDir.x + rel.y * this.foreDir.y + rel.z * this.foreDir.z, rel.w);
    if (twist > Math.PI) twist -= 2 * Math.PI;
    if (twist < -Math.PI) twist += 2 * Math.PI;
    this.forearm("F0", elbow, foreRot, twist * 0.12, 1);
    this.forearm("F1", elbow, foreRot, twist * 0.5, 1.05);
    this.forearm("F2", elbow, foreRot, twist * 0.9, 1.14);
  }
}

const HEAD_PIVOT = new THREE.Vector3(0, 266, -8);
const HEAD_PARTS = new Set(["head", "hair", "eyes", "brows", "lashes", "teeth", "tongue"]);

export class HumanRig {
  group = new THREE.Group();
  private bones: THREE.Bone[];
  private index: Map<string, number>;
  private meshes: THREE.SkinnedMesh[] = [];
  private limbs: Record<"right" | "left", Limb>;
  private logo: THREE.Texture | null = null;
  private lastFace = "";
  private firstPerson = false;
  private closeup = false;

  constructor(model: Model) {
    this.index = new Map(model.data.joints.map((n, i) => [n, i]));
    this.bones = model.data.joints.map(() => new THREE.Bone());
    // weights are blended in stage space: bones hold finished matrices and are
    // not part of the scene graph
    const skeleton = new THREE.Skeleton(
      this.bones,
      this.bones.map(() => new THREE.Matrix4()),
    );
    for (const src of model.meshes) {
      const map = (src.material as THREE.MeshStandardMaterial).map;
      const m = new THREE.SkinnedMesh(src.geometry, materialFor(src.name, map));
      m.name = src.name;
      m.morphTargetDictionary = src.morphTargetDictionary;
      m.bindMode = THREE.DetachedBindMode;
      m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      const small = src.name === "eyes" || src.name === "brows" || src.name === "lashes" || src.name === "logo";
      m.castShadow = !small;
      m.receiveShadow = src.name !== "teeth";
      if (src.name === "logo" && map) {
        this.logo = map;
        map.wrapS = THREE.RepeatWrapping;
      }
      this.meshes.push(m);
      this.group.add(m);
    }
    const set = (joint: string, m: THREE.Matrix4) => {
      this.bones[this.index.get(joint)!].matrixWorld.copy(m);
    };
    this.limbs = { right: new Limb("Right", model.data, set), left: new Limb("Left", model.data, set) };
  }

  setPose(pose: Pose3D) {
    this.closeup = pose.view !== "avatar";
    this.limbs.right.setPose(pose.right, this.closeup);
    if (!this.closeup) {
      if (pose.left) this.limbs.left.setPose(pose.left, false);
      const turn = (joint: string, k: number) => {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-pose.head.rot * k * Math.PI) / 180);
        const at = new THREE.Vector3(pose.head.dx * k, -pose.head.dy * k, 0).add(HEAD_PIVOT);
        this.bones[this.index.get(joint)!].matrixWorld.copy(about(at, q, HEAD_PIVOT));
      };
      turn("Head", 1);
      turn("Neck", 0.45);
      this.setFace(faceParams(pose));
    }
    this.updateVisibility();
  }

  /** In the first-person view the camera is inside the head, which is hidden. */
  setFirstPerson(on: boolean) {
    this.firstPerson = on;
    this.updateVisibility();
  }

  /** Keep the writing on the top readable when the signer is mirrored. */
  setMirrored(on: boolean) {
    if (!this.logo) return;
    this.logo.repeat.x = on ? -1 : 1;
    this.logo.offset.x = on ? 1 : 0;
  }

  private updateVisibility() {
    for (const m of this.meshes) m.visible = this.closeup ? m.name === "handR" : !(this.firstPerson && HEAD_PARTS.has(m.name));
  }

  /** Facial expressions: the same drawing parameters, mapped to the character's face shapes. */
  private setFace(f: FaceParams) {
    const key = Object.values(f)
      .map((v) => v.toFixed(3))
      .join(",");
    if (key === this.lastFace) return;
    this.lastFace = key;
    const pos = (v: number, max = 1) => Math.min(max, Math.max(0, v));
    const w: Record<string, number> = {
      // the character's resting face is stern, so rest is slightly lifted
      browInnerUp: pos(0.14 + f.browLift / 6 + f.browInner / 13),
      browOuterUp: pos(0.1 + f.browLift / 6),
      browDown: pos(-f.browLift / 8 - f.browInner / 16),
      blink: pos((1 - f.lid) * (f.lid < 0.5 ? 1.22 : 0.55), 1.22),
      wide: pos((f.lid - 1) * 2.6),
      squint: pos(f.smile * 0.25) + pos(-f.browInner / 40),
      smile: pos(0.14 + f.smile * (f.smile > 0 ? 0.44 : 0.3)),
      frown: pos(-f.smile * 0.85),
      jawOpen: pos(f.mouthOpen * 0.45),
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
  }

  dispose() {
    for (const m of this.meshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.dispose();
      m.geometry.dispose();
    }
    this.meshes[0]?.skeleton.dispose();
  }
}
