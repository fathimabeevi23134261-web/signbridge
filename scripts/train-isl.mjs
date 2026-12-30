// Trains the ISL fingerspelling/number classifier (A–Z, 1–9) from a CSV of
// MediaPipe hand keypoints, with no dependencies (plain JavaScript MLP + Adam).
//
//   node scripts/train-isl.mjs <keypoint.csv> [--epochs 40] [--out public/models/isl-mlp.json]
//
// CSV rows: label, then 42 numbers = 21 landmarks (x, y) relative to the wrist,
// from horizontally flipped images, divided by the largest absolute value.
// This is the format of keypoint.csv in github.com/Anvesha3116/Python_project
// (built from the Kaggle "Indian Sign Language (ISL)" image dataset).
// `islFeatures()` in src/features/recognition/isl-model.ts produces the same
// representation from live camera landmarks.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const csvPath = args.find((a) => !a.startsWith("--"));
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
if (!csvPath) {
  console.error("usage: node scripts/train-isl.mjs <keypoint.csv> [--epochs 40] [--out path]");
  process.exit(1);
}
const EPOCHS = Number(opt("epochs", 40));
const OUT = resolve(opt("out", "public/models/isl-mlp.json"));
const HIDDEN = [128, 64];
const BATCH = 64;
const LR = 0.002;
const VAL_SHARE = 0.15;
const SEED = 1234;

// ---- deterministic RNG -----------------------------------------------------------
let rngState = SEED;
const rand = () => {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  return ((rngState >>> 0) % 1e9) / 1e9;
};
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

// ---- load ------------------------------------------------------------------------
const rows = readFileSync(csvPath, "utf8").split(/\r?\n/).filter(Boolean);
const labels = [];
const data = [];
for (const line of rows) {
  const parts = line.split(",");
  if (parts.length !== 43) continue;
  const v = parts.slice(1).map(Number);
  if (v.some((x) => !Number.isFinite(x))) continue;
  labels.push(parts[0]);
  data.push(Float32Array.from(v));
}
const classes = [...new Set(labels)].sort((a, b) => {
  const na = /^\d$/.test(a);
  const nb = /^\d$/.test(b);
  return na === nb ? a.localeCompare(b) : na ? 1 : -1;
});
const y = labels.map((l) => classes.indexOf(l));
console.log(`loaded ${data.length} rows, ${classes.length} classes: ${classes.join(" ")}`);

// ---- stratified split ------------------------------------------------------------
const byClass = classes.map(() => []);
y.forEach((c, i) => byClass[c].push(i));
const train = [];
const val = [];
for (const idx of byClass) {
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const nVal = Math.round(idx.length * VAL_SHARE);
  val.push(...idx.slice(0, nVal));
  train.push(...idx.slice(nVal));
}
// balance classes: sample weights inversely proportional to class frequency
const classCount = classes.map((_, c) => byClass[c].length);
const maxCount = Math.max(...classCount);

// ---- augmentation (in the normalised keypoint space) -------------------------------
function normalise(v) {
  let m = 0;
  for (const x of v) m = Math.max(m, Math.abs(x));
  if (m > 0) for (let i = 0; i < v.length; i++) v[i] /= m;
  return v;
}
function augment(src) {
  const v = new Float32Array(42);
  const ang = (gauss() * 12 * Math.PI) / 180; // in-plane tilt
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const sx = 1 + gauss() * 0.08; // camera aspect / foreshortening
  const mirror = rand() < 0.5 ? -1 : 1; // either hand
  for (let i = 0; i < 21; i++) {
    const x = src[2 * i] * sx * mirror;
    const yy = src[2 * i + 1];
    v[2 * i] = x * c - yy * s + (i ? gauss() * 0.015 : 0);
    v[2 * i + 1] = x * s + yy * c + (i ? gauss() * 0.015 : 0);
  }
  return normalise(v);
}

// ---- model -----------------------------------------------------------------------
const sizes = [42, ...HIDDEN, classes.length];
const layers = [];
for (let l = 0; l < sizes.length - 1; l++) {
  const nIn = sizes[l];
  const nOut = sizes[l + 1];
  const W = new Float32Array(nIn * nOut);
  const std = Math.sqrt(2 / nIn);
  for (let i = 0; i < W.length; i++) W[i] = gauss() * std;
  layers.push({ nIn, nOut, W, b: new Float32Array(nOut), mW: new Float32Array(W.length), vW: new Float32Array(W.length), mb: new Float32Array(nOut), vb: new Float32Array(nOut), gW: new Float32Array(W.length), gb: new Float32Array(nOut) });
}

function forward(x, keep) {
  const acts = [x];
  let a = x;
  layers.forEach((L, li) => {
    const z = new Float32Array(L.nOut);
    for (let o = 0; o < L.nOut; o++) {
      let sum = L.b[o];
      const row = o * L.nIn;
      for (let i = 0; i < L.nIn; i++) sum += L.W[row + i] * a[i];
      z[o] = sum;
    }
    if (li < layers.length - 1) for (let o = 0; o < z.length; o++) z[o] = z[o] > 0 ? z[o] : 0.01 * z[o];
    a = z;
    if (keep) acts.push(z);
  });
  // softmax
  let mx = -Infinity;
  for (const v of a) mx = Math.max(mx, v);
  let sum = 0;
  const p = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) sum += p[i] = Math.exp(a[i] - mx);
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return { p, acts };
}

function backward(acts, p, target, weight) {
  let delta = Float32Array.from(p);
  delta[target] -= 1;
  for (let i = 0; i < delta.length; i++) delta[i] *= weight;
  for (let li = layers.length - 1; li >= 0; li--) {
    const L = layers[li];
    const aIn = acts[li];
    const next = new Float32Array(L.nIn);
    for (let o = 0; o < L.nOut; o++) {
      const d = delta[o];
      if (d === 0) continue;
      L.gb[o] += d;
      const row = o * L.nIn;
      for (let i = 0; i < L.nIn; i++) {
        L.gW[row + i] += d * aIn[i];
        next[i] += d * L.W[row + i];
      }
    }
    if (li > 0) for (let i = 0; i < next.length; i++) next[i] *= aIn[i] > 0 ? 1 : 0.01;
    delta = next;
  }
}

let step = 0;
function adam(lr) {
  step++;
  const b1 = 0.9;
  const b2 = 0.999;
  const c1 = 1 - b1 ** step;
  const c2 = 1 - b2 ** step;
  for (const L of layers) {
    for (const [P, G, M, V] of [
      [L.W, L.gW, L.mW, L.vW],
      [L.b, L.gb, L.mb, L.vb],
    ]) {
      for (let i = 0; i < P.length; i++) {
        const g = G[i] / BATCH + (P === L.W ? 1e-4 * P[i] : 0);
        M[i] = b1 * M[i] + (1 - b1) * g;
        V[i] = b2 * V[i] + (1 - b2) * g * g;
        P[i] -= (lr * (M[i] / c1)) / (Math.sqrt(V[i] / c2) + 1e-8);
        G[i] = 0;
      }
    }
  }
}

function evaluate(idx, aug) {
  let ok = 0;
  const confusion = classes.map(() => new Array(classes.length).fill(0));
  for (const i of idx) {
    const { p } = forward(aug ? augment(data[i]) : data[i], false);
    let best = 0;
    for (let k = 1; k < p.length; k++) if (p[k] > p[best]) best = k;
    confusion[y[i]][best]++;
    if (best === y[i]) ok++;
  }
  return { acc: ok / idx.length, confusion };
}

// ---- train -----------------------------------------------------------------------
const t0 = Date.now();
for (let epoch = 1; epoch <= EPOCHS; epoch++) {
  for (let i = train.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [train[i], train[j]] = [train[j], train[i]];
  }
  const lr = LR * 0.5 * (1 + Math.cos((Math.PI * (epoch - 1)) / EPOCHS)); // cosine decay
  let loss = 0;
  for (let b = 0; b < train.length; b += BATCH) {
    const end = Math.min(train.length, b + BATCH);
    for (let k = b; k < end; k++) {
      const i = train[k];
      const { p, acts } = forward(augment(data[i]), true);
      const w = Math.sqrt(maxCount / classCount[y[i]]);
      loss -= Math.log(p[y[i]] + 1e-9);
      backward(acts, p, y[i], w);
    }
    adam(lr);
  }
  if (epoch % 5 === 0 || epoch === 1 || epoch === EPOCHS) {
    const v = evaluate(val, false);
    const va = evaluate(val, true);
    console.log(`epoch ${epoch}/${EPOCHS}  loss ${(loss / train.length).toFixed(4)}  val ${(v.acc * 100).toFixed(2)}%  val(augmented) ${(va.acc * 100).toFixed(2)}%  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
}

// ---- report ----------------------------------------------------------------------
const final = evaluate(val, false);
const finalAug = evaluate(val, true);
const perClass = classes.map((c, k) => {
  const row = final.confusion[k];
  const total = row.reduce((s, n) => s + n, 0);
  const worst = row.map((n, j) => ({ j, n })).filter((e) => e.j !== k && e.n > 0).sort((a, b) => b.n - a.n)[0];
  return { label: c, recall: row[k] / total, n: total, confusedWith: worst ? classes[worst.j] : null };
});
console.log("\nper-class recall (held-out):");
console.log(perClass.map((c) => `${c.label} ${(c.recall * 100).toFixed(1)}%${c.recall < 0.97 && c.confusedWith ? ` (→${c.confusedWith})` : ""}`).join("  "));

const round = (arr) => Array.from(arr, (v) => Math.round(v * 1e5) / 1e5);
const model = {
  format: "signbridge-isl-mlp-v1",
  source: "keypoint.csv from github.com/Anvesha3116/Python_project (Kaggle: prathumarikeri/indian-sign-language-isl)",
  input: "21 hand landmarks (x,y) relative to wrist, mirrored, divided by max |value| (42 numbers)",
  trainedAt: new Date().toISOString(),
  samples: { train: train.length, validation: val.length },
  validationAccuracy: Math.round(final.acc * 10000) / 10000,
  validationAccuracyAugmented: Math.round(finalAug.acc * 10000) / 10000,
  perClassRecall: Object.fromEntries(perClass.map((c) => [c.label, Math.round(c.recall * 1000) / 1000])),
  classes,
  activation: "leaky_relu_0.01",
  layers: layers.map((L) => ({ in: L.nIn, out: L.nOut, W: round(L.W), b: round(L.b) })),
};
writeFileSync(OUT, JSON.stringify(model));
console.log(`\nsaved ${OUT}  (validation ${(final.acc * 100).toFixed(2)}%, augmented ${(finalAug.acc * 100).toFixed(2)}%)`);
