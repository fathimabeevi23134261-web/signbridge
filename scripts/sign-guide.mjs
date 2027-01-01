// Builds the PDF guide to the 100 words and 100 sentences: how each is signed, drawn
// from the hand and body positions of one recording (no photos or faces).
//
//   node scripts/sign-guide.mjs     (needs the landmark files, see docs/SIGN_MODEL.md, and Chrome or Edge)
//
// Writes public/isl-100-words-100-sentences.pdf

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadClips } from "./sign-clips.mjs";

const root = resolve(import.meta.dirname, "..");
const OUT = join(root, "public/isl-100-words-100-sentences.pdf");
const vocabulary = JSON.parse(readFileSync(join(root, "src/features/recognition/sign-vocabulary.json"), "utf8"));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const pct = (v) => `${Math.round(v * 100)}%`;

const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const COLORS = ["#c8452f", "#d98312", "#2f8f4e", "#2f6fb5", "#7a4fb5"];
const f1 = (n) => n.toFixed(1);

/** The recording to draw: read best when held out, hands seen in most frames, body found. */
function choose(clips, rows) {
  const score = (c) => {
    const row = rows?.rows.find((r) => r.sign === c.sign && r.file === c.file && r.signer === c.signer);
    const p = row ? row.p[rows.classes.indexOf(c.sign)] : 0;
    const seen = c.segment.filter((f) => f.hands.length).length / c.segment.length;
    return p + seen + (c.segment.some((f) => f.body) ? 1 : 0);
  };
  return clips.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/** Moments of the movement, spread evenly over the distance the hands travel. */
function moments(segment, count) {
  const fr = segment.filter((f) => f.hands.length);
  const way = [0];
  for (let i = 1; i < fr.length; i++) {
    const gap = Math.min(...fr[i].hands.flatMap((h) => fr[i - 1].hands.map((g) => Math.hypot(h.landmarks[9].x - g.landmarks[9].x, h.landmarks[9].y - g.landmarks[9].y))));
    way.push(way[i - 1] + Math.min(gap, 0.2) + 0.012);
  }
  const both = Math.max(...fr.map((f) => f.hands.length));
  return Array.from({ length: count }, (_, k) => {
    const at = (way.at(-1) * (0.06 + (0.88 * k) / (count - 1)));
    let i = way.findIndex((w) => w >= at);
    // of the neighbouring frames, take one where every hand was found
    for (const d of [0, 1, -1]) if (fr[i + d]?.hands.length === both) return i + d;
    return i;
  }).map((i, k, all) => ({ frame: fr[i], trail: fr.slice(k ? all[k - 1] : 0, i + 1) }));
}

function figure(m, body, view, size) {
  const { aspect } = m.frame;
  const X = (p) => ((p.x * aspect - view.x) / view.s) * size;
  const Y = (p) => ((p.y - view.y) / view.s) * size;
  let out = "";
  if (body) {
    const [n, l, r] = body;
    const w = Math.abs(X(l) - X(r));
    const cx = (X(l) + X(r)) / 2;
    const sy = (Y(l) + Y(r)) / 2;
    out += `<ellipse cx="${f1(X(n))}" cy="${f1(Y(n) - w * 0.04)}" rx="${f1(w * 0.27)}" ry="${f1(w * 0.36)}" fill="#e3e7ee"/>`;
    out += `<path d="M${f1(cx - w * 0.62)} ${f1(sy + w * 1.5)}V${f1(sy + w * 0.14)}Q${f1(cx - w * 0.6)} ${f1(sy - w * 0.05)} ${f1(cx - w * 0.2)} ${f1(sy - w * 0.12)}H${f1(cx + w * 0.2)}Q${f1(cx + w * 0.6)} ${f1(sy - w * 0.05)} ${f1(cx + w * 0.62)} ${f1(sy + w * 0.14)}V${f1(sy + w * 1.5)}Z" fill="#edf0f5"/>`;
  }
  // the way each hand came since the previous drawing
  for (const h of m.frame.hands) {
    let at = h.landmarks[9];
    const way = [at];
    for (const f of m.trail.slice(0, -1).reverse()) {
      const near = f.hands.map((g) => g.landmarks[9]).sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
      if (!near || Math.hypot(near.x - at.x, near.y - at.y) > 0.25) break;
      way.push((at = near));
    }
    if (way.length > 1) {
      out += `<polyline points="${way.map((p) => `${f1(X(p))},${f1(Y(p))}`).join(" ")}" fill="none" stroke="#3b49df" stroke-width="1.6" stroke-dasharray="3 2.4" stroke-linecap="round" opacity=".75"/>`;
      const s = way.at(-1);
      out += `<circle cx="${f1(X(s))}" cy="${f1(Y(s))}" r="2.2" fill="#3b49df"/>`;
    }
  }
  for (const h of m.frame.hands) {
    const P = h.landmarks.map((p) => [X(p), Y(p)]);
    const len = Math.max(Math.hypot(P[0][0] - P[9][0], P[0][1] - P[9][1]), Math.hypot(P[5][0] - P[17][0], P[5][1] - P[17][1]) * 1.2);
    const w = Math.max(2.2, len * 0.2);
    const line = (idx) => `M${idx.map((i) => `${f1(P[i][0])} ${f1(P[i][1])}`).join("L")}`;
    const palm = [0, 1, 5, 9, 13, 17].map((i) => `${f1(P[i][0])},${f1(P[i][1])}`).join(" ");
    const shape = (c, sw) => `<polygon points="${palm}" fill="${c}" stroke="${c}" stroke-width="${f1(sw)}"/><path d="${FINGERS.map(line).join("")}" stroke="${c}" stroke-width="${f1(sw)}"/>`;
    out += `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${shape("#6b4a36", w + 1.6)}${shape("#f3cfae", w)}${FINGERS.map((fg, i) => `<path d="${line(fg)}" stroke="${COLORS[i]}" stroke-width="${f1(Math.max(0.9, w * 0.26))}"/>`).join("")}</g>`;
  }
  return `<svg viewBox="0 0 ${size} ${size}">${out}</svg>`;
}

function card(entry, no, clip, count, recall) {
  const aspect = clip.segment[0].aspect;
  const body = clip.segment.find((f) => f.body)?.body ?? null;
  const ms = moments(clip.segment, count);
  // one framing for the whole sign: every hand, the head and the shoulders
  const pts = ms.flatMap((m) => m.frame.hands.flatMap((h) => h.landmarks)).map((p) => [p.x * aspect, p.y]);
  if (body) {
    const w = Math.abs(body[1].x - body[2].x) * aspect;
    pts.push([body[0].x * aspect, body[0].y - w * 0.42], [body[1].x * aspect, body[1].y + w * 0.5], [body[2].x * aspect, body[2].y]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.max(x1 - x0, y1 - y0) * 1.1;
  const view = { s, x: (x0 + x1) / 2 - s / 2, y: (y0 + y1) / 2 - s / 2 };
  const tone = recall === undefined ? "" : recall >= 0.75 ? "good" : recall >= 0.5 ? "fair" : "poor";
  return `<section class="card"><header><b>${no}. ${esc(entry.label)}</b>${tone ? `<i class="${tone}">${pct(recall)}</i>` : ""}</header>${entry.gloss ? `<p>Signs: ${esc(entry.gloss)}</p>` : ""}<div class="row">${ms.map((m, i) => `<figure>${figure(m, body, view, 120)}<figcaption>${i + 1}</figcaption></figure>`).join("")}</div></section>`;
}

const parts = {};
for (const set of ["words", "sentences"]) {
  const model = JSON.parse(readFileSync(join(root, `public/models/isl-${set}.json`), "utf8"));
  const rowFile = join(root, `datasets/rows-${set}.json`);
  const rows = existsSync(rowFile) ? JSON.parse(readFileSync(rowFile, "utf8")) : null;
  const clips = loadClips(set);
  parts[set] = {
    model,
    cards: vocabulary[set].map((e, i) => {
      const own = clips.filter((c) => c.sign === e.id);
      if (!own.length) throw new Error(`no recording of ${e.id}`);
      return card(e, i + 1, choose(own, rows), set === "words" ? 4 : 7, model.recall?.[e.id]);
    }),
  };
}
const { words, sentences } = parts;
const best = (set) => vocabulary[set].filter((e) => parts[set].model.recall?.[e.id] >= 0.85).map((e) => e.label);
const list = (set) => `<ol class="list">${vocabulary[set].map((e) => `<li>${esc(e.label)}</li>`).join("")}</ol>`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SignBridge: 100 ISL words and 100 ISL sentences</title><style>
@page{size:A4;margin:12mm 11mm}
*{box-sizing:border-box}body{margin:0;font:10pt/1.45 "Segoe UI",Arial,sans-serif;color:#1c2130}
h1{font-size:25pt;line-height:1.15;margin:0 0 3mm}h2{font-size:15pt;margin:0 0 3mm;break-after:avoid}p{margin:0 0 2.5mm}
.page{break-before:page}.list{columns:4;column-gap:6mm;font-size:8.6pt;padding-left:6mm;margin:0 0 5mm}.list.s{columns:3}.list li{break-inside:avoid}
.words{display:grid;grid-template-columns:1fr 1fr;gap:3mm}.sentences{display:grid;gap:3mm}
.card{break-inside:avoid;border:.3mm solid #d9dde6;border-radius:2mm;padding:2mm 2.5mm}
.card header{display:flex;justify-content:space-between;align-items:center;font-size:10.5pt}.card p{margin:0;font-size:8pt;color:#596275}
.card i{font-style:normal;font-size:7.5pt;font-weight:600;padding:.3mm 1.6mm;border-radius:2mm}.good{background:#d9f2e2;color:#125c33}.fair{background:#fdf0cf;color:#6d4c00}.poor{background:#fbdcdc;color:#8a1f1f}
.row{display:flex;gap:1mm;margin-top:1mm}figure{margin:0;flex:1;text-align:center}figure svg{width:100%;display:block}figcaption{font-size:7pt;color:#596275}
.note{border:.3mm solid #d9dde6;border-radius:2mm;padding:3mm 4mm;margin:0 0 4mm}
</style></head><body>
<h1>100 words and 100 sentences in Indian Sign Language</h1>
<p>Everything SignBridge’s Sign to Text page can read from the camera, and how to sign it.</p>
<div class="note"><b>How to read the drawings.</b> You are looking at the signer, as in a mirror call: copy them like a reflection, with either hand leading. Follow the numbered steps. The dashed blue line shows where the hand came from since the step before; the blue dot is where it started. Finger colours: thumb red, index orange, middle green, ring blue, little finger purple.</div>
<div class="note"><b>The percentage</b> is how often the model read that sign correctly from people it had never seen, in a test on the dataset recordings. <span class="good">Green</span> is 75% or more, <span class="fair">yellow</span> 50% or more, <span class="poor">red</span> below. It rests on ${"few"} recordings per sign, so treat it as a guide. On average the right word came first ${pct(words.model.heldOut.top1)} of the time and the right sentence ${pct(sentences.model.heldOut.top1)}; it was among the first three ${pct(words.model.heldOut.top3)} and ${pct(sentences.model.heldOut.top3)} of the time.</div>
<div class="note"><b>For a presentation.</b> Choose Words or Sentences first. Sit so that your head, both shoulders and both hands are in view, in even light. Start with your hands down, make one sign (or one whole sentence without stopping), then lower your hands. Use green signs and rehearse them on the laptop you will present with.</div>
<p><b>Most reliable words:</b> ${esc(best("words").join(", ")) || "see the green marks"}.</p>
<p><b>Most reliable sentences:</b> ${esc(best("sentences").join("; ")) || "see the green marks"}.</p>
<div class="page"><h2>The 100 words</h2>${list("words")}<h2>The 100 sentences</h2>${list("sentences").replace('"list"', '"list s"')}</div>
<div class="page"><h2>Words</h2><div class="words">${words.cards.join("")}</div></div>
<div class="page"><h2>Sentences</h2><div class="sentences">${sentences.cards.join("")}</div></div>
<div class="page"><h2>Sources and limits</h2>
<p>The drawings and the models are made from hand and body positions measured in these recordings. No video or photo is reproduced.</p>
<p><b>Words:</b> INCLUDE, AI4Bharat, CC BY 4.0, zenodo.org/records/4010759.</p>
<p><b>Sentences:</b> ISL-CSLTR, Elakkiya R and Natarajan B, CC BY 4.0, data.mendeley.com/datasets/kcmpdxky7p/1. “How are you” and “Good morning” come from INCLUDE; “What is your name” comes from the Indian Dynamic Sign Language Dataset on Kaggle (pratikshadewarde), whose page states no clear licence.</p>
<p>The signs are shown as they were recorded in the datasets. ISL varies by region, and nobody fluent in ISL has reviewed this guide. Facial expression is part of ISL and is not drawn or read here.</p></div>
</body></html>`;

const dir = join(tmpdir(), "signbridge-report");
mkdirSync(dir, { recursive: true });
const htmlPath = join(dir, "sign-guide.html");
const pdf = join(dir, "sign-guide.pdf");
rmSync(pdf, { force: true });
writeFileSync(htmlPath, html);
const browser = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((b) => existsSync(b));
if (!browser) throw new Error(`Chrome or Edge not found. Open ${htmlPath} and print it to PDF.`);
execFileSync(browser, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(dir, "profile")}`, `--print-to-pdf=${pdf}`, pathToFileURL(htmlPath).href], { stdio: "ignore" });
copyFileSync(pdf, OUT);
console.log(`saved ${OUT}`);
