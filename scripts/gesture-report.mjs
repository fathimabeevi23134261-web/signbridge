// Builds docs/SignBridge-Supported-Gestures.pdf: which gestures SignBridge can
// identify, with the measured accuracy of each on-device model.
//
//   node scripts/gesture-report.mjs [--base http://127.0.0.1:3000]
//
// Word-sign drawings come from the running app's /vocabulary/sheet page (start
// the app first: npm start). Letter drawings come from public/models/isl-shapes.json.
//
// Reads public/models/isl-mlp.json (metrics written by scripts/train-isl.mjs)
// and prints an HTML page to PDF with a locally installed Chrome or Edge.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { FINGER_COLORS, handSvg } from "./hand-svg.mjs";

const model = JSON.parse(readFileSync("public/models/isl-mlp.json", "utf8"));
const OUT = resolve("docs/SignBridge-Supported-Gestures.pdf");
const shapes = JSON.parse(readFileSync("public/models/isl-shapes.json", "utf8")).shapes;
const baseIdx = process.argv.indexOf("--base");
const BASE = baseIdx >= 0 ? process.argv[baseIdx + 1] : "http://127.0.0.1:3000";

// ---- word signs, drawn by the app's signing figure ----------------------------
const strip = (h) => h.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').trim();
let words = [];
try {
  const sheet = await (await fetch(`${BASE}/vocabulary/sheet`)).text();
  for (const m of sheet.matchAll(/<section[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)) {
    const body = m[2];
    const title = strip(body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? m[1]);
    const meta = strip(body.match(/<span class="text-xs[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? "");
    const desc = strip(body.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "");
    const svgs = [...body.matchAll(/<svg[\s\S]*?<\/svg>/g)].map((x) => x[0].replace(/class="[^"]*"/, 'class="fig"').replace(/viewBox="[^"]*"/, 'viewBox="40 70 400 340"'));
    if (svgs.length) words.push({ id: m[1], title, meta, desc, svgs });
  }
} catch (e) {
  console.warn(`Word signs skipped: could not read ${BASE}/vocabulary/sheet (${e.message}). Start the app first.`);
}
const ON_DEVICE = { good: "also on-device (Handshape rules: Good)" };
const wordCard = (w) => `<div class="word">
  <div class="card-head"><b>${w.title}</b><span>${w.meta}</span></div>
  <div class="frames">${w.svgs.map((x, i) => `<div class="frame">${x}<em>${i + 1}</em></div>`).join("")}</div>
  <p>${w.desc}</p>
  <div class="how">Detected by: Gemini AI${ON_DEVICE[w.id] ? `; ${ON_DEVICE[w.id]}` : ""}</div>
</div>`;
const wordSheet = words.map(wordCard).join("");

// Training rows per class divided by the 1,200 source images per class gives
// the average number of hands MediaPipe found per image (two-handed letters ≈ 2).
const ROWS = { 1: 1200, 2: 1200, 3: 1200, 4: 1200, 5: 1200, 6: 1200, 7: 1200, 8: 1200, 9: 1200, A: 2400, B: 2218, C: 1200, D: 2400, E: 2400, F: 2394, G: 2121, H: 2386, I: 1200, J: 1202, K: 2398, L: 1200, M: 2397, N: 2399, O: 1164, P: 2277, Q: 795, R: 1476, S: 1941, T: 2390, U: 1222, V: 1192, W: 2391, X: 2400, Y: 2288, Z: 2043 };
const MOTION = new Set(["J", "Z"]); // traced in the air in ISL; the model only sees still frames

function tier(c) {
  const r = model.perClassRecall[c];
  const hands = ROWS[c] / 1200;
  const notes = [];
  if (r < 0.995) notes.push("slightly lower test accuracy");
  if (ROWS[c] < 1000) notes.push("fewer training samples (hands often missed in source photos)");
  if (hands > 1.05 && hands < 1.8) notes.push("signed with one or two hands in the source photos");
  if (MOTION.has(c)) notes.push("a moving sign in ISL: hold the final position still");
  const level = r >= 0.995 && ROWS[c] >= 1000 && !MOTION.has(c) ? "reliable" : "care";
  return { c, r, hands, notes, level };
}

const classes = model.classes.map(tier);
const reliable = classes.filter((x) => x.level === "reliable");
const care = classes.filter((x) => x.level === "care");
const pct = (v) => `${(v * 100).toFixed(1)}%`;
const handsText = (h) => (h >= 1.8 ? "2" : h <= 1.05 ? "1" : "1 or 2");
const date = new Date().toISOString().slice(0, 10);

const card = (x) => {
  const hands = shapes[x.c]?.hands ?? [];
  const size = hands.length > 1 ? 92 : 120;
  return `<div class="card-sign${x.level === "care" ? " care" : ""}">
    <div class="card-head"><b>${x.c}</b><span>${handsText(x.hands) === "1" ? "1 hand" : `${handsText(x.hands)} hands`} · ${pct(x.r)}</span></div>
    <div class="hands">${hands.map((h) => handSvg(h, size)).join("")}</div>
    ${MOTION.has(x.c) ? '<div class="tip">Moves in ISL: hold the end position</div>' : ""}
  </div>`;
};
const practice = model.classes.map((c) => card(classes.find((x) => x.c === c))).join("");
const legend = FINGER_COLORS.map((f) => `<span><i style="background:${f.color}"></i>${f.name}</span>`).join("");

const RULES = [
  ["One", "Index finger extended; other fingers and thumb folded."],
  ["Two", "Index and middle fingers extended; others folded."],
  ["Three", "Index, middle and ring fingers extended; pinky and thumb folded."],
  ["Four", "All four fingers extended; thumb folded across the palm."],
  ["Five", "Open hand: all five digits extended."],
  ["Good", "Fist with the thumb pointing up."],
];

const row = (x) => `<tr><td class="sign">${x.c}</td><td>${/^\d$/.test(x.c) ? "Number" : "Letter"}</td><td class="num">${pct(x.r)}</td><td class="num">${handsText(x.hands)}</td><td>${x.notes.join("; ") || "—"}</td></tr>`;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>SignBridge: supported gestures</title>
<style>
  @page { size: A4; margin: 18mm 16mm 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", system-ui, sans-serif; color: #1c1f24; font-size: 10pt; line-height: 1.45; margin: 0; }
  h1 { font-size: 22pt; margin: 0 0 2mm; letter-spacing: -0.01em; }
  h2 { font-size: 13pt; margin: 8mm 0 2mm; padding-bottom: 1.5mm; border-bottom: 1.5px solid #1c1f24; }
  h3 { font-size: 10.5pt; margin: 5mm 0 1.5mm; }
  p { margin: 0 0 2.5mm; }
  .meta { color: #5b616b; font-size: 9pt; margin-bottom: 5mm; }
  .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin: 4mm 0; }
  .card { border: 1px solid #d5d8dd; border-radius: 3mm; padding: 3mm 3.5mm; }
  .card b { display: block; font-size: 16pt; line-height: 1.1; }
  .card span { color: #5b616b; font-size: 8.5pt; }
  .grid { display: grid; grid-template-columns: repeat(9, 1fr); gap: 1.5mm; margin: 2mm 0 3mm; }
  .chip { border: 1px solid #9fd3b0; background: #eef8f1; border-radius: 2mm; text-align: center; font-size: 15pt; font-weight: 600; padding: 1.5mm 0; }
  .chip.care { border-color: #e8c787; background: #fdf6e7; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; margin: 2mm 0; }
  th { text-align: left; font-weight: 600; color: #5b616b; border-bottom: 1px solid #1c1f24; padding: 1.5mm 2mm; }
  td { border-bottom: 1px solid #e4e6ea; padding: 1.3mm 2mm; vertical-align: top; }
  td.sign { font-weight: 700; font-size: 11pt; width: 12mm; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .note { background: #f4f5f7; border-left: 3px solid #1c1f24; padding: 2.5mm 3.5mm; margin: 3mm 0; }
  ul { margin: 0 0 2.5mm; padding-left: 5mm; }
  li { margin-bottom: 1mm; }
  .legend { font-size: 8.5pt; color: #5b616b; }
  .page-break { break-before: page; }
  .practice { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2.5mm; }
  .card-sign { border: 1px solid #cfe7d7; border-radius: 3mm; padding: 2mm 2.5mm 2.5mm; break-inside: avoid; }
  .card-sign.care { border-color: #ecd3a0; background: #fffbf2; }
  .card-head { display: flex; justify-content: space-between; align-items: baseline; }
  .card-head b { font-size: 17pt; line-height: 1; }
  .card-head span { font-size: 7.5pt; color: #5b616b; }
  .hands svg { max-width: 48%; height: auto; }
  .hands svg:only-child { max-width: 80%; }
  h2, h3 { break-after: avoid; }
  .hands { display: flex; justify-content: center; align-items: center; min-height: 32mm; }
  .tip { font-size: 7.5pt; color: #8a5a00; text-align: center; }
  .words { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3mm; }
  .word { border: 1px solid #d5d8dd; border-radius: 3mm; padding: 2.5mm 3mm; break-inside: avoid; }
  .word .card-head b { font-size: 13pt; }
  .frames { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5mm; margin: 1.5mm 0; }
  .frame { position: relative; background: #eef1f4; border-radius: 2mm; overflow: hidden; }
  .frame svg { display: block; width: 100%; height: auto; }
  .frame em { position: absolute; left: 1.5mm; top: 0.8mm; font-style: normal; font-size: 7pt; font-weight: 700; color: #5b616b; }
  .word p { font-size: 8.5pt; margin: 0 0 1mm; line-height: 1.35; }
  .how { font-size: 7.5pt; color: #2f6fb5; font-weight: 600; }
  .legend-row { display: flex; gap: 4mm; flex-wrap: wrap; font-size: 8.5pt; margin: 1mm 0 3mm; }
  .legend-row i { display: inline-block; width: 3mm; height: 3mm; border-radius: 50%; margin-right: 1mm; vertical-align: -0.3mm; }
</style></head><body>

<h1>SignBridge: signs it can identify</h1>
<div class="meta">Generated ${date} from the trained model file (public/models/isl-mlp.json, trained ${model.trainedAt.slice(0, 10)}).</div>

<div class="note"><b>No sign is guaranteed to be read correctly every time.</b> The accuracy figures below were measured on held-out photos from the training dataset. Those photos are very similar to the training photos and come from few signers, so expect lower accuracy for a new signer, other lighting or another camera. The figures show which signs the system handles best, not a promise that they never fail.</div>

<div class="summary">
  <div class="card"><b>${reliable.length}</b><span>signs in the most reliable group (on-device)</span></div>
  <div class="card"><b>${care.length + RULES.length}</b><span>more on-device signs that work with care</span></div>
  <div class="card"><b>Any</b><span>other sign through Gemini AI (needs internet and API quota)</span></div>
</div>

<p>SignBridge uses two detectors at the same time:</p>
<ul>
  <li><b>On-device machine learning</b> reads still handshapes from 21 hand landmarks per hand (MediaPipe). It works offline and gives a result in under a second.</li>
  <li><b>Gemini AI</b> reads short bursts of camera frames. It can read signs with movement and whole words, but it is slower, needs an internet connection and an API key with quota, and it can be wrong.</li>
</ul>
<p>When both read the same moment, a confident Gemini reading (50% or more) replaces the on-device result. If Gemini is unsure, unavailable or out of quota, the on-device result is written.</p>

<h2>1. Most reliable: ISL letters and numbers (on-device)</h2>
<p>Mode "ISL A–Z, 1–9". At least 99.5% correct on held-out test photos, with plenty of training data and no movement needed.</p>
<div class="grid">${reliable.map((x) => `<div class="chip">${x.c}</div>`).join("")}</div>

${words.length ? `<h2 class="page-break">2. Word signs: practice sheet</h2>
<p>${words.length} word signs from the SignBridge library, drawn by the app's signing figure at the start (1), middle (2) and end (3) of each sign. The figure faces you, so its right hand is on your left: mirror it with your own right hand. The arc shows the path of the moving hand.</p>
<div class="note"><b>How words are detected.</b> Word signs move, so the on-device model (trained on still letters and numbers) cannot read them. They are read by <b>Gemini AI</b>, which needs internet and API quota and whose accuracy has not been measured. <b>All these word signs are unverified prototypes</b>: they were authored for this project and not checked by an ISL expert, so compare them with an ISL reference (for example the ISLRTC dictionary) before presenting them as correct ISL.</div>
<div class="words">${wordSheet}</div>` : ""}

<h2 class="page-break">${words.length ? "3" : "2"}. Letters and numbers: practice sheet</h2>
<p>Each drawing is a real hand from the training data: the recorded sample closest to the typical handshape for that sign. Use it to practise before your presentation.</p>
<ul>
  <li><b>Mirror view:</b> drawn the way you see yourself in a mirror or a selfie camera, so you can copy it directly.</li>
  <li><b>Two-handed letters:</b> each hand is drawn on its own. The data does not record where the two hands are relative to each other; in most two-handed ISL letters they touch or overlap in front of the chest.</li>
  <li><b>Flat drawings:</b> the data has no depth, so a finger in front of the palm and one behind it look the same. For a photo of the full sign, see the source image dataset on Kaggle (prathumarikeri/indian-sign-language-isl).</li>
  <li>Green cards are the most reliable signs; amber cards need care (see section ${words.length ? "4" : "3"}).</li>
</ul>
<div class="legend-row">${legend}</div>
<div class="practice">${practice}</div>

<h2 class="page-break">${words.length ? "4" : "3"}. Works with care (on-device)</h2>
<h3>ISL signs with a known weakness</h3>
<div class="grid">${care.map((x) => `<div class="chip care">${x.c}</div>`).join("")}</div>
<table><thead><tr><th>Sign</th><th>Type</th><th>Test accuracy</th><th>Hands</th><th>Why it needs care</th></tr></thead><tbody>${care.map(row).join("")}</tbody></table>

<h3>Six basic handshapes (mode "Handshape rules")</h3>
<p>These are read by hand-written geometry rules, not a trained model. They pass automated tests on synthetic hands (including tilted and jittery hands), but their accuracy on real signers has not been measured.</p>
<table><thead><tr><th>Sign</th><th>Handshape the system looks for</th></tr></thead><tbody>${RULES.map(([n, d]) => `<tr><td class="sign" style="width:18mm">${n}</td><td>${d}</td></tr>`).join("")}</tbody></table>

<h2>${words.length ? "5" : "4"}. Everything else: Gemini AI</h2>
<p>Gemini tries to read any sign in the chosen sign language (ISL by default), including signs with movement, whole words and short phrases such as HELLO, THANK YOU or HOW ARE YOU. Its accuracy has not been measured, so treat its readings as likely, not certain:</p>
<ul>
  <li>Readings below 50% confidence are not written. The app shows them as suggestions to confirm instead.</li>
  <li>It needs a working <code>GEMINI_API_KEY</code> with quota. When the quota is used up (HTTP 429) or the model is busy (HTTP 503), only the on-device signs work.</li>
  <li>Facial grammar and fast continuous signing are not understood reliably.</li>
</ul>

<h2>${words.length ? "6" : "5"}. How to get the best results</h2>
<ul>
  <li>Keep the whole hand, or both hands for two-handed letters, inside the frame, about an arm's length from the camera.</li>
  <li>Use even light and a plain background. Avoid strong light behind you.</li>
  <li><b>Hold each letter or number still</b> for about half a second. While the hand moves, the on-device model deliberately reads nothing.</li>
  <li>To spell a word, sign its letters one after another. Drop your hands for about a second to finish the word.</li>
  <li>To repeat a letter (for example LL), drop the hand briefly between the two letters.</li>
  <li>The on-device ISL model needs at least 85% confidence before it writes anything.</li>
</ul>

<h2>${words.length ? "7" : "6"}. Full test results for ISL letters and numbers</h2>
<p class="legend">Test accuracy: share of held-out test photos of that sign read correctly (${model.samples.validation.toLocaleString("en")} test samples in total, ${model.samples.train.toLocaleString("en")} for training). Hands: hands MediaPipe found per source photo on average. Overall: ${pct(model.validationAccuracy)} on unchanged test photos, ${pct(model.validationAccuracyAugmented)} on tilted, stretched and jittered copies.</p>
<table><thead><tr><th>Sign</th><th>Type</th><th>Test accuracy</th><th>Hands</th><th>Notes</th></tr></thead><tbody>${classes.map(row).join("")}</tbody></table>

<h2>${words.length ? "8" : "7"}. Data source</h2>
<p>The on-device ISL model was trained on keypoint.csv from github.com/Anvesha3116/Python_project: 60,693 hand-landmark rows extracted from the Kaggle image dataset prathumarikeri/indian-sign-language-isl. Neither source states a licence; check the Kaggle dataset terms before use beyond study or demonstration. To retrain: <code>node scripts/train-isl.mjs &lt;keypoint.csv&gt; --epochs 60</code>. To rebuild this PDF: <code>node scripts/gesture-report.mjs</code>.</p>
</body></html>`;

const dir = join(tmpdir(), "signbridge-report");
mkdirSync(dir, { recursive: true });
const htmlPath = join(dir, "supported-gestures.html");
rmSync(join(dir, "supported-gestures.pdf"), { force: true });
writeFileSync(htmlPath, html);

const browsers = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];
const browser = browsers.find((b) => existsSync(b));
if (!browser) {
  console.error(`No Chrome or Edge found. Open ${htmlPath} and print it to PDF.`);
  process.exit(1);
}
const tmpPdf = join(dir, "supported-gestures.pdf");
execFileSync(browser, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(dir, "profile")}`, `--print-to-pdf=${tmpPdf}`, pathToFileURL(htmlPath).href], { stdio: "ignore" });
if (!existsSync(tmpPdf)) {
  console.error("The browser did not produce a PDF.");
  process.exit(1);
}
try {
  copyFileSync(tmpPdf, OUT);
  console.log(`saved ${OUT}`);
} catch {
  // the old PDF is open in a viewer (Windows locks it): save next to it instead
  const alt = OUT.replace(/\.pdf$/, `-${date}-${Date.now() % 100000}.pdf`);
  copyFileSync(tmpPdf, alt);
  console.log(`${OUT} is open in another program; saved ${alt}`);
}
