// Makes public/avatar/hero.glb, the signer, from the compressed copy of Canino3d's
// "Free Stylized Cartoon Girl" (CC BY 4.0, see public/avatar/README.md): natural skin,
// brows, lips and eyes, finer lashes, a full-length top and face shapes for expressions.
//
//   GLTF_DIR=<folder> node scripts/build-hero.mjs <original hero.glb> [output.glb]
//
// GLTF_DIR is any folder with @gltf-transform/core, extensions, functions (v4) and meshoptimizer
// installed; they are not needed to run the app. The original is hero.glb in git commit 9cdfd84.
//
// All shapes below are in stage units (see HeroRig.ts): x to the viewer's right, y up, eyes at y 271.

import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as THREE from "three";

const root = resolve(import.meta.dirname, "..");
const tools = createRequire(resolve(process.env.GLTF_DIR ?? root, "package.json"));
const load = (name) => import(pathToFileURL(tools.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { meshopt, prune, dedup } = await load("@gltf-transform/functions");
const { MeshoptDecoder, MeshoptEncoder } = await load("meshoptimizer");
const sharp = createRequire(resolve(root, "package.json"))("sharp");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(resolve(process.argv[2]));
const OUT = resolve(process.argv[3] ?? resolve(root, "public/avatar/hero.glb"));
const nodes = doc.getRoot().listNodes();

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** 0 at a, 1 at b (a may be the larger). */
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bump = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
const curve = (pts) => (x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
  return pts.at(-1)[1];
};

// ---- rest pose in stage units (the same fit as HeroRig) --------------------------------
const world = (n) => new THREE.Matrix4().fromArray(n.getWorldMatrix());
const bone = (name) => new THREE.Vector3().setFromMatrixPosition(world(nodes.find((n) => new RegExp(`^CC_Base_${name}_0*\\d+$`).test(n.getName()))));
const [r, l, e, w] = ["R_Upperarm", "L_Upperarm", "R_Forearm", "R_Hand"].map(bone);
const K = (92 + 90) / (r.distanceTo(e) + e.distanceTo(w));
const FIT = new THREE.Matrix4().makeTranslation((-(r.x + l.x) / 2) * K, 198 - r.y * K, (-(r.z + l.z) / 2) * K).multiply(new THREE.Matrix4().makeScale(K, K, K));

/** A mesh with float positions, their place on the stage, and the way back. */
function open(node) {
  const prim = node.getMesh().listPrimitives()[0];
  const skin = node.getSkin();
  const joints = skin.listJoints();
  const ibm = skin.getInverseBindMatrices();
  const mats = joints.map((j, i) => FIT.clone().multiply(world(j)).multiply(new THREE.Matrix4().fromArray(ibm.getElement(i, []))));
  const [pos, ji, we, uv, nor] = ["POSITION", "JOINTS_0", "WEIGHTS_0", "TEXCOORD_0", "NORMAL"].map((s) => prim.getAttribute(s));
  const n = pos.getCount();
  const jaw = joints.findIndex((j) => /_JawRoot_/.test(j.getName()));
  const m = { node, prim, n, uv, P: [], N: [], back: [], jaw: new Float32Array(n), local: new Float32Array(n * 3) };
  for (let i = 0; i < n; i++) {
    const a = pos.getElement(i, []);
    m.local.set(a, i * 3);
    const J = ji.getElement(i, []);
    const W = we.getElement(i, []);
    const M = new THREE.Matrix4().set(...Array(16).fill(0));
    const sum = W.reduce((s, v) => s + v, 0);
    J.forEach((j, k) => {
      if (j === jaw) m.jaw[i] += W[k] / sum;
      for (let q = 0; q < 16; q++) M.elements[q] += (mats[j].elements[q] * W[k]) / sum;
    });
    m.P.push(new THREE.Vector3(...a).applyMatrix4(M));
    const lin = new THREE.Matrix3().setFromMatrix4(M);
    m.back.push(lin.clone().invert());
    m.N.push(new THREE.Vector3(...nor.getElement(i, [])).applyMatrix3(lin).normalize());
  }
  return m;
}
const byMaterial = (name, k = 0) => nodes.filter((n) => n.getMesh()?.listPrimitives()[0].getMaterial()?.getName() === name)[k];
const buffer = doc.getRoot().listBuffers()[0];
const vec3 = (array) => doc.createAccessor().setType("VEC3").setArray(array).setBuffer(buffer);

/** Move the vertices by fn(point, index) -> [dx, dy, dz], and add face shapes. */
function reshape(m, fn, shapes = null) {
  const q = new THREE.Vector3();
  const local = Float32Array.from(m.local);
  const at = m.P.map((p, i) => {
    q.set(...fn(p, i));
    const d = q.clone().applyMatrix3(m.back[i]);
    local[i * 3] += d.x; local[i * 3 + 1] += d.y; local[i * 3 + 2] += d.z;
    return p.clone().add(q);
  });
  m.prim.setAttribute("POSITION", vec3(local));
  m.at = at;
  if (!shapes) return;
  for (const [name, shape] of Object.entries(shapes)) {
    const arr = new Float32Array(m.n * 3);
    let used = false;
    m.P.forEach((p, i) => {
      const d = shape(p, i, at[i]);
      if (!d || Math.hypot(...d) < 0.02) return;
      used = true;
      q.set(...d).applyMatrix3(m.back[i]);
      arr.set([q.x, q.y, q.z], i * 3);
    });
    if (!used) continue;
    (m.shapes ??= []).push(name);
    m.prim.addTarget(doc.createPrimitiveTarget(name).setAttribute("POSITION", vec3(arr)));
  }
  m.node.getMesh().setExtras({ targetNames: m.shapes ?? [] }).setWeights((m.shapes ?? []).map(() => 0));
}

/** Normals of the moved shape, for a mesh whose shading no longer fits. */
function smoothNormals(m) {
  const I = m.prim.getIndices().getArray();
  const sums = new Map(), key = (p) => [p.x, p.y, p.z].map((v) => Math.round(v * 20)).join();
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [m.at[I[t]], m.at[I[t + 1]], m.at[I[t + 2]]];
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    for (const p of [a, b, c]) { const k = key(p); sums.set(k, (sums.get(k) ?? new THREE.Vector3()).add(n)); }
  }
  const out = new Float32Array(m.n * 3);
  m.at.forEach((p, i) => { const n = (sums.get(key(p)) ?? m.N[i]).clone().applyMatrix3(m.back[i]).normalize(); if (!n.lengthSq()) n.set(0, 1, 0); out.set([n.x, n.y, n.z], i * 3); });
  return out;
}

// ---- face shape ---------------------------------------------------------------------------
const upperLid = curve([[7.3, 267.3], [9, 270.3], [11, 272.4], [13, 273.2], [16, 273.2], [19, 272.6], [21.5, 271.2], [24, 270.8]]);
const lowerLid = curve([[7.3, 267], [9, 267], [13, 266.8], [17, 267.2], [20, 268.6], [22, 270.5], [24, 270.6]]);
const EYE = { x: 12.9, y: 270.7, z: 28, r: 8.6 };

/** Small changes to the bones of the face: finer nose and jaw, fuller lips, higher cheekbones. */
function sculpt(p, jaw) {
  const s = Math.sign(p.x);
  const x = Math.abs(p.x);
  if (p.z < 2 || p.y < 226) return [0, 0, 0];
  const front = smooth(2, 16, p.z);
  let dx = 0, dy = 0, dz = 0;
  // sides of the nose and its tip
  dx -= s * 1.15 * bump(x, p.y, 6, 254.5, 2.6, 3.4) * smooth(1, 4, x);
  dy += 0.9 * bump(x, p.y, 0, 253, 5, 2.6);
  dx -= s * 0.5 * bump(x, p.y, 3.5, 262, 2, 5);
  // jaw line and chin
  dx -= s * 2 * bump(x, p.y, 25, 243, 9, 9) * front;
  dx -= s * 0.8 * bump(x, p.y, 12, 234, 6, 5) * front;
  // cheekbones
  dz += 0.9 * bump(x, p.y, 19, 260, 6, 4) * front;
  // lips
  if (x < 13) {
    const lip = jaw > 0.5 ? bump(x, p.y, 0, 242, 8, 1.8) : bump(x, p.y, 0, 246, 8, 1.4);
    dz += 0.75 * lip;
    dy += (jaw > 0.5 ? -0.25 : 0.4) * lip;
  }
  return [dx, dy, dz];
}

/** 1 on the edge of the upper lid, falling to 0 at the brow bone; negative side = lower lid. */
function lidPart(p, rigid) {
  const x = Math.abs(p.x);
  if (x < 5.5 || x > (rigid ? 28 : 25) || p.z < 18) return { up: 0, low: 0 };
  const side = smooth(5.5, 8, x) * (rigid ? 1 : 1 - smooth(21.5, 25, x));
  const top = upperLid(x), bottom = lowerLid(x), middle = (top + bottom) / 2;
  if (p.y > middle) return { up: side * (rigid ? 1 : 1 - smooth(0, 7, p.y - top)), low: 0 };
  return { up: 0, low: side * (rigid ? 1 : 1 - smooth(0, 5, bottom - p.y)) };
}
/** Slide a point of the lid over the eyeball: it keeps its distance to the middle of the eye. */
function slide(p, dy, at, k) {
  const X = Math.abs(at.x) - EYE.x, Y = at.y - EYE.y, Z = at.z - EYE.z;
  const R = Math.max(EYE.r + 0.5, Math.hypot(X, Y, Z)), h = R * R - X * X - (Y + dy) ** 2;
  return [0, dy, h > 0 ? (EYE.z + Math.sqrt(h) - at.z) * k : 0];
}
const lids = (rigid) => ({
  blink: (p, i, at) => {
    const { up, low } = lidPart(p, rigid);
    if (!up && !low) return null;
    const gap = Math.max(0, upperLid(Math.abs(p.x)) - lowerLid(Math.abs(p.x)));
    const [dx, dy, dz] = slide(p, up ? -up * gap * 0.93 : low * gap * 0.07, at, up || low);
    return [dx, dy, dz + (rigid ? 0.5 * up : 0)];
  },
  wide: (p) => { const { up, low } = lidPart(p, rigid); return [0, up * 1.3 - low * 0.35, 0]; },
  squint: (p) => { const { up, low } = lidPart(p, rigid); return [0, low * 1.3 - up * 0.6, low * 0.3]; },
});
const above = (p) => smooth(273.8, 278, p.y) * smooth(4, 16, p.z);
const corner = (p) => bump(Math.abs(p.x), p.y, 11.5, 245.8, 5.5, 4.5);
const sgn = (p) => Math.sign(p.x);
const shapes = (jaw) => ({
  browInnerUp: (p) => { const k = above(p) * bump(Math.abs(p.x), p.y, 7, 281, 6.5, 6); return [0, 3.4 * k, 0.3 * k]; },
  browOuterUp: (p) => { const k = above(p) * bump(Math.abs(p.x), p.y, 20, 281, 8, 6); return [0, 3 * k, 0]; },
  browDown: (p) => { const k = above(p) * bump(Math.abs(p.x), p.y, 10, 281, 10, 5.5); return [-sgn(p) * 0.9 * k * smooth(1, 5, Math.abs(p.x)), -2.8 * k, 0.6 * k]; },
  ...lids(false),
  smile: (p) => { const k = corner(p) * smooth(8, 20, p.z), c = bump(Math.abs(p.x), p.y, 17, 255, 6, 5); return [sgn(p) * 2 * k, 2 * k + c, 0.9 * c - 0.7 * k]; },
  frown: (p) => { const k = corner(p) * smooth(8, 20, p.z); return [0, -2.6 * k, 0]; },
  stretch: (p) => { const k = corner(p) * smooth(8, 20, p.z); return [sgn(p) * 2.2 * k, 0, -0.4 * k]; },
  pucker: (p) => { const k = bump(Math.abs(p.x), p.y, 0, 244, 13, 5) * smooth(8, 20, p.z); return [-p.x * 0.3 * k, 0, 1.8 * k]; },
  upperUp: (p, i) => (jaw[i] < 0.5 ? [0, 1.5 * bump(Math.abs(p.x), p.y, 0, 245.8, 8, 2.6), 0] : null),
  lowerDown: (p, i) => (jaw[i] > 0.5 ? [0, -1.6 * bump(Math.abs(p.x), p.y, 0, 242.5, 8, 2.8), 0] : null),
});

const head = open(byMaterial("Std_Skin_Head"));
reshape(head, (p, i) => sculpt(p, head.jaw[i]), shapes(head.jaw));

// lashes: a fine line that follows the lid instead of a painted wing
const lashes = open(byMaterial("Std_Eyelash"));
const slim = (p) => {
  const x = Math.abs(p.x), edge = p.y > (upperLid(x) + lowerLid(x)) / 2 ? upperLid(x) : lowerLid(x);
  const up = p.y > (upperLid(x) + lowerLid(x)) / 2;
  const out = Math.max(0, x - 21.5);
  return [-Math.sign(p.x) * out * 0.55, (edge + (up ? 0.1 : -0.1) - p.y) * (up ? 0.5 : 0.72) + (up ? out * 0.12 : 0), 0];
};
reshape(lashes, slim, lids(true));
// nearly invisible, and they would poke through closed lids
for (const node of nodes.filter((n) => /^Std_(Tearline|Eye_Occlusion)/.test(n.getMesh()?.listPrimitives()[0].getMaterial()?.getName() ?? ""))) node.setMesh(null).setSkin(null);

// ---- top: the crop top becomes a full-length one -------------------------------------------
// the skin below it is drawn as the same cloth, slightly outside the body
const NAVY = [0.035, 0.05, 0.16, 1];
const cloth = byMaterial("lambert7").getMesh().listPrimitives()[0].getMaterial();
cloth.setName("Top").setBaseColorFactor(NAVY);
const torso = open(byMaterial("Std_Skin_Body"));
{
  // a loose fit: straight from the chest to the hip instead of following the waist
  const ZC = 8;
  const angle = (p) => Math.atan2(p.z - ZC, p.x), radius = (p) => Math.hypot(p.x, p.z - ZC);
  const ring = (y) => {
    const near = torso.P.filter((p) => Math.abs(p.y - y) < 7 && Math.abs(p.x) < 60);
    return (a) => {
      let sum = 0, total = 0;
      for (const p of near) { const d = Math.abs(Math.atan2(Math.sin(angle(p) - a), Math.cos(angle(p) - a))), w = Math.exp(-((d / 0.22) ** 2)); sum += w * radius(p); total += w; }
      return total > 1e-3 ? sum / total : 0;
    };
  };
  const chest = ring(116), hip = ring(58);
  reshape(torso, (p, i) => {
    const k = 2.2 * (1 - smooth(118, 132, p.y));
    const inside = smooth(50, 60, p.y) * (1 - smooth(112, 124, p.y));
    const a = angle(p), t = smooth(58, 116, p.y), R = hip(a) * (1 - t) + chest(a) * t;
    const f = inside * 0.85 * Math.max(0, R / radius(p) - 1);
    return [torso.N[i].x * k + p.x * f, 0, torso.N[i].z * k + (p.z - ZC) * f];
  });
  torso.prim.setAttribute("NORMAL", vec3(smoothNormals(torso)));
}
torso.prim.setMaterial(doc.createMaterial("TopLower").setDoubleSided(true).setBaseColorFactor(NAVY).setMetallicFactor(0).setRoughnessFactor(0.6));
const top = open(byMaterial("Top"));
{
  // the hem lies on the cloth below it instead of standing away from the body
  const rings = new Map();
  torso.at.forEach((p) => { const key = Math.round(p.y / 6); (rings.get(key) ?? rings.set(key, []).get(key)).push(p); });
  const c = (p) => Math.atan2(p.z - 8, p.x);
  reshape(top, (p) => {
    const k = 1 - smooth(114, 146, p.y);
    if (!k) return [0, 0, 0];
    const near = [-1, 0, 1].flatMap((d) => rings.get(Math.round(p.y / 6) + d) ?? []).sort((a, b) => Math.abs(c(a) - c(p)) - Math.abs(c(b) - c(p))).slice(0, 4);
    if (!near.length) return [0, 0, 0];
    const R = near.reduce((s, q) => s + Math.hypot(q.x, q.z - 8), 0) / near.length + 1.2, now = Math.hypot(p.x, p.z - 8);
    const f = now > R ? (R / now - 1) * k : 0;
    return [p.x * f, 0, (p.z - 8) * f];
  });
}

// ---- hair -----------------------------------------------------------------------------------
const hair = open(byMaterial("lambert10"));
// the front strand on the viewer's right ended in mid-air: lay it back along the side of the face
reshape(hair, (p) => {
  const k = smooth(300, 266, p.y) * smooth(12, 22, p.x) * (1 - smooth(38, 46, p.x)) * smooth(18, 30, p.z) * smooth(236, 250, p.y);
  return [10 * k, 0, -27 * k];
});
{
  // natural auburn; the colour is spread under the soft edges, which were black
  const tex = hair.prim.getMaterial().getBaseColorTexture();
  const { data, info } = await sharp(tex.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const N = info.width * info.height;
  const solid = Buffer.alloc(N * 4);
  for (let i = 0; i < N; i++) if (data[i * 4 + 3] > 200) data.copy(solid, i * 4, i * 4, i * 4 + 4);
  const spread = await sharp(solid, { raw: { width: info.width, height: info.height, channels: 4 } }).blur(6).raw().toBuffer();
  for (let i = 0; i < N; i++) {
    const o = i * 4, a = data[o + 3];
    if (a <= 200 && spread[o + 3]) for (let c = 0; c < 3; c++) data[o + c] = spread[o + c];
    const grey = 0.3 * data[o] + 0.59 * data[o + 1] + 0.11 * data[o + 2];
    [0.86, 0.9, 1.05].forEach((g, c) => (data[o + c] = clamp((grey + (data[o + c] - grey) * 0.68) * g, 0, 255)));
  }
  tex.setImage(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 88, alphaQuality: 95, exact: true }).toBuffer());
}

// ---- skin ------------------------------------------------------------------------------------
const TONE = [243, 187, 158]; // light and warm
const WAS = [247, 163, 133]; // the same places in the original textures
const raw = async (tex, size) => (await sharp(tex.getImage()).resize(size, size, { kernel: "cubic" }).removeAlpha().raw().toBuffer());

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** Make-up and brows, painted from the front: 32 px per unit, x -32..32, y 298..228. */
function paint() {
  const U = 32, X = (x) => ((x + 32) * U).toFixed(1), Y = (y) => ((298 - y) * U).toFixed(1);
  const path = (pts, close = false) => pts.map(([x, y], i) => `${i ? "L" : "M"}${X(x)} ${Y(y)}`).join("") + (close ? "Z" : "");
  const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const spot = (x, y, rx, ry, color, o, blur) => `<ellipse cx="${X(x)}" cy="${Y(y)}" rx="${rx * U}" ry="${ry * U}" fill="${color}" opacity="${o}" filter="url(#b${blur})"/>`;
  let s = "";
  for (const m of [-1, 1]) {
    s += spot(m * 19.5, 256.5, 6.5, 4, "#d9786c", 0.3, 90);
    s += spot(m * 20, 262, 5, 2, "#fbe3d3", 0.35, 60); // light on the cheekbone
    s += spot(m * 3.6, 262, 1.2, 7, "#b97f68", 0.22, 40); // sides of the nose
    s += spot(m * 13.5, 275.2, 8, 1.7, "#a8685a", 0.42, 30); // eyelid
    s += spot(m * 19.5, 273.8, 4, 1.8, "#7c463d", 0.38, 30);
    s += spot(m * 13.5, 264.6, 6, 0.8, "#c08672", 0.28, 25);
    const lidLine = range(8.6, 22.4, 24).map((x) => [m * x, upperLid(x) + 0.25]);
    s += `<path d="${path(lidLine)}" fill="none" stroke="#2c1a16" stroke-width="${0.55 * U}" opacity="0.75" filter="url(#b6)"/>`;
    const crease = range(8.5, 22.5, 24).map((x) => [m * x, upperLid(x) + 1.9 + 0.5 * Math.sin(((x - 8.5) / 14) * Math.PI)]);
    s += `<path d="${path(crease)}" fill="none" stroke="#8a5143" stroke-width="${0.5 * U}" opacity="0.4" filter="url(#b20)"/>`;
    // brow: a soft base and single hairs
    const mid = curve([[6.6, 278.9], [10, 280], [15, 281.2], [19, 281.6], [22, 280.8], [25.6, 278.9]]);
    const half = curve([[6.6, 0.6], [9.5, 1.15], [15, 1.05], [20, 0.75], [25.6, 0.12]]);
    const xs = range(6.8, 25.4, 30);
    s += `<path d="${path([...xs.map((x) => [m * x, mid(x) + half(x)]), ...xs.toReversed().map((x) => [m * x, mid(x) - half(x)])], true)}" fill="#6b3a26" opacity="0.5" filter="url(#b12)"/>`;
    for (let i = 0; i < 330; i++) {
      const x = 6.5 + 18.6 * rand(), t = (x - 6.5) / 18.6, v = 2 * rand() - 1;
      const y = mid(x) + half(x) * v * 0.95, len = 1.5 + 0.9 * rand();
      const a = (1.15 - 1.25 * t - 0.45 * v + 0.2 * (rand() - 0.5)); // up at the inner end, outward at the tail
      const ex = x + len * Math.cos(a), ey = y + len * Math.sin(a) * 0.62;
      s += `<path d="M${X(m * x)} ${Y(y)}Q${X(m * (x + ex) / 2)} ${Y((y + ey) / 2 + 0.14)} ${X(m * ex)} ${Y(ey)}" stroke="${rand() < 0.5 ? "#5a2f1f" : "#43231a"}" stroke-width="${(2.2 + 1.8 * rand()).toFixed(1)}" stroke-linecap="round" fill="none" opacity="${(0.45 + 0.35 * rand()).toFixed(2)}"/>`;
    }
  }
  s += spot(0, 260, 1, 8, "#fff0e4", 0.4, 40); // bridge of the nose
  s += spot(0, 254.6, 4, 1.8, "#d98672", 0.25, 40);
  s += spot(0, 236, 7, 2.6, "#d98672", 0.16, 60);
  s += spot(0, 239.2, 5, 0.7, "#a96f5c", 0.35, 25); // under the lower lip
  // lips
  const seam = curve([[0, 244], [4, 244.05], [7, 244.6], [11.2, 246]]);
  const upper = curve([[0, 246.35], [2.4, 246.95], [6, 246.7], [9, 246.5], [11.2, 246.1]]);
  const lower = curve([[0, 239.9], [3, 240.1], [6, 241.3], [9, 243.8], [11.2, 245.9]]);
  const lx = range(-11.2, 11.2, 60);
  const lips = path([...lx.map((x) => [x, upper(Math.abs(x))]), ...lx.toReversed().map((x) => [x, lower(Math.abs(x))])], true);
  s += `<path d="${lips}" fill="#c4615f" opacity="0.86" filter="url(#b12)"/>`;
  s += spot(0, 242, 4.6, 0.9, "#e79a92", 0.6, 20);
  s += `<path d="${path(lx.map((x) => [x, seam(Math.abs(x))]))}" fill="none" stroke="#7d2f34" stroke-width="${0.55 * U}" opacity="0.6" filter="url(#b12)"/>`;
  for (let i = 0; i < 90; i++) { // fine lines
    const x = 18 * rand() - 9, up = rand() < 0.4, a = seam(Math.abs(x)), b = up ? upper(Math.abs(x)) : lower(Math.abs(x));
    s += `<path d="M${X(x)} ${Y(a)}L${X(x * 1.03)} ${Y(a + (b - a) * 0.8)}" stroke="#9c4145" stroke-width="2" opacity="0.14"/>`;
  }
  const blurs = [6, 12, 20, 25, 30, 40, 60, 90].map((b) => `<filter id="b${b}" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${b * 0.8}"/></filter>`).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${64 * U}" height="${70 * U}"><defs>${blurs}</defs>${s}</svg>`);
}

{
  const S = 2048;
  const material = head.prim.getMaterial();
  const was = await raw(material.getBaseColorTexture(), S);
  const { data: over, info } = await sharp(paint()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(S * S * 3);
  for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = clamp(was[i * 3 + c] * (TONE[c] / WAS[c]), 0, 255);
  // soft unevenness of real skin
  const grid = (n) => { const g = Float32Array.from({ length: (n + 1) ** 2 }, () => rand() - 0.5); return (u, v) => { const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), a = smooth(0, 1, x - i), b = smooth(0, 1, y - j), q = (n + 1) * j + i; return (g[q] * (1 - a) + g[q + 1] * a) * (1 - b) + (g[q + n + 1] * (1 - a) + g[q + n + 2] * a) * b; }; };
  const [n1, n2, n3] = [grid(40), grid(170), grid(700)];
  const I = head.prim.getIndices().getArray();
  const uv = Array.from({ length: head.n }, (_, i) => head.uv.getElement(i, []));
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
    const [A, B, C] = [a, b, c].map((i) => [uv[i][0] * S, uv[i][1] * S]);
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    const cu = (A[0] + B[0] + C[0]) / 3 / S, cv = (A[1] + B[1] + C[1]) / 3 / S;
    if (!area || (cv < 0.17 && (cu < 0.24 || cu > 0.76))) continue; // inside of the mouth: as it was
    for (let y = Math.floor(Math.min(A[1], B[1], C[1])) - 1; y <= Math.max(A[1], B[1], C[1]) + 1; y++)
      for (let x = Math.floor(Math.min(A[0], B[0], C[0])) - 1; x <= Math.max(A[0], B[0], C[0]) + 1; x++) {
        if (x < 0 || y < 0 || x >= S || y >= S) continue;
        const px = x + 0.5, py = y + 0.5;
        const wb = ((px - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (py - A[1])) / area;
        const wc = ((B[0] - A[0]) * (py - A[1]) - (px - A[0]) * (B[1] - A[1])) / area;
        const wa = 1 - wb - wc;
        if (Math.min(wa, wb, wc) < -0.35 || (Math.min(wa, wb, wc) < -0.02 && Math.abs(area) > 60 && Math.min(wa, wb, wc) < -0.12)) continue;
        const X = wa * head.P[a].x + wb * head.P[b].x + wc * head.P[c].x;
        const Y = wa * head.P[a].y + wb * head.P[b].y + wc * head.P[c].y;
        const Z = wa * head.P[a].z + wb * head.P[b].z + wc * head.P[c].z;
        const o = (y * S + x) * 3;
        // new paint on the front of the face; ears, neck and scalp keep their shading
        const face = smooth(4, 14, Z) * smooth(230, 236, Y) * (1 - smooth(25, 29, Math.abs(X)));
        const lum = (was[o] + was[o + 1] + was[o + 2]) / 3;
        const deep = 1 - smooth(60, 110, lum); // nostrils and the inside of the lids
        const lidHole = Math.abs(X) > 6 && Math.abs(X) < 24 && Y > 264 && Y < 276;
        const u = x / S, v = y / S;
        const tint = 1 + 0.035 * n1(u, v) + 0.04 * n2(u, v) + 0.035 * n3(u, v);
        const ox = Math.round((X + 32) * 32), oy = Math.round((298 - Y) * 32);
        const inside = ox >= 0 && oy >= 0 && ox < info.width && oy < info.height;
        const q = (oy * info.width + ox) * 4;
        const alpha = inside ? (over[q + 3] / 255) * smooth(4, 12, Z) : 0;
        for (let k = 0; k < 3; k++) {
          const old = was[o + k] * (TONE[k] / WAS[k]);
          let col = old + (TONE[k] - old) * face * (deep && !lidHole ? 1 - deep : 1);
          if (deep && lidHole) col = col * (1 - deep) + [150, 88, 78][k] * deep;
          col = (col * (1 - alpha) + (inside ? over[q + k] : 0) * alpha) * (k ? tint : 1 + (tint - 1) * 0.6);
          out[o + k] = clamp(col, 0, 255);
        }
      }
  }
  material.getBaseColorTexture().setImage(await sharp(out, { raw: { width: S, height: S, channels: 3 } }).webp({ quality: 86 }).toBuffer()).setMimeType("image/webp");
  material.setRoughnessFactor(0.52);
}
for (const name of ["Std_Skin_Arm", "Std_Nails"]) {
  const tex = byMaterial(name).getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture();
  const px = await raw(tex, 1024);
  for (let i = 0; i < px.length; i += 3) for (let c = 0; c < 3; c++) {
    const v = px[i + c] * (TONE[c] / WAS[c]);
    px[i + c] = clamp(TONE[c] + (v - TONE[c]) * 0.62, 0, 255); // softer joints
  }
  tex.setImage(await sharp(px, { raw: { width: 1024, height: 1024, channels: 3 } }).webp({ quality: 84 }).toBuffer());
}

// ---- eyes: hazel, with a dark rim and a smaller pupil -------------------------------------------
{
  const S = 1024, R = 116, c = S / 2;
  let s = `<rect width="${S}" height="${S}" fill="#ece8e6"/><circle cx="${c}" cy="${c}" r="${R * 2.6}" fill="url(#white)"/>`;
  s += `<circle cx="${c}" cy="${c}" r="${R}" fill="url(#iris)"/>`;
  for (let i = 0; i < 420; i++) {
    const a = 2 * Math.PI * rand(), r0 = R * (0.55 + 0.1 * rand()), r1 = R * (0.62 + 0.34 * rand()), b = a + 0.05 * (rand() - 0.5);
    s += `<path d="M${c + r0 * Math.cos(a)} ${c + r0 * Math.sin(a)}L${c + r1 * Math.cos(b)} ${c + r1 * Math.sin(b)}" stroke="${["#b98650", "#7a4f2a", "#8f8a5a", "#40260f"][Math.floor(4 * rand())]}" stroke-width="${1 + 1.6 * rand()}" opacity="${0.2 + 0.35 * rand()}"/>`;
  }
  s += `<circle cx="${c}" cy="${c}" r="${R - 3}" fill="none" stroke="#24170f" stroke-width="11" opacity="0.72" filter="url(#f)"/><circle cx="${c}" cy="${c}" r="${R * 0.6}" fill="#080504" filter="url(#g)"/>`;
  s += `<ellipse cx="${c}" cy="${c - R * 0.9}" rx="${R * 1.5}" ry="${R * 0.5}" fill="#2a1a14" opacity="0.28" filter="url(#h)"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><radialGradient id="iris"><stop offset="0.5" stop-color="#7d4f26"/><stop offset="0.75" stop-color="#6b4f2c"/><stop offset="0.92" stop-color="#46371f"/><stop offset="1" stop-color="#20160d"/></radialGradient><radialGradient id="white"><stop offset="0.4" stop-color="#f3f0ee"/><stop offset="0.8" stop-color="#ece4e1"/><stop offset="1" stop-color="#e6d2cc"/></radialGradient><filter id="f"><feGaussianBlur stdDeviation="4"/></filter><filter id="g"><feGaussianBlur stdDeviation="2.5"/></filter><filter id="h" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter></defs>${s}</svg>`;
  byMaterial("Std_Eye_R").getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture().setImage(await sharp(Buffer.from(svg)).removeAlpha().webp({ quality: 88 }).toBuffer());
}

await doc.transform(dedup({ propertyTypes: ["Accessor", "Texture"] }), prune({ keepExtras: true, keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(OUT, doc);
console.log(`${OUT}: shapes ${head.shapes.join(", ")}; lashes ${lashes.shapes.join(", ")}`);
