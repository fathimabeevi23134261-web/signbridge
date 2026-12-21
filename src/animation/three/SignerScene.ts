import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  ARM,
  FINGER_DIMS,
  HEAD,
  NECK,
  PALM,
  SHOULDERS,
  THUMB_DIMS,
  TORSO_PROFILE,
  fingerChain,
  headWidthScale,
  solveArm,
  thumbChain,
  type HandJoints,
  type LocalXf,
} from "./kinematics";
import { faceParams, type FaceParams, type Pose3D } from "./pose3d";

// Imperative three.js renderer for the 3D signer. Built once; every frame only
// bone transforms change. Bones are built from the same chains as the unit-
// tested kinematics, so what is drawn is what the tests check.
//
// A procedural, stylised-realistic figure: anatomically jointed hands and a
// simple human head. It is not a photorealistic scan; a licensed rigged
// human model can replace the body and head later and be driven by the same
// pose data.

export type CameraPreset = "front" | "threeQuarter" | "side" | "signer";

const SKIN = 0xc28a68;
const PRESETS: Record<CameraPreset, { pos: THREE.Vector3; target: THREE.Vector3; fov: number }> = {
  front: { pos: new THREE.Vector3(0, 240, 880), target: new THREE.Vector3(0, 226, 30), fov: 28 },
  threeQuarter: { pos: new THREE.Vector3(-560, 262, 690), target: new THREE.Vector3(-10, 226, 40), fov: 28 },
  side: { pos: new THREE.Vector3(-860, 250, 180), target: new THREE.Vector3(0, 226, 40), fov: 28 },
  // first person: from the signer's (hidden) eyes looking down into the signing
  // space, so left and right are as the signer sees their own hands
  signer: { pos: new THREE.Vector3(0, 322, 4), target: new THREE.Vector3(0, 160, 64), fov: 52 },
};
const CLOSEUP_TARGET = new THREE.Vector3(0, 175, 0);

function materials() {
  return {
    skin: new THREE.MeshPhysicalMaterial({ color: SKIN, roughness: 0.56, metalness: 0, sheen: 0.45, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xff9c80), clearcoat: 0.05, clearcoatRoughness: 0.6 }),
    lips: new THREE.MeshPhysicalMaterial({ color: 0x9a5a50, roughness: 0.42, sheen: 0.3, sheenColor: new THREE.Color(0xffb0a0), clearcoat: 0.2 }),
    nail: new THREE.MeshPhysicalMaterial({ color: 0xe3bba6, roughness: 0.22, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
    // plain, dark but not black clothing: hands stand out, body form still reads
    shirt: new THREE.MeshStandardMaterial({ color: 0x41546a, roughness: 0.86, metalness: 0 }),
    collar: new THREE.MeshStandardMaterial({ color: 0x33445a, roughness: 0.9 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x1c1511, roughness: 0.62 }),
    brow: new THREE.MeshStandardMaterial({ color: 0x221913, roughness: 0.85 }),
    sclera: new THREE.MeshPhysicalMaterial({ color: 0xf2ede6, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 }),
    iris: new THREE.MeshStandardMaterial({ color: 0x3a2416, roughness: 0.3 }),
    pupil: new THREE.MeshStandardMaterial({ color: 0x060404, roughness: 0.2 }),
    mouth: new THREE.MeshStandardMaterial({ color: 0x3a1714, roughness: 0.8 }),
    trail: new THREE.MeshBasicMaterial({ color: 0x0f766e, transparent: true, opacity: 0.22, depthWrite: false }),
    trailDone: new THREE.MeshBasicMaterial({ color: 0x0f766e, transparent: true, opacity: 0.7, depthWrite: false }),
  };
}
type Mats = ReturnType<typeof materials>;

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadows = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadows;
  m.receiveShadow = shadows;
  return m;
}

/** A tapered limb segment from y=0 to y=len. */
function segmentGeo(r0: number, r1: number, len: number, radial = 18) {
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, true);
  g.translate(0, len / 2, 0);
  return g;
}

/** Elliptical loft through (Y, half-width, half-depth) rings, used for the torso. */
function loftGeo(profile: [number, number, number][], segments = 48): THREE.BufferGeometry {
  const rings: [number, number, number][] = [];
  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, w0, d0] = profile[i];
    const [y1, w1, d1] = profile[i + 1];
    const n = Math.max(2, Math.round((y1 - y0) / 6));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const s = t * t * (3 - 2 * t);
      rings.push([y0 + (y1 - y0) * t, w0 + (w1 - w0) * s, d0 + (d1 - d0) * s]);
    }
  }
  rings.push(profile[profile.length - 1]);
  const pos: number[] = [];
  const idx: number[] = [];
  rings.forEach(([y, w, d]) => {
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      pos.push(Math.sin(a) * w, y, Math.cos(a) * d);
    }
  });
  const row = segments + 1;
  for (let r = 0; r < rings.length - 1; r++)
    for (let s = 0; s < segments; s++) {
      const a = r * row + s;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  // close the top (under the collar) so the inside is never visible
  const top = rings.length - 1;
  const centre = pos.length / 3;
  pos.push(0, rings[top][0] + 2, 0);
  for (let s = 0; s < segments; s++) idx.push(top * row + s, centre, top * row + s + 1);
  // and the bottom, which side and ¾ camera angles can look into
  const bottom = pos.length / 3;
  pos.push(0, rings[0][0] - 2, 0);
  for (let s = 0; s < segments; s++) idx.push(s + 1, bottom, s);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Head: an ellipsoid with a narrower jaw and crown (matches kinematics.headWidthScale). */
function headGeo(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 64, 48);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const s = headWidthScale(y);
    // slight chin and cheekbone shaping
    const chin = y < -0.55 && z > 0 ? 1 + 0.05 * (z * (-y - 0.55)) : 1;
    p.setXYZ(i, x * s * HEAD.r.x, y * HEAD.r.y, z * HEAD.r.z * chin);
  }
  g.computeVertexNormals();
  return g;
}

/** Depth of the face surface at head-local (x, y). */
function faceZ(x: number, y: number) {
  const yn = y / HEAD.r.y;
  const xn = x / (HEAD.r.x * headWidthScale(yn));
  return HEAD.r.z * Math.sqrt(Math.max(0, 1 - xn * xn - yn * yn));
}

function applyChain(nodes: THREE.Object3D[], chain: LocalXf[]) {
  chain.forEach((c, i) => {
    nodes[i].position.set(c.pos[0], c.pos[1], c.pos[2]);
    nodes[i].quaternion.copy(c.quat);
  });
}

// ---- Hand ---------------------------------------------------------------------

class HandRig {
  root = new THREE.Group(); // wrist position + roll in the view plane
  private mirror = new THREE.Group();
  private yaw = new THREE.Group();
  private flex = new THREE.Group();
  private scaleG = new THREE.Group();
  private fingers: THREE.Object3D[][] = [];
  private thumb: THREE.Object3D[] = [];
  readonly sleeve: THREE.Mesh;

  constructor(side: "right" | "left", m: Mats) {
    this.root.add(this.mirror);
    this.mirror.add(this.yaw);
    this.yaw.add(this.flex);
    this.flex.add(this.scaleG);
    if (side === "left") this.mirror.scale.set(-1, 1, 1);
    const S = this.scaleG;

    // palm, narrower at the wrist, with the thumb (thenar) and little-finger (hypothenar) pads
    const palm = new RoundedBoxGeometry(PALM.halfWidth * 2, PALM.length, PALM.halfThickness * 2, 6, 7.2);
    const pp = palm.attributes.position as THREE.BufferAttribute;
    // knuckle line: the top edge follows the arched row of finger bases
    const arch = (x: number) => {
      const xs = FINGER_DIMS.map((d) => d.base[0]);
      const ys = FINGER_DIMS.map((d) => d.base[1] - PALM.length);
      if (x >= xs[0]) return ys[0];
      if (x <= xs[3]) return ys[3];
      for (let k = 0; k < 3; k++)
        if (x <= xs[k] && x >= xs[k + 1]) {
          const t = (x - xs[k + 1]) / (xs[k] - xs[k + 1]);
          return ys[k + 1] + (ys[k] - ys[k + 1]) * t;
        }
      return 0;
    };
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i);
      const yLocal = pp.getY(i);
      const y = yLocal / PALM.length + 0.5;
      // narrower at the wrist, widest across the knuckles
      pp.setX(i, x * (0.82 + 0.18 * Math.min(1, y * 1.25)));
      if (y > 0.6) pp.setY(i, yLocal + arch(x) * ((y - 0.6) / 0.4));
      // the back of the hand is flatter than the palm; the palm is slightly cupped
      const z = pp.getZ(i);
      if (z < 0) pp.setZ(i, z * 0.82);
      else pp.setZ(i, z * (1 - 0.12 * Math.exp(-((x / 10) ** 2)) * Math.sin(Math.PI * Math.min(1, Math.max(0, y)))));
    }
    palm.computeVertexNormals();
    const palmMesh = mesh(palm, m.skin);
    palmMesh.position.set(0, PALM.length / 2, 0);
    S.add(palmMesh);
    // thumb (thenar) and little-finger (hypothenar) pads, low and blended into the palm
    const pad = new THREE.SphereGeometry(1, 28, 18);
    const thenar = mesh(pad, m.skin);
    thenar.position.set(9, 14, 3.4);
    thenar.scale.set(8.5, 12.5, 4.2);
    thenar.rotation.z = -0.4;
    const hypo = mesh(pad, m.skin);
    hypo.position.set(-12.5, 19, 3.6);
    hypo.scale.set(7, 15, 3.9);
    S.add(thenar, hypo);
    // wrist
    const wrist = mesh(segmentGeo(10.5, 12.5, 16), m.skin);
    wrist.position.set(0, -12, -0.5);
    wrist.scale.set(1.25, 1, 0.82);
    S.add(wrist);

    // fingers: three phalanges, rounded joints, a nail on the back of the tip
    const sphere = new THREE.SphereGeometry(1, 20, 14);
    FINGER_DIMS.forEach((d) => {
      const r = d.radius;
      const radii = [r * 1.02, r * 0.94, r * 0.87, r * 0.8];
      const nodes = [0, 1, 2, 3].map(() => new THREE.Group());
      nodes.forEach((n, k) => (k === 0 ? S.add(n) : nodes[k - 1].add(n)));
      for (let k = 0; k < 3; k++) {
        const seg = mesh(segmentGeo(radii[k], radii[k + 1], d.lengths[k]), m.skin);
        seg.scale.z = 0.9; // fingers are slightly flatter front to back
        // joint spheres match the segment cross-section exactly, so joints read as smooth knuckles, not rings
        const joint = mesh(sphere, m.skin);
        joint.scale.set(radii[k], radii[k], radii[k] * 0.9);
        nodes[k].add(seg, joint);
      }
      const tip = mesh(sphere, m.skin);
      tip.scale.set(radii[3], radii[3] * 1.05, radii[3] * 0.9);
      const nail = mesh(sphere, m.nail, false);
      nail.position.set(0, -d.lengths[2] * 0.32, -radii[3] * 0.62);
      nail.scale.set(radii[3] * 0.82, d.lengths[2] * 0.36, radii[3] * 0.34);
      nodes[3].add(tip, nail);
      this.fingers.push(nodes);
    });

    // thumb: metacarpal (partly inside the thenar pad), proximal and distal phalanges
    {
      const r = THUMB_DIMS.radius;
      const radii = [r * 1.18, r * 1.0, r * 0.92, r * 0.84];
      const nodes = [0, 1, 2, 3].map(() => new THREE.Group());
      nodes.forEach((n, k) => (k === 0 ? S.add(n) : nodes[k - 1].add(n)));
      for (let k = 0; k < 3; k++) {
        const seg = mesh(segmentGeo(radii[k], radii[k + 1], THUMB_DIMS.lengths[k]), m.skin);
        seg.scale.z = 0.9;
        const joint = mesh(sphere, m.skin);
        joint.scale.set(radii[k], radii[k], radii[k] * 0.9);
        nodes[k].add(seg, joint);
      }
      // the thenar muscle wraps the thumb's metacarpal and moves with it, so the
      // thumb grows out of the palm instead of looking like a separate tube
      const thenarMass = mesh(sphere, m.skin);
      thenarMass.position.set(0.6, THUMB_DIMS.lengths[0] * 0.42, r * 0.35);
      thenarMass.scale.set(r * 1.55, THUMB_DIMS.lengths[0] * 0.62, r * 1.3);
      nodes[0].add(thenarMass);
      const tip = mesh(sphere, m.skin);
      tip.scale.set(radii[3], radii[3] * 1.05, radii[3] * 0.9);
      // the thumbnail is on the back of the thumb (local -Z after its twist)
      const nail = mesh(sphere, m.nail, false);
      nail.position.set(0, -THUMB_DIMS.lengths[2] * 0.32, -radii[3] * 0.62);
      nail.scale.set(radii[3] * 0.85, THUMB_DIMS.lengths[2] * 0.36, radii[3] * 0.34);
      nodes[3].add(tip, nail);
      this.thumb = nodes;
    }

    // long sleeve shown only in the close-up view (the hand is drawn without a body)
    this.sleeve = mesh(segmentGeo(12.2, 14, 260), m.shirt);
    this.sleeve.rotation.x = Math.PI;
    this.sleeve.position.set(0, -10, -0.5);
    this.sleeve.scale.set(1.2, 1, 0.85);
    this.sleeve.visible = false;
    S.add(this.sleeve);
  }

  setPose(h: { x: number; y: number; z: number; rot: number; yaw: number; scale: number; flex?: number; joints: HandJoints }) {
    this.root.position.set(h.x, h.y, h.z);
    this.root.rotation.set(0, 0, (-h.rot * Math.PI) / 180);
    this.yaw.rotation.set(0, (h.yaw * Math.PI) / 180, 0);
    this.flex.rotation.set(((h.flex ?? 0) * Math.PI) / 180, 0, 0);
    this.scaleG.scale.setScalar(h.scale);
    h.joints.fingers.forEach((f, i) => applyChain(this.fingers[i], fingerChain(i, f)));
    applyChain(this.thumb, thumbChain(h.joints.thumb));
  }
}

// ---- Arm ----------------------------------------------------------------------

class ArmRig {
  group = new THREE.Group();
  private upper: THREE.Mesh;
  private fore: THREE.Mesh;
  private elbow: THREE.Mesh;
  private cuff: THREE.Mesh;
  private wristBall: THREE.Mesh;
  private static UP = new THREE.Vector3(0, 1, 0);

  constructor(
    private side: "right" | "left",
    m: Mats,
  ) {
    this.upper = mesh(segmentGeo(16, 13, 1), m.shirt);
    this.fore = mesh(segmentGeo(13, 10.8, 1), m.shirt);
    this.elbow = mesh(new THREE.SphereGeometry(13, 24, 16), m.shirt);
    this.cuff = mesh(new THREE.TorusGeometry(10.4, 2.2, 10, 28), m.collar);
    this.wristBall = mesh(new THREE.SphereGeometry(9.5, 20, 14), m.skin);
    this.group.add(this.upper, this.fore, this.elbow, this.cuff, this.wristBall);
  }

  private place(obj: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
    const dir = to.clone().sub(from);
    const len = dir.length() || 1;
    obj.position.copy(from);
    obj.quaternion.setFromUnitVectors(ArmRig.UP, dir.divideScalar(len));
    obj.scale.set(1, len, 1);
  }

  setPose(wristTarget: THREE.Vector3) {
    const s = SHOULDERS[this.side];
    const { elbow, wrist } = solveArm(s, wristTarget, this.side);
    // stop the sleeve a little short of the wrist so the skin wrist shows
    const cuffAt = wrist.clone().lerp(elbow, 9 / ARM.fore);
    this.place(this.upper, s, elbow);
    this.place(this.fore, elbow, cuffAt);
    this.elbow.position.copy(elbow);
    this.cuff.position.copy(cuffAt);
    this.cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), wrist.clone().sub(elbow).normalize());
    this.wristBall.position.copy(wristTarget);
  }
}

// ---- Head and face ------------------------------------------------------------------

class HeadRig {
  pivot = new THREE.Group(); // neck top: head rotations happen about this point
  private head = new THREE.Group();
  private browR: THREE.Mesh;
  private browL: THREE.Mesh;
  private lidR: THREE.Mesh;
  private lidL: THREE.Mesh;
  private upperLip: THREE.Mesh;
  private lowerLip: THREE.Mesh;
  private mouthGap: THREE.Mesh;
  private lastFace = "";
  private static PIVOT = new THREE.Vector3(0, 266, 2);

  constructor(private m: Mats) {
    this.pivot.position.copy(HeadRig.PIVOT);
    this.head.position.copy(HEAD.c).sub(HeadRig.PIVOT);
    this.pivot.add(this.head);
    const H = this.head;

    H.add(mesh(headGeo(), m.skin));
    // hair: crown and back of the head
    const hairGeo = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const hp = hairGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      const y = hp.getY(i);
      hp.setXYZ(i, hp.getX(i) * headWidthScale(y) * HEAD.r.x * 1.045, y * HEAD.r.y * 1.04, hp.getZ(i) * HEAD.r.z * 1.03);
    }
    hairGeo.computeVertexNormals();
    const hair = mesh(hairGeo, m.hair);
    hair.position.set(0, 4, -7);
    hair.rotation.x = -0.18;
    H.add(hair);

    // ears
    const earGeo = new THREE.SphereGeometry(1, 20, 14);
    for (const sx of [-1, 1]) {
      const ear = mesh(earGeo, m.skin);
      ear.position.set(sx * HEAD.r.x * 0.97, -1, -3);
      ear.scale.set(4.5, 10.5, 7.5);
      ear.rotation.y = sx * 0.35;
      H.add(ear);
    }

    // eyes, sunk slightly into the face, with lids
    const eyeR = 6.2;
    const eyeY = 4;
    const lids: THREE.Mesh[] = [];
    for (const sx of [-1, 1]) {
      const x = sx * 14.5;
      const z = faceZ(x, eyeY) - eyeR * 0.75;
      const eye = new THREE.Group();
      eye.position.set(x, eyeY, z);
      eye.add(mesh(new THREE.SphereGeometry(eyeR, 28, 20), m.sclera, false));
      const iris = mesh(new THREE.CircleGeometry(eyeR * 0.5, 28), m.iris, false);
      iris.position.z = eyeR * 0.985;
      const pupil = mesh(new THREE.CircleGeometry(eyeR * 0.22, 20), m.pupil, false);
      pupil.position.z = eyeR * 0.99;
      eye.add(iris, pupil);
      // upper lid: the top half of a slightly larger sphere, rotated down to close
      const lid = mesh(new THREE.SphereGeometry(eyeR * 1.1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m.skin, false);
      eye.add(lid);
      lids.push(lid);
      // lower lid
      const low = mesh(new THREE.SphereGeometry(eyeR * 1.08, 28, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38), m.skin, false);
      eye.add(low);
      H.add(eye);
    }
    [this.lidR, this.lidL] = lids;

    // brows
    const browGeo = new THREE.CapsuleGeometry(1.8, 12, 4, 10);
    browGeo.rotateZ(Math.PI / 2);
    this.browR = mesh(browGeo, m.brow, false);
    this.browL = mesh(browGeo, m.brow, false);
    H.add(this.browR, this.browL);

    // nose: bridge, tip and wings
    const bridge = mesh(new THREE.CapsuleGeometry(4.2, 11, 6, 14), m.skin);
    bridge.position.set(0, -6, faceZ(0, -6) - 0.5);
    bridge.rotation.x = -0.35;
    const tip = mesh(new THREE.SphereGeometry(4.6, 20, 14), m.skin);
    tip.position.set(0, -14, faceZ(0, -14) + 3.4);
    H.add(bridge, tip);
    for (const sx of [-1, 1]) {
      const wing = mesh(new THREE.SphereGeometry(3.2, 16, 12), m.skin);
      wing.position.set(sx * 4.6, -15, faceZ(sx * 4.6, -15) + 1.2);
      H.add(wing);
    }

    this.upperLip = mesh(new THREE.BufferGeometry(), m.lips, false);
    this.lowerLip = mesh(new THREE.BufferGeometry(), m.lips, false);
    this.mouthGap = mesh(new THREE.CircleGeometry(1, 24), m.mouth, false);
    H.add(this.upperLip, this.lowerLip, this.mouthGap);
  }

  setPose(pose: Pose3D) {
    this.pivot.position.set(HeadRig.PIVOT.x + pose.head.dx, HeadRig.PIVOT.y - pose.head.dy, HeadRig.PIVOT.z);
    this.pivot.rotation.set(0, 0, (-pose.head.rot * Math.PI) / 180);
    const f = faceParams(pose);
    const key = Object.values(f)
      .map((v) => v.toFixed(3))
      .join(",");
    if (key === this.lastFace) return;
    this.lastFace = key;
    this.applyFace(f);
  }

  private applyFace(f: FaceParams) {
    // brows follow the forehead; inner ends lift or draw down
    const by = 15.5 + f.browLift * 0.75;
    for (const [brow, sx] of [
      [this.browR, -1],
      [this.browL, 1],
    ] as const) {
      const x = sx * 14.5;
      brow.position.set(x, by, faceZ(x, by) + 0.8);
      brow.rotation.set(-0.15, sx * 0.38, (-sx * f.browInner * Math.PI) / 180);
    }
    // lids: 1 = relaxed, 0 = closed
    const lidAngle = ((90 - 118 * f.lid) * Math.PI) / 180;
    this.lidR.rotation.x = lidAngle;
    this.lidL.rotation.x = lidAngle;

    // lips follow the face surface
    const w = 11.5 * f.mouthWidth;
    const yc = -27;
    const corner = yc + f.smile * 2.6;
    const open = f.mouthOpen * 6;
    const pt = (x: number, y: number, lift = 0.9) => new THREE.Vector3(x, y, faceZ(x, y) + lift);
    const upper = new THREE.CatmullRomCurve3([pt(-w, corner, 0.2), pt(-w * 0.5, yc + 1.1 + open * 0.15), pt(0, yc + 0.7 + open * 0.2), pt(w * 0.5, yc + 1.1 + open * 0.15), pt(w, corner, 0.2)]);
    const lowY = yc - 2.6 - open - Math.max(0, f.smile) * 0.8;
    const lower = new THREE.CatmullRomCurve3([pt(-w, corner, 0.2), pt(-w * 0.5, lowY + 0.6), pt(0, lowY), pt(w * 0.5, lowY + 0.6), pt(w, corner, 0.2)]);
    this.upperLip.geometry.dispose();
    this.lowerLip.geometry.dispose();
    this.upperLip.geometry = new THREE.TubeGeometry(upper, 32, 1.35, 10, false);
    this.lowerLip.geometry = new THREE.TubeGeometry(lower, 32, 1.7, 10, false);
    this.mouthGap.visible = f.mouthOpen > 0.04;
    this.mouthGap.position.set(0, (yc + lowY) / 2, faceZ(0, yc) - 0.2);
    this.mouthGap.scale.set(w * 0.82, Math.max(0.5, open * 0.55 + 1), 1);
  }
}

// ---- Scene ----------------------------------------------------------------------

export class SignerScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 480 / 420, 10, 6000);
  private controls: OrbitControls;
  private root = new THREE.Group(); // mirrored for a left-dominant signer
  private body = new THREE.Group();
  private neck: THREE.Mesh[] = [];
  private headRig: HeadRig;
  private hands: Record<"right" | "left", HandRig>;
  private arms: Record<"right" | "left", ArmRig>;
  private trailAll: THREE.Mesh | null = null;
  private trailDone: THREE.Mesh | null = null;
  private mats: Mats;
  private raf = 0;
  private dirty = true;
  private tween: { from: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }; to: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }; t0: number; ms: number } | null = null;
  private preset: CameraPreset = "front";
  private view: Pose3D["view"] = "avatar";

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.mats = materials();

    // lighting: soft key from the front left, cool fill, rim from behind
    this.scene.add(new THREE.HemisphereLight(0xf3f6ff, 0x5b4a40, 1.15));
    const key = new THREE.DirectionalLight(0xfff0de, 2.3);
    key.position.set(-240, 540, 640);
    key.target.position.set(0, 200, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 200, far: 1600 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.9;
    key.shadow.radius = 3;
    const fill = new THREE.DirectionalLight(0xdbe6ff, 0.75);
    fill.position.set(420, 260, 380);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9);
    rim.position.set(60, 420, -520);
    this.scene.add(key, key.target, fill, rim);

    // a faint backdrop catches the signer's shadow (depth cue)
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1600), new THREE.ShadowMaterial({ opacity: 0.1 }));
    backdrop.position.set(0, 300, -80);
    backdrop.receiveShadow = true;
    this.scene.add(backdrop);

    this.scene.add(this.root);
    this.root.add(this.body);
    this.buildBody();
    this.headRig = new HeadRig(this.mats);
    this.body.add(this.headRig.pivot);
    this.arms = { right: new ArmRig("right", this.mats), left: new ArmRig("left", this.mats) };
    this.body.add(this.arms.right.group, this.arms.left.group);
    this.hands = { right: new HandRig("right", this.mats), left: new HandRig("left", this.mats) };
    this.root.add(this.hands.right.root, this.hands.left.root);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.enablePan = false;
    // wheel and pinch zoom would trap page scrolling; zoom has its own buttons
    this.controls.enableZoom = false;
    this.controls.minDistance = 160;
    this.controls.maxDistance = 1500;
    // OrbitControls sets touch-action:none, which would trap page scrolling on
    // phones; keep vertical swipes for the page, horizontal drags turn the signer
    canvas.style.touchAction = "pan-y";
    this.controls.addEventListener("start", () => (this.tween = null));
    this.controls.addEventListener("change", () => this.invalidate());
    this.applyPreset("front", false);
  }

  private buildBody() {
    const m = this.mats;
    const torso = mesh(loftGeo(TORSO_PROFILE), m.shirt);
    this.body.add(torso);
    // rounded shoulders
    for (const s of [SHOULDERS.right, SHOULDERS.left]) {
      const delt = mesh(new THREE.SphereGeometry(19, 28, 20), m.shirt);
      delt.position.set(s.x * 1.08, s.y - 1, s.z);
      delt.scale.set(1, 0.95, 1.05);
      this.body.add(delt);
    }
    const neck = mesh(new THREE.CylinderGeometry(NECK.r, NECK.r * 1.08, NECK.y1 - NECK.y0, 28), m.skin);
    neck.position.set(0, (NECK.y0 + NECK.y1) / 2, NECK.z);
    const collar = mesh(new THREE.TorusGeometry(NECK.r + 2.5, 3.2, 12, 36), m.collar);
    collar.position.set(0, 234, NECK.z + 1);
    collar.rotation.x = Math.PI / 2 - 0.18;
    collar.scale.set(1.15, 1, 1);
    this.neck = [neck, collar];
    this.body.add(neck, collar);
  }

  /** Apply a resolved pose (called every frame while playing). */
  setPose(pose: Pose3D) {
    const avatar = pose.view === "avatar";
    if (pose.view !== this.view) {
      this.view = pose.view;
      this.body.visible = avatar;
      this.hands.left.root.visible = avatar;
      this.hands.right.sleeve.visible = !avatar;
      this.applyPreset(this.preset, false);
    }
    this.hands.right.setPose(pose.right);
    if (avatar) {
      this.arms.right.setPose(new THREE.Vector3(pose.right.x, pose.right.y, pose.right.z));
      if (pose.left) {
        this.hands.left.setPose(pose.left);
        this.arms.left.setPose(new THREE.Vector3(pose.left.x, pose.left.y, pose.left.z));
      }
      this.headRig.setPose(pose);
    }
    this.invalidate();
  }

  /** Motion path of the dominant hand for the current clip (null hides it). */
  setTrail(points: THREE.Vector3[] | null, progress: number) {
    if (!points || points.length < 2) {
      if (this.trailAll) this.trailAll.visible = false;
      if (this.trailDone) this.trailDone.visible = false;
      this.invalidate();
      return;
    }
    if (!this.trailAll || this.trailAll.userData.points !== points) {
      this.trailAll?.geometry.dispose();
      this.trailDone?.geometry.dispose();
      if (this.trailAll) this.root.remove(this.trailAll);
      if (this.trailDone) this.root.remove(this.trailDone);
      const curve = new THREE.CatmullRomCurve3(points);
      const n = Math.max(16, points.length * 2);
      this.trailAll = new THREE.Mesh(new THREE.TubeGeometry(curve, n, 1.3, 6, false), this.mats.trail);
      this.trailDone = new THREE.Mesh(new THREE.TubeGeometry(curve, n, 1.6, 6, false), this.mats.trailDone);
      this.trailAll.userData.points = points;
      this.trailDone.userData.segments = n;
      this.root.add(this.trailAll, this.trailDone);
    }
    this.trailAll.visible = true;
    this.trailDone!.visible = true;
    const per = 6 * 6; // indices per tubular segment (radial segments x 6)
    this.trailDone!.geometry.setDrawRange(0, Math.round(this.trailDone!.userData.segments * Math.min(1, Math.max(0, progress))) * per);
    this.invalidate();
  }

  /** Move the camera toward (factor < 1) or away from (factor > 1) what it looks at. */
  zoom(factor: number) {
    this.tween = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length() * factor));
    this.camera.position.copy(this.controls.target).add(offset.setLength(len));
    this.controls.update();
    this.invalidate();
  }

  setMirrored(mirrored: boolean) {
    this.root.scale.x = mirrored ? -1 : 1;
    this.invalidate();
  }

  setPreset(preset: CameraPreset, animate = true) {
    this.preset = preset;
    this.applyPreset(preset, animate);
  }

  private applyPreset(preset: CameraPreset, animate: boolean) {
    let p = PRESETS[preset];
    if (this.view === "closeup") {
      // close-up hand: same viewing angles, aimed at the hand, no body to look out from
      const base = preset === "signer" ? PRESETS.front : p;
      const offset = base.pos.clone().sub(base.target).setLength(preset === "signer" ? 760 : 820);
      p = { pos: CLOSEUP_TARGET.clone().add(offset), target: CLOSEUP_TARGET, fov: 28 };
    }
    // the first-person view looks out from inside the head
    const firstPerson = preset === "signer" && this.view === "avatar";
    this.headRig.pivot.visible = !firstPerson;
    for (const n of this.neck) n.visible = !firstPerson;
    const to = { pos: p.pos.clone(), target: p.target.clone(), fov: p.fov };
    if (!animate) {
      this.tween = null;
      this.camera.position.copy(to.pos);
      this.controls.target.copy(to.target);
      this.camera.fov = to.fov;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    } else {
      this.tween = { from: { pos: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.camera.fov }, to, t0: performance.now(), ms: 550 };
    }
    this.invalidate();
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  /** Request a frame; frames are only drawn when something changed. */
  invalidate() {
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    let more = false;
    if (this.tween) {
      const { from, to, t0, ms } = this.tween;
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(from.pos, to.pos, e);
      this.controls.target.lerpVectors(from.target, to.target, e);
      this.camera.fov = from.fov + (to.fov - from.fov) * e;
      this.camera.updateProjectionMatrix();
      if (k >= 1) this.tween = null;
      this.dirty = true;
      more = !!this.tween;
    }
    if (this.controls.update()) {
      this.dirty = true;
      more = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
    if (more) this.raf = requestAnimationFrame(this.frame);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    Object.values(this.mats).forEach((m) => m.dispose());
    this.renderer.dispose();
  }
}

/** True if this browser can create a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
