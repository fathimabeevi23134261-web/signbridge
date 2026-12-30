// Trains the dynamic (moving) ISL sign classifier from hand-landmark sequences,
// with no dependencies (plain JavaScript MLP + Adam).
//
//   node scripts/train-dynamic.mjs [datasets/idsld-landmarks.json,datasets/include-landmarks.json] [--epochs 144] [--out public/models/isl-dynamic.json]
//   node scripts/train-dynamic.mjs --inspect          # segment statistics only
//
// Input: the output of scripts/extract-dynamic.mjs for IDSLD (8 signers) and
// INCLUDE (4 to 8 signer groups per word). WORDS are the classes; every other sign
// in the files is trained as "no sign", so other real movements are rejected
// instead of being read as a word.
// Each clip is cut into a sign segment with the same DynamicSegmenter the app
// uses on the live camera, so training and live input look alike. Features come
// from src/features/recognition/dynamic-model.ts (shared with the app).
//
// Accuracy is reported by 8-fold cross-validation over signers. Fold k holds out
// IDSLD signer k and signer group k of every INCLUDE word. IDSLD signers are
// known, so those clips measure "a person the model has never seen". INCLUDE does
// not name its signers: the held-out recording session is new, but the same
// person may appear in another word's training clips. The shipped model is then
// trained on everything.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { DYN_INPUT, DYN_NONE, DYN_STEPS, DynamicSegmenter, dynamicFeatures, MAX_SEGMENT_MS, trimSegment } from "../src/features/recognition/dynamic-model.ts";
import { HandSpeed, handMotion } from "../src/features/recognition/isl-model.ts";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const flag = (name) => args.includes(`--${name}`);
const DATA = (args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "datasets/idsld-landmarks.json,datasets/include-landmarks.json").split(",").map((f) => resolve(root, f));
const OUT = resolve(root, opt("out", "public/models/isl-dynamic.json"));
const EPOCHS = Number(opt("epochs", 144));
const HOLDOUT = opt("holdout", null); // one fold number, for a single cross-validation fold
const MAX_SEGMENT = Number(opt("max-segment", MAX_SEGMENT_MS)); // experiments only: the app uses MAX_SEGMENT_MS
const EXCLUDE = opt("exclude", null); // leave this signer out of the saved model (for testing the app on an unseen signer)
const HIDDEN = opt("hidden", "128,64").split(",").map(Number);
const BATCH = 32;
const VARIANTS = 12; // different random variants made of every clip; epochs cycle through them
const LR = 0.0015;
const NONE_SHARE = 0.35; // "no sign" examples per sign example
const WORDS = opt("words", "Good Morning,Hello,Hug,Thank you,What_is_your_name,Wrong,Alright,Father,Hospital,House,How are you,Mother,School").split(",");
/** Class ids that differ from the folder name ("I" is already the letter I in the app). */
const RENAME = { I: "I_me" };
const LABELS = { I_me: "I" };
const THRESHOLD = Number(opt("threshold", 0.5)); // keep equal to DYN_MIN_CONFIDENCE in SignToText.tsx
const EARLY_THRESHOLD = 0.8; // keep equal to DYN_EARLY_CONFIDENCE in SignToText.tsx
const MARGIN = 0.2; // MIN_MARGIN in dynamic-model.ts
const SEED = Number(opt("seed", 7));

// ---- deterministic RNG -----------------------------------------------------------
let rngState = SEED;
const rand = () => {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  return ((rngState >>> 0) % 1e9) / 1e9;
};
// drawn from a table: noise on every key point is most of the training time otherwise
const GAUSS = Float32Array.from({ length: 65536 }, () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand()));
const gauss = () => GAUSS[Math.floor(rand() * 65536)];
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

// ---- load clips and cut sign segments ----------------------------------------------
const raw = { clips: DATA.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).clips.map((c) => ({ ...c, label: RENAME[c.label] ?? c.label }))) };
const toFrames = (clip) =>
  clip.frames.map((f) => ({
    t: f.t * 1000,
    aspect: clip.width / clip.height,
    hands: f.hands.map((h) => {
      const landmarks = [];
      for (let i = 0; i < 21; i++) landmarks.push({ x: h.p[3 * i], y: h.p[3 * i + 1] });
      return { landmarks, handedness: h.h };
    }),
  }));

/** Runs the live segmenter over a clip; returns every segment it would classify. */
function liveSegments(frames, early = () => false) {
  const seg = new DynamicSegmenter(MAX_SEGMENT);
  const out = [];
  const speed = new HandSpeed();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const dt = i ? (f.t - frames[i - 1].t) / 1000 : 1 / 15;
    const s = seg.push(f, speed.push(f.t, f.hands, f.aspect), dt);
    if (s) out.push(s);
    else {
      const e = seg.early(f.t);
      if (e && early(e)) {
        out.push(e);
        seg.reset();
      }
    }
  }
  // a clip that ends mid-movement: the hands leave the frame, as on the live camera
  for (const after of [66, 1000]) {
    const tail = seg.push({ t: frames.at(-1).t + after, hands: [], aspect: frames[0].aspect }, 0, 0.066);
    if (tail) out.push(tail);
  }
  return out;
}
const span = (s) => (s.length ? s.at(-1).t - s[0].t : 0);
const travelOf = (s) => {
  let d = 0;
  for (let i = 1; i < s.length; i++) d += handMotion(s[i - 1].hands, s[i].hands, s[i].aspect);
  return d;
};

const clips = [];
for (const c of raw.clips) {
  const frames = toFrames(c);
  const withHands = frames.filter((f) => f.hands.length).length;
  if (withHands < 6) continue;
  const segs = liveSegments(frames);
  // the sign is the segment with the most movement; if the segmenter found
  // nothing (sign made without a clear start), fall back to the trimmed clip
  const main = segs.length ? segs.reduce((a, b) => (travelOf(b) > travelOf(a) ? b : a)) : trimSegment(frames);
  clips.push({ label: WORDS.includes(c.label) ? c.label : DYN_NONE, sign: c.label, segs, signer: c.signer, file: c.file, frames, segment: main, fold: String(((Number(c.signer.replace(/\D/g, "")) - 1) % 8) + 1), source: c.signer.startsWith("g") ? "INCLUDE" : "IDSLD", nSegments: segs.length, handShare: withHands / frames.length });
}
const classes = [...new Set(clips.map((c) => c.label))].filter((c) => c !== DYN_NONE).sort();
const allClasses = [...classes, DYN_NONE];
console.log(`${clips.length}/${raw.clips.length} clips usable, ${classes.length} signs, ${new Set(clips.map((c) => c.signer)).size} signers`);

if (flag("inspect")) {
  for (const cls of [...new Set(clips.map((c) => c.sign))].sort()) {
    const cs = clips.filter((c) => c.sign === cls);
    const avg = (f) => cs.reduce((s, c) => s + f(c), 0) / cs.length;
    console.log(
      `${cls.padEnd(18)} hands ${(avg((c) => c.handShare) * 100).toFixed(0)}%  clip ${avg((c) => span(c.frames) / 1000).toFixed(1)}s  segments ${avg((c) => c.nSegments).toFixed(1)}  none-found ${cs.filter((c) => !c.nSegments).length}  sign ${avg((c) => span(c.segment) / 1000).toFixed(2)}s  2-hand ${(avg((c) => c.segment.filter((f) => f.hands.length > 1).length / c.segment.length) * 100).toFixed(0)}%`,
    );
  }
  process.exit(0);
}

// ---- augmentation (on landmarks, before features) ---------------------------------
function augment(frames) {
  const n = frames.length;
  // time: crop up to 15% at each end (the live segmenter cuts imprecisely)
  const a = Math.floor(rand() * 0.15 * n);
  const b = n - Math.floor(rand() * 0.15 * n);
  const mirror = rand() < 0.5;
  const ang = (gauss() * 8 * Math.PI) / 180;
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  const sx = 1 + gauss() * 0.08;
  const sy = 1 + gauss() * 0.08;
  const drop = rand() * 0.06;
  const out = [];
  // Features use 12 time steps, so 24 to 36 frames are enough. This also
  // teaches the model lower camera frame rates.
  const step = Math.max(1, (b - a) / (24 + rand() * 12));
  for (let q = a; q < Math.max(b, a + 4) && q < n; q += step) {
    const f = frames[Math.floor(q)];
    if (rand() < 0.05) continue; // dropped camera frame
    const asp = f.aspect;
    out.push({
      t: f.t + gauss() * 8,
      aspect: asp,
      hands: f.hands
        .filter(() => rand() > drop)
        .map((h) => ({
          handedness: mirror ? (h.handedness === "Left" ? "Right" : "Left") : h.handedness,
          landmarks: h.landmarks.map((p) => {
            let x = (p.x - 0.5) * asp;
            let y = p.y - 0.5;
            if (mirror) x = -x;
            const rx = (x * cs - y * sn) * sx + gauss() * 0.004;
            const ry = (x * sn + y * cs) * sy + gauss() * 0.004;
            return { x: rx / asp + 0.5, y: ry + 0.5 };
          }),
        })),
    });
  }
  out.sort((p, q) => p.t - q.t);
  return out.length >= 4 ? out : frames;
}

/** "No sign": still hands, short fragments of a sign, or two halves of different signs. */
function noneExample(pool) {
  const r = rand();
  const c = pick(pool);
  const s = c.segment;
  if (r < 0.4) {
    // a held hand (fingerspelling, resting) with a little drift and jitter
    const f = pick(s.filter((x) => x.hands.length).length ? s.filter((x) => x.hands.length) : s);
    const len = 8 + Math.floor(rand() * 20);
    const dx = gauss() * 0.01;
    const dy = gauss() * 0.01;
    return Array.from({ length: len }, (_, i) => ({
      t: i * 66,
      aspect: f.aspect,
      hands: f.hands.map((h) => ({ handedness: h.handedness, landmarks: h.landmarks.map((p) => ({ x: p.x + dx * i + gauss() * 0.003, y: p.y + dy * i + gauss() * 0.003 })) })),
    }));
  }
  if (r < 0.75) {
    // a fragment (at most a third of the sign)
    const len = Math.max(4, Math.floor(s.length * (0.12 + rand() * 0.2)));
    const start = Math.floor(rand() * Math.max(1, s.length - len));
    return s.slice(start, start + len);
  }
  // first half of one sign, second half of another
  const o = pick(pool.filter((x) => x.sign !== c.sign));
  const h1 = s.slice(0, Math.ceil(s.length / 2));
  const h2 = o.segment.slice(Math.floor(o.segment.length / 2));
  const t0 = h1.at(-1).t + 66 - h2[0].t;
  return [...h1, ...h2.map((f) => ({ ...f, t: f.t + t0 }))];
}

// ---- model -----------------------------------------------------------------------
function makeModel(nOut) {
  const sizes = [DYN_INPUT, ...HIDDEN, nOut];
  const layers = [];
  for (let l = 0; l < sizes.length - 1; l++) {
    const nIn = sizes[l];
    const n = sizes[l + 1];
    const W = new Float32Array(nIn * n);
    const std = Math.sqrt(2 / nIn);
    for (let i = 0; i < W.length; i++) W[i] = gauss() * std;
    layers.push({ nIn, nOut: n, W, b: new Float32Array(n), mW: new Float32Array(W.length), vW: new Float32Array(W.length), mb: new Float32Array(n), vb: new Float32Array(n), gW: new Float32Array(W.length), gb: new Float32Array(n) });
  }
  return { layers, step: 0 };
}

function forward(model, x, train) {
  const acts = [x];
  const masks = [];
  let a = x;
  model.layers.forEach((L, li) => {
    const { W, nIn } = L;
    const x = a;
    const z = new Float32Array(L.nOut);
    for (let o = 0; o < L.nOut; o++) {
      let sum = L.b[o];
      const row = o * nIn;
      for (let i = 0; i < nIn; i++) sum += W[row + i] * x[i];
      z[o] = sum;
    }
    if (li < model.layers.length - 1) {
      const mask = new Float32Array(z.length);
      for (let o = 0; o < z.length; o++) {
        z[o] = z[o] > 0 ? z[o] : 0.01 * z[o];
        // dropout 0.3 while training (inverted, so inference needs no scaling)
        mask[o] = train ? (rand() < 0.3 ? 0 : 1 / 0.7) : 1;
        z[o] *= mask[o];
      }
      masks.push(mask);
    }
    a = z;
    acts.push(z);
  });
  let mx = -Infinity;
  for (const v of a) mx = Math.max(mx, v);
  let sum = 0;
  const p = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) sum += p[i] = Math.exp(a[i] - mx);
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return { p, acts, masks };
}

function backward(model, { acts, masks, p }, target) {
  const L0 = model.layers;
  let delta = Float32Array.from(p);
  // label smoothing 0.05
  for (let i = 0; i < delta.length; i++) delta[i] -= 0.05 / delta.length;
  delta[target] -= 0.95;
  for (let li = L0.length - 1; li >= 0; li--) {
    const L = L0[li];
    const aIn = acts[li];
    const { W, gW, nIn } = L;
    const next = new Float32Array(nIn);
    for (let o = 0; o < L.nOut; o++) {
      const d = delta[o];
      if (d === 0) continue;
      L.gb[o] += d;
      const row = o * nIn;
      if (li === 0) for (let i = 0; i < nIn; i++) gW[row + i] += d * aIn[i]; // nothing below the first layer
      else
        for (let i = 0; i < nIn; i++) {
          gW[row + i] += d * aIn[i];
          next[i] += d * W[row + i];
        }
    }
    if (li > 0) {
      const m = masks[li - 1];
      for (let i = 0; i < next.length; i++) next[i] *= (aIn[i] > 0 ? 1 : 0.01) * m[i];
    }
    delta = next;
  }
}

function adam(model, lr, n) {
  model.step++;
  const b1 = 0.9;
  const b2 = 0.999;
  const c1 = 1 - b1 ** model.step;
  const c2 = 1 - b2 ** model.step;
  for (const L of model.layers) {
    for (const [P, G, M, V] of [
      [L.W, L.gW, L.mW, L.vW],
      [L.b, L.gb, L.mb, L.vb],
    ]) {
      for (let i = 0; i < P.length; i++) {
        const g = G[i] / n + (P === L.W ? 3e-4 * P[i] : 0);
        M[i] = b1 * M[i] + (1 - b1) * g;
        V[i] = b2 * V[i] + (1 - b2) * g * g;
        P[i] -= (lr * (M[i] / c1)) / (Math.sqrt(V[i] / c2) + 1e-8);
        G[i] = 0;
      }
    }
  }
}

/** One random variant of every clip, plus "no sign" examples, as model input. */
function makeSet(pool) {
  const items = pool.map((c) => ({ x: dynamicFeatures(augment(c.segment), DYN_STEPS), target: allClasses.indexOf(c.label) }));
  const nNone = Math.round(pool.filter((c) => c.label !== DYN_NONE).length * NONE_SHARE);
  for (let i = 0; i < nNone; i++) items.push({ x: dynamicFeatures(augment(noneExample(pool)), DYN_STEPS), target: allClasses.indexOf(DYN_NONE) });
  return items;
}

function train(pool) {
  const model = makeModel(allClasses.length);
  const t0 = Date.now();
  const sets = [];
  for (let epoch = 1; epoch <= EPOCHS; epoch++) {
    const items = (sets[epoch % VARIANTS] ??= makeSet(pool));
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    const lr = LR * 0.5 * (1 + Math.cos((Math.PI * (epoch - 1)) / EPOCHS));
    let loss = 0;
    for (let b = 0; b < items.length; b += BATCH) {
      const end = Math.min(items.length, b + BATCH);
      for (let k = b; k < end; k++) {
        const { x, target } = items[k];
        const r = forward(model, x, true);
        loss -= Math.log(r.p[target] + 1e-9);
        backward(model, r, target);
      }
      adam(model, lr, end - b);
    }
    if (!HOLDOUT && (epoch % 20 === 0 || epoch === 1)) console.log(`epoch ${epoch}/${EPOCHS}  loss ${(loss / items.length).toFixed(4)}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  return model;
}

function predict(model, frames) {
  const { p } = forward(model, dynamicFeatures(frames, DYN_STEPS), false);
  let best = 0;
  for (let k = 1; k < p.length; k++) if (p[k] > p[best]) best = k;
  return { best, p };
}

/** The app's decision: a word, or null when unsure or "no sign" (same rule as classifyDynamic). */
function decide(model, frames, threshold = THRESHOLD) {
  const { best, p } = predict(model, frames);
  const second = Math.max(...p.filter((_, i) => i !== best));
  return allClasses[best] !== DYN_NONE && p[best] >= threshold && p[best] - second >= MARGIN ? allClasses[best] : null;
}

// ---- one cross-validation fold (run as a child process) -----------------------------
if (HOLDOUT) {
  const model = train(clips.filter((c) => c.fold !== HOLDOUT));
  const test = clips.filter((c) => c.fold === HOLDOUT);
  const rows = test.map((c) => {
    const { best, p } = predict(model, c.segment);
    // live: every segment the app would cut from this clip, and what it would write
    return { label: c.label, sign: c.sign, file: c.file, source: c.source, predicted: allClasses[best], confidence: p[best], decision: decide(model, c.segment), live: liveSegments(c.frames, (e) => decide(model, e, EARLY_THRESHOLD)).map((s) => decide(model, s)) };
  });
  // how often "no sign" inputs from this signer are wrongly read as a sign
  let falseSigns = 0;
  const N = 200;
  for (let i = 0; i < N; i++) if (decide(model, noneExample(test))) falseSigns++;
  process.stdout.write(JSON.stringify({ holdout: HOLDOUT, rows, falseSignRate: falseSigns / N }));
  process.exit(0);
}

// ---- leave-one-signer-out cross-validation ------------------------------------------
const signers = [...new Set(clips.map((c) => c.fold))].sort();
let cv = null;
if (!flag("no-cv")) {
  console.log(`cross-validation: ${signers.length} folds (signers held out), ${EPOCHS} epochs each`);
  const self = new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const runFold = (s) =>
    new Promise((res, rej) => {
      let out = "";
      const child = spawn(process.execPath, ["--no-warnings", self, DATA.join(","), "--hidden", HIDDEN.join(","), "--holdout", s, "--epochs", String(EPOCHS), "--words", WORDS.join(","), "--threshold", String(THRESHOLD), "--max-segment", String(MAX_SEGMENT), "--seed", String(SEED)], { stdio: ["ignore", "pipe", "inherit"] });
      child.stdout.on("data", (d) => (out += d));
      child.on("exit", (code) => (code === 0 ? res(JSON.parse(out.slice(out.lastIndexOf("\n") + 1))) : rej(new Error(`fold ${s} failed`))));
    });
  const results = [];
  const queue = [...signers];
  const workers = Array.from({ length: Math.max(1, Math.min(signers.length, Number(opt("jobs", cpus().length)))) }, async () => {
    while (queue.length) {
      const s = queue.shift();
      const r = await runFold(s);
      const known = r.rows.filter((x) => x.label !== DYN_NONE);
      const acc = known.filter((x) => x.predicted === x.label).length / known.length;
      console.log(`  held out ${s}: ${(acc * 100).toFixed(1)}% of ${known.length} word clips, "no sign" read as a sign ${(r.falseSignRate * 100).toFixed(0)}%`);
      results.push(r);
    }
  });
  await Promise.all(workers);
  const all = results.flatMap((r) => r.rows);
  const rows = all.filter((x) => x.label !== DYN_NONE);
  const others = all.filter((x) => x.label === DYN_NONE);
  if (opt("rows", null)) writeFileSync(resolve(root, opt("rows")), JSON.stringify(all));
  const pct = (n, d) => Math.round((n / d) * 1000) / 1000;
  const app = {
    correct: pct(rows.filter((x) => x.live.includes(x.label)).length, rows.length),
    wrongWord: pct(rows.filter((x) => x.live.some((d) => d && d !== x.label)).length, rows.length),
    nothingWritten: pct(rows.filter((x) => !x.live.some(Boolean)).length, rows.length),
    otherSignReadAsWord: others.length ? pct(others.filter((x) => x.live.some(Boolean)).length, others.length) : undefined,
  };
  const acc = rows.filter((x) => x.predicted === x.label).length / rows.length;
  const perClass = Object.fromEntries(
    classes.map((c) => {
      const rs = rows.filter((x) => x.label === c);
      return [c, Math.round((rs.filter((x) => x.predicted === c).length / rs.length) * 1000) / 1000];
    }),
  );
  const confusion = Object.fromEntries(classes.map((c) => [c, Object.fromEntries(allClasses.map((p) => [p, rows.filter((x) => x.label === c && x.predicted === p).length]).filter(([, n]) => n))]));
  const falseSignRate = results.reduce((s, r) => s + r.falseSignRate, 0) / results.length;
  for (const src of ["IDSLD", "INCLUDE"]) {
    const rs = rows.filter((x) => x.source === src);
    if (rs.length) console.log(`${src}: written correctly ${rs.filter((x) => x.live.includes(x.label)).length}/${rs.length}, wrong word ${rs.filter((x) => x.live.some((d) => d && d !== x.label)).length}`);
  }
  console.log(classes.map((c) => { const rs = rows.filter((x) => x.label === c); return `  ${c.padEnd(18)} ${rs.filter((x) => x.live.includes(c)).length}/${rs.length}  mostly confused with ${Object.entries(rs.flatMap((x) => x.live.filter((d) => d && d !== c)).reduce((m, d) => ({ ...m, [d]: (m[d] ?? 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join(", ") || "-"}`; }).join("\n"));
  cv = { app, accuracy: Math.round(acc * 1000) / 1000, perClass, confusion, falseSignRate: Math.round(falseSignRate * 1000) / 1000, perSigner: Object.fromEntries(results.map((r) => r.rows.filter((x) => x.label !== DYN_NONE)).map((rs, i) => [results[i].holdout, pct(rs.filter((x) => x.predicted === x.label).length, rs.length)])) };
  console.log(`\nleave-one-signer-out accuracy: ${(acc * 100).toFixed(1)}%   "no sign" read as a sign: ${(falseSignRate * 100).toFixed(0)}%`);
  console.log(`as the app decides (every segment, threshold ${THRESHOLD}):`, JSON.stringify(app));
  console.log(Object.entries(perClass).map(([c, r]) => `${c} ${(r * 100).toFixed(0)}%`).join("  "));
}

// ---- final model on every signer -----------------------------------------------------
console.log(`\ntraining final model on all ${clips.length} clips`);
const model = train(clips.filter((c) => c.signer !== EXCLUDE));
const round = (arr) => Array.from(arr, (v) => Math.round(v * 1e5) / 1e5);
const out = {
  format: "signbridge-dynamic-mlp-v2",
  source: `Indian Dynamic Sign Language Dataset (Kaggle: pratikshadewarde/indian-dynamic-sign-language-dataset) and INCLUDE (AI4Bharat, https://zenodo.org/records/4010759, CC BY 4.0); ${clips.length} videos; signs outside the word list trained as "no sign"`,
  input: `${DYN_STEPS} time steps x 2 hand slots: present, wrist position relative to the segment centre (hand sizes), 16 wrist-relative key points`,
  trainedAt: new Date().toISOString(),
  clips: clips.length,
  steps: DYN_STEPS,
  classes: allClasses,
  labels: Object.fromEntries(allClasses.map((c) => [c, c === DYN_NONE ? "No sign" : (LABELS[c] ?? c.replace(/_/g, " "))])),
  leaveOneSignerOutAccuracy: cv?.accuracy,
  falseSignRate: cv?.falseSignRate,
  liveDecision: cv?.app,
  perClassRecall: cv?.perClass,
  perSignerAccuracy: cv?.perSigner,
  confusion: cv?.confusion,
  activation: "leaky_relu_0.01",
  layers: model.layers.map((L) => ({ in: L.nIn, out: L.nOut, W: round(L.W), b: round(L.b) })),
};
writeFileSync(OUT, JSON.stringify(out));
console.log(`saved ${OUT}`);
