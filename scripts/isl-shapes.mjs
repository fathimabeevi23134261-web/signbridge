// Picks a representative handshape for every ISL class from the training CSV,
// for reference drawings (practice sheet in the gestures PDF).
//
//   node scripts/isl-shapes.mjs <keypoint.csv> [--out public/models/isl-shapes.json]
//
// Two-handed letters were stored one hand per row, so their rows are split
// into two clusters (k-means, k = 2) and each cluster gives one hand. The
// sample nearest each cluster centre (a real recorded hand, not an average)
// is kept. Coordinates stay as in the CSV: relative to the wrist, from
// mirrored (selfie-view) images, scaled so the largest value is 1.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const csvPath = args.find((a) => !a.startsWith("--"));
const outIdx = args.indexOf("--out");
const OUT = resolve(outIdx >= 0 ? args[outIdx + 1] : "public/models/isl-shapes.json");
if (!csvPath) {
  console.error("usage: node scripts/isl-shapes.mjs <keypoint.csv> [--out path]");
  process.exit(1);
}

const byClass = new Map();
for (const line of readFileSync(csvPath, "utf8").split(/\r?\n/)) {
  const parts = line.split(",");
  if (parts.length !== 43) continue;
  const v = parts.slice(1).map(Number);
  if (v.some((x) => !Number.isFinite(x))) continue;
  if (!byClass.has(parts[0])) byClass.set(parts[0], []);
  byClass.get(parts[0]).push(v);
}

const d2 = (a, b) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
const mean = (rows) => rows[0].map((_, i) => rows.reduce((s, r) => s + r[i], 0) / rows.length);

function kmeans(rows, k) {
  // deterministic init: first row, then the row farthest from it
  const centres = [rows[0]];
  if (k === 2) centres.push(rows.reduce((best, r) => (d2(r, rows[0]) > d2(best, rows[0]) ? r : best), rows[0]));
  let assign = [];
  for (let it = 0; it < 20; it++) {
    assign = rows.map((r) => (k === 2 && d2(r, centres[1]) < d2(r, centres[0]) ? 1 : 0));
    for (let c = 0; c < k; c++) {
      const members = rows.filter((_, i) => assign[i] === c);
      if (members.length) centres[c] = mean(members);
    }
  }
  return centres.map((centre, c) => {
    const members = rows.filter((_, i) => assign[i] === c);
    const medoid = members.reduce((best, r) => (d2(r, centre) < d2(best, centre) ? r : best), members[0]);
    return { share: members.length / rows.length, hand: medoid.map((x) => Math.round(x * 1000) / 1000) };
  });
}

const IMAGES_PER_CLASS = 1200; // source dataset: 1,200 photos per class
const shapes = {};
for (const [label, rows] of [...byClass.entries()].sort()) {
  const handsPerImage = rows.length / IMAGES_PER_CLASS;
  const twoHanded = handsPerImage >= 1.5;
  const clusters = kmeans(rows, twoHanded ? 2 : 1).sort((a, b) => b.share - a.share);
  shapes[label] = { handsPerImage: Math.round(handsPerImage * 100) / 100, hands: clusters.map((c) => c.hand) };
}
writeFileSync(OUT, JSON.stringify({ source: "keypoint.csv (Kaggle prathumarikeri/indian-sign-language-isl via github.com/Anvesha3116/Python_project)", view: "mirrored (selfie view)", shapes }));
console.log(`saved ${OUT}: ${Object.keys(shapes).length} classes`);
