// Trains the on-device word and sentence models (plain JavaScript, no dependencies).
//
//   node scripts/train-signs.mjs words|sentences [--cv-only] [--rows file.json] [--classes a,b,c]
//
// Input: the landmark files written by scripts/extract-dynamic.mjs --pose (see
// docs/SIGN_MODEL.md). Clips are cut by the same DynamicSegmenter the live camera
// uses and described by the same signFeatures (sign-model.ts).
//
// The score is measured on people held out of training: FOLDS models are trained,
// each without one group of signers, and tested on that group. The saved model is
// then trained on everyone, as several networks whose answers are averaged.
//
// Every finished fold or network is kept in datasets/checkpoints, so the same command
// carries on where a stopped run left off. Changing the data, the scripts, the signs
// or a training setting starts afresh.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { cpus } from "node:os";
import { deserialize, serialize, setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { SIGN_NONE, signFeatures, signInputs, signProbabilities } from "../src/features/recognition/sign-model.ts";
import { loadClips } from "./sign-clips.mjs";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const args = isMainThread ? process.argv.slice(2) : workerData.args;
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const SET = args[0];
const STEPS = Number(opt("steps", SET === "sentences" ? 24 : 16));
const HIDDEN = opt("hidden", "256,128").split(",").map(Number);
const EPOCHS = Number(opt("epochs", 70));
const DROP = Number(opt("drop", 0.4));
const DECAY = Number(opt("decay", 0.02));
const FOLDS = Number(opt("folds", SET === "sentences" ? 7 : 5));
const NETS = Number(opt("nets", 3));
const JOBS = Number(opt("jobs", Math.max(1, cpus().length - 1)));
const BODY = !args.includes("--no-body"); // experiment: hands only
const VARIANTS = 12;
const BATCH = 32;
const LR = 0.0012;
const CLASS_FILE = resolve(root, "src/features/recognition/sign-vocabulary.json");
const vocabulary = existsSync(CLASS_FILE) ? JSON.parse(readFileSync(CLASS_FILE, "utf8")) : null;

let rng = Number(opt("seed", 7)) + (workerData?.seed ?? 0) * 7919;
const rand = () => {
  rng ^= rng << 13;
  rng ^= rng >>> 17;
  rng ^= rng << 5;
  return ((rng >>> 0) % 1e9) / 1e9;
};
const GAUSS = Float32Array.from({ length: 65536 }, () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand()));
const gauss = () => GAUSS[Math.floor(rand() * 65536)];
const pick = (a) => a[Math.floor(rand() * a.length)];

// ---- training examples --------------------------------------------------------------
function augment(frames, cut = 0.12) {
  const n = frames.length;
  const a = Math.floor(rand() * cut * n);
  const b = n - Math.floor(rand() * cut * n);
  const mirror = rand() < 0.5;
  const ang = (gauss() * 7 * Math.PI) / 180;
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  const sx = 1 + gauss() * 0.08;
  const sy = 1 + gauss() * 0.08;
  const shear = gauss() * 0.08;
  const drop = rand() * 0.06;
  const noise = 0.002 + rand() * 0.004;
  const keepBody = rand() > 0.12; // the body is not always found
  const bx = gauss() * 0.012;
  const by = gauss() * 0.02;
  const bend = gauss() * 0.25; // signs speed up or slow down
  const step = Math.max(1, (b - a) / (STEPS * 1.6 + rand() * STEPS));
  // hands of different proportions: stretch each finger a little
  const fing = Array.from({ length: 5 }, () => 1 + gauss() * 0.06);
  const move = (p, dx = 0, dy = 0, asp = 1) => {
    let x = (p.x - 0.5) * asp + dx;
    const y = p.y - 0.5 + dy;
    if (mirror) x = -x;
    return { x: ((x * cs - y * sn) * sx + y * shear) / asp + 0.5, y: (x * sn + y * cs) * sy + 0.5 };
  };
  const out = [];
  const t0 = frames[a].t;
  const span = Math.max(1, frames[b - 1].t - t0);
  for (let q = a; q < b; q += step) {
    const f = frames[Math.floor(q)];
    const near = [f, frames[Math.floor(q) + 1], frames[Math.floor(q) - 1]].find((g) => g?.body);
    if (rand() < 0.05) continue;
    const u = (f.t - t0) / span;
    out.push({
      t: t0 + span * (u + bend * u * (1 - u)),
      aspect: f.aspect,
      body: keepBody && near ? [near.body[0], ...(mirror ? [near.body[2], near.body[1]] : [near.body[1], near.body[2]])].map((p) => move(p, bx, by, f.aspect)) : null,
      hands: f.hands
        .filter(() => rand() > drop)
        .map((h) => {
          const w = h.landmarks[0];
          return {
            handedness: mirror ? (h.handedness === "Left" ? "Right" : "Left") : h.handedness,
            landmarks: h.landmarks.map((p, i) => {
              const k = i ? fing[Math.floor((i - 1) / 4)] : 1;
              const m = move({ x: w.x + (p.x - w.x) * k, y: w.y + (p.y - w.y) * k }, 0, 0, f.aspect);
              return { x: m.x + (gauss() * noise) / f.aspect, y: m.y + gauss() * noise };
            }),
          };
        }),
    });
  }
  return out.filter((f) => f.hands.length).length >= 4 ? out : frames;
}

/** "No sign": still hands, a fragment, or halves of two different signs. */
function noneExample(pool) {
  const c = pick(pool);
  const s = c.segment;
  const r = rand();
  if (r < 0.35) {
    const f = pick(s.filter((x) => x.hands.length));
    const body = s.find((x) => x.body)?.body ?? null;
    const dx = gauss() * 0.008;
    const dy = gauss() * 0.008;
    return Array.from({ length: 10 + Math.floor(rand() * 20) }, (_, i) => ({ t: i * 66, aspect: f.aspect, body, hands: f.hands.map((h) => ({ ...h, landmarks: h.landmarks.map((p) => ({ x: p.x + dx * i, y: p.y + dy * i })) })) }));
  }
  if (r < 0.7) {
    const len = Math.max(5, Math.floor(s.length * (0.12 + rand() * 0.18)));
    const at = Math.floor(rand() * Math.max(1, s.length - len));
    return s.slice(at, at + len);
  }
  const o = pick(pool);
  if (o.sign === c.sign) return s.slice(0, Math.max(5, Math.floor(s.length * 0.25)));
  const h1 = s.slice(0, Math.ceil(s.length / 2));
  const h2 = o.segment.slice(Math.floor(o.segment.length / 2));
  const shift = h1.at(-1).t + 66 - h2[0].t;
  return [...h1, ...h2.map((f) => ({ ...f, t: f.t + shift }))];
}

// ---- matrix product -----------------------------------------------------------------
// Plain JavaScript, or about ten times faster with TensorFlow.js's WebAssembly backend:
// install @tensorflow/tfjs-core and @tensorflow/tfjs-backend-wasm in any folder and set TFJS_DIR to it.
let matMul = (a, ar, ac, b, br, bc, ta, tb) => {
  const [n, m] = ta ? [ac, ar] : [ar, ac];
  const p = tb ? br : bc;
  const out = new Float32Array(n * p);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < m; k++) {
      const v = a[ta ? k * ac + i : i * ac + k];
      if (v) for (let j = 0; j < p; j++) out[i * p + j] += v * b[tb ? j * bc + k : k * bc + j];
    }
  return out;
};
if (process.env.TFJS_DIR && !isMainThread) {
  const load = createRequire(resolve(process.env.TFJS_DIR, "package.json"));
  const tf = load("@tensorflow/tfjs-core");
  load("@tensorflow/tfjs-backend-wasm").setWasmPaths(`${resolve(process.env.TFJS_DIR, "node_modules/@tensorflow/tfjs-backend-wasm/dist")}/`.replaceAll("\\", "/"));
  await tf.setBackend("wasm");
  matMul = (a, ar, ac, b, br, bc, ta, tb) => {
    // freed by hand: tf.tidy would walk through every number of the result
    const A = tf.tensor2d(a, [ar, ac]);
    const B = tf.tensor2d(b, [br, bc]);
    const C = tf.matMul(A, B, ta, tb);
    const out = C.dataSync().slice();
    for (const t of [A, B, C]) t.dispose();
    return out;
  };
}

// ---- network ---------------------------------------------------------------------
function train(pool, classes, log) {
  const known = pool.filter((c) => c.label !== SIGN_NONE);
  const others = pool.filter((c) => c.label === SIGN_NONE);
  const count = {};
  for (const c of known) count[c.label] = (count[c.label] ?? 0) + 1;
  const typical = Object.values(count).sort((a, b) => a - b)[Math.floor(Object.keys(count).length / 2)];
  const makeSet = () => {
    const items = [];
    const add = (frames, label) => items.push({ x: signFeatures(augment(frames), STEPS), y: classes.indexOf(label) });
    for (const c of known) {
      add(c.segment, c.label);
      // signs with few recordings are shown more often
      if (rand() < typical / count[c.label] - 1) add(c.segment, c.label);
    }
    for (const c of others) if (rand() < Math.min(1, (0.15 * known.length) / others.length)) add(c.segment, SIGN_NONE);
    for (let i = 0; i < 0.12 * known.length; i++) add(noneExample(pool), SIGN_NONE);
    return items;
  };
  const sizes = [signInputs(STEPS), ...HIDDEN, classes.length];
  const net = sizes.slice(1).map((nOut, l) => {
    const nIn = sizes[l];
    const W = Float32Array.from({ length: nIn * nOut }, () => gauss() * Math.sqrt((l === sizes.length - 2 ? 1 : 2) / nIn));
    const z = () => new Float32Array(nIn * nOut);
    const zb = () => new Float32Array(nOut);
    return { in: nIn, out: nOut, W, b: zb(), gW: null, gb: zb(), mW: z(), mb: zb(), vW: z(), vb: zb() };
  });
  const L = net.length;
  const sets = [];
  let step = 0;
  const drops = [0.15, ...HIDDEN.map(() => DROP)];
  for (let ep = 0; ep < EPOCHS; ep++) {
    const items = (sets[ep % VARIANTS] ??= makeSet());
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    const lr = LR * Math.min(1, (ep + 1) / 3) * 0.5 * (1 + Math.cos((Math.PI * ep) / EPOCHS)) + 1e-5;
    let loss = 0;
    for (let b = 0; b < items.length; b += BATCH) {
      const end = Math.min(items.length, b + BATCH);
      const B = end - b;
      // forward, a whole batch at once
      const acts = [new Float32Array(B * sizes[0])];
      const keep0 = 1 / (1 - drops[0]);
      for (let q = 0; q < B; q++) {
        const { x } = items[b + q];
        for (let i = 0; i < x.length; i++) if (x[i] && rand() >= drops[0]) acts[0][q * x.length + i] = x[i] * keep0;
      }
      const masks = [];
      for (let l = 0; l < L; l++) {
        const { W, b: bias, in: nIn, out: nOut } = net[l];
        const z = matMul(acts[l], B, nIn, W, nOut, nIn, false, true);
        const mask = new Float32Array(z.length).fill(1);
        const k = l < L - 1 ? 1 / (1 - drops[l + 1]) : 1;
        for (let i = 0; i < z.length; i++) {
          z[i] += bias[i % nOut];
          if (l === L - 1) continue;
          mask[i] = rand() < drops[l + 1] ? 0 : z[i] > 0 ? k : 0.01 * k;
          z[i] *= mask[i];
        }
        acts.push(z);
        masks.push(mask);
      }
      // softmax with label smoothing 0.1
      const K = classes.length;
      const z = acts[L];
      let d = new Float32Array(z.length);
      for (let q = 0; q < B; q++) {
        const { y } = items[b + q];
        let mx = -Infinity;
        for (let i = 0; i < K; i++) mx = Math.max(mx, z[q * K + i]);
        let sum = 0;
        for (let i = 0; i < K; i++) sum += d[q * K + i] = Math.exp(z[q * K + i] - mx);
        loss -= Math.log(d[q * K + y] / sum + 1e-9);
        for (let i = 0; i < K; i++) d[q * K + i] = d[q * K + i] / sum - 0.1 / K - (i === y ? 0.9 : 0);
      }
      // backward
      for (let l = L - 1; l >= 0; l--) {
        const N = net[l];
        N.gW = matMul(d, B, N.out, acts[l], B, N.in, true, false);
        for (let i = 0; i < d.length; i++) N.gb[i % N.out] += d[i];
        if (!l) break;
        d = matMul(d, B, N.out, N.W, N.out, N.in, false, false);
        for (let i = 0; i < d.length; i++) d[i] *= masks[l - 1][i];
      }
      // AdamW
      step++;
      const n = end - b;
      const c1 = 1 / (1 - 0.9 ** step);
      const c2 = 1 / (1 - 0.999 ** step);
      for (const N of net)
        for (const [P, G, M, V, wd] of [
          [N.W, N.gW, N.mW, N.vW, DECAY],
          [N.b, N.gb, N.mb, N.vb, 0],
        ])
          for (let i = 0; i < P.length; i++) {
            const g = G[i] / n;
            G[i] = 0;
            M[i] += 0.1 * (g - M[i]);
            V[i] += 0.001 * (g * g - V[i]);
            P[i] -= lr * ((M[i] * c1) / (Math.sqrt(V[i] * c2) + 1e-8) + wd * P[i]);
          }
    }
    if (log && (ep % 10 === 9 || !ep)) log(`epoch ${ep + 1}/${EPOCHS} loss ${(loss / items.length).toFixed(3)}`);
  }
  return net.map(({ in: i, out, W, b }) => ({ in: i, out, W, b }));
}

const classList = (clips) => {
  const all = [...new Set(clips.map((c) => c.label))].filter((c) => c !== SIGN_NONE).sort();
  return [...all, SIGN_NONE];
};

// ---- worker: one fold, or one network of the final model ------------------------------
if (!isMainThread) {
  const clips = loadClips(SET, workerData.classes, FOLDS, BODY);
  const classes = classList(clips);
  if (workerData.fold === null) parentPort.postMessage({ net: train(clips, classes) });
  else {
    const net = train(clips.filter((c) => c.fold !== workerData.fold), classes);
    const test = clips.filter((c) => c.fold === workerData.fold);
    const model = { nets: [net] };
    const probs = (frames) => Array.from(signProbabilities(model, signFeatures(frames, STEPS)), (p) => Math.round(p * 1e4) / 1e4);
    const rows = test.map((c) => ({ sign: c.sign, label: c.label, signer: c.signer, file: c.file, p: probs(c.segment) }));
    const fidget = Array.from({ length: 150 }, () => probs(noneExample(test)));
    parentPort.postMessage({ rows, fidget, classes });
  }
} else {
  if (!["words", "sentences"].includes(SET)) throw new Error("say words or sentences");
  const wanted = opt("classes", null) === "all" ? null : opt("classes", null)?.split(",") ?? vocabulary?.[SET]?.map((v) => v.id) ?? null;
  let clips = loadClips(SET, wanted, FOLDS, BODY);
  const clipCount = clips.length;
  const classes = classList(clips);
  const per = classes.map((c) => clips.filter((x) => x.label === c).length);
  console.log(`${SET}: ${clips.length} clips, ${classes.length - 1} classes, fewest ${Math.min(...per.slice(0, -1))} clips; ${new Set(clips.map((c) => c.signer)).size} signer groups; folds ${Array.from({ length: FOLDS }, (_, k) => clips.filter((c) => c.fold === k).length)}`);
  clips = null; // each worker reads its own copy: free this one first
  setFlagsFromString("--expose-gc");
  runInNewContext("gc")();
  const saveDir = resolve(root, "datasets/checkpoints");
  mkdirSync(saveDir, { recursive: true });
  const inputs = ["datasets/lm-words.json", "datasets/lm-sentences.json", "datasets/lm-idsld.json", "datasets/lm-greetings.json"].filter((p) => existsSync(resolve(root, p))).map((p) => { const s = statSync(resolve(root, p)); return [p, s.size, s.mtimeMs]; });
  const code = ["scripts/train-signs.mjs", "scripts/sign-clips.mjs", "src/features/recognition/sign-model.ts"].map((p) => readFileSync(resolve(root, p), "utf8"));
  const settings = [SET, classes, STEPS, HIDDEN, EPOCHS, DROP, DECAY, FOLDS, BODY, opt("seed", 7), inputs, code];
  const saveKey = createHash("sha256").update(JSON.stringify(settings)).digest("hex").slice(0, 12);
  const started = Date.now();
  const work = async (jobs) => {
    const out = [];
    await Promise.all(
      Array.from({ length: Math.min(JOBS, jobs.length) }, async () => {
        while (jobs.length) {
          const j = jobs.shift();
          const saved = resolve(saveDir, `${SET}-${saveKey}-${j.fold === null ? `net${j.seed}` : `fold${j.fold}`}.bin`);
          if (existsSync(saved)) {
            out.push(deserialize(readFileSync(saved)));
            console.log(`  ${j.fold === null ? "network" : `fold ${j.fold}`} read from an earlier run`);
            continue;
          }
          const done = await new Promise((res, rej) => {
            const w = new Worker(new URL(import.meta.url), { workerData: { args, classes: wanted, ...j }, resourceLimits: { maxOldGenerationSizeMb: 1500 } });
            w.once("message", res);
            w.once("error", rej);
          });
          writeFileSync(`${saved}.tmp`, serialize(done));
          renameSync(`${saved}.tmp`, saved);
          out.push(done);
          console.log(`  ${j.fold === null ? "network" : `fold ${j.fold}`} done, ${((Date.now() - started) / 1000).toFixed(0)} s`);
        }
      }),
    );
    return out;
  };

  const none = classes.length - 1;
  let result = null;
  if (!args.includes("--no-cv")) {
    const folds = await work(Array.from({ length: FOLDS }, (_, fold) => ({ fold, seed: fold + 1 })));
    const rows = folds.flatMap((f) => f.rows);
    const fidget = folds.flatMap((f) => f.fidget);
    const known = rows.filter((r) => r.label !== SIGN_NONE);
    const rank = (p) => p.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    const inTop = (k) => known.filter((r) => rank(r.p).filter((x) => x[1] !== none).slice(0, k).some((x) => classes[x[1]] === r.label)).length / known.length;
    const written = (threshold, margin) => {
      let right = 0;
      let wrong = 0;
      for (const r of known) {
        const [[a, i], [b]] = rank(r.p);
        if (i !== none && a >= threshold && a - b >= margin) classes[i] === r.label ? right++ : wrong++;
      }
      const f = fidget.filter((p) => { const [[a, i], [b]] = rank(p); return i !== none && a >= threshold && a - b >= margin; }).length;
      return { right: right / known.length, wrong: wrong / known.length, fidget: f / fidget.length };
    };
    const pc = (v) => `${(100 * v).toFixed(1)}%`;
    console.log(`people not trained on: right first ${pc(inTop(1))}, in the first three ${pc(inTop(3))}`);
    for (const t of [0.2, 0.3, 0.4, 0.5, 0.6, 0.7]) { const w = written(t, 0.1); console.log(`  threshold ${t}: written right ${pc(w.right)}, wrong ${pc(w.wrong)}, fidgeting read as a sign ${pc(w.fidget)}`); }
    const recall = classes.slice(0, -1).map((c) => {
      const rs = known.filter((r) => r.label === c);
      const miss = {};
      let ok = 0;
      for (const r of rs) { const g = classes[rank(r.p)[0][1]]; if (g === c) ok++; else miss[g] = (miss[g] ?? 0) + 1; }
      return { c, ok, n: rs.length, miss: Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e.join(" ")).join(", ") };
    }).sort((a, b) => a.ok / a.n - b.ok / b.n);
    console.log(recall.map((r) => `${r.c} ${r.ok}/${r.n}${r.miss ? ` (${r.miss})` : ""}`).join("; "));
    result = { top1: inTop(1), top3: inTop(3), recall: Object.fromEntries(recall.map((r) => [r.c, +(r.ok / r.n).toFixed(2)])), written };
    if (opt("rows", null)) writeFileSync(resolve(root, opt("rows")), JSON.stringify({ classes, rows, fidget }));
  }
  if (args.includes("--cv-only")) process.exit(0);

  const threshold = Number(opt("threshold", 0.4));
  const margin = Number(opt("margin", 0.1));
  const nets = (await work(Array.from({ length: NETS }, (_, i) => ({ fold: null, seed: 100 + i })))).map((r) => r.net);
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  // weights as 8-bit whole numbers per layer: a quarter of the size of text
  const pack = (W) => {
    const mx = W.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
    return { scale: mx / 127, data: Buffer.from(Int8Array.from(W, (v) => Math.round((v / mx) * 127)).buffer).toString("base64") };
  };
  const w = result?.written(threshold, margin);
  const out = {
    format: "signbridge-sign-net-v1",
    set: SET,
    source: SET === "words" ? "INCLUDE (AI4Bharat), CC BY 4.0, https://zenodo.org/records/4010759; Indian Dynamic Sign Language Dataset (Kaggle: pratikshadewarde)" : "ISL-CSLTR (Elakkiya R, Natarajan B), CC BY 4.0, https://data.mendeley.com/datasets/kcmpdxky7p/1",
    trainedAt: new Date().toISOString(),
    clips: clipCount,
    steps: STEPS,
    classes,
    threshold,
    margin,
    early: Number(opt("early", 0.6)),
    heldOut: result && { top1: r4(result.top1), top3: r4(result.top3), written: r4(w.right), wrong: r4(w.wrong), fidget: r4(w.fidget) },
    recall: result?.recall,
    nets: nets.map((net) => net.map((L) => ({ in: L.in, out: L.out, W: pack(L.W), b: Array.from(L.b, r4) }))),
  };
  const file = resolve(root, `public/models/isl-${SET}.json`);
  writeFileSync(file, JSON.stringify(out));
  console.log(`saved ${file}, ${(JSON.stringify(out).length / 1e6).toFixed(1)} MB`);
}
