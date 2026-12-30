// Downloads selected words of the INCLUDE dataset (Indian Sign Language, signed
// by deaf students of St. Louis School for the Deaf, Chennai; CC BY 4.0,
// https://zenodo.org/records/4010759) one video at a time from its Kaggle copy.
// The full dataset is 56 GB; the default words are about 6 GB.
//
//   node scripts/download-include.mjs [--words "How are you,Doctor"] [--dst datasets/include] [--takes 1] [--dry]
//
// Writes <dst>/<Word>/<signer group>_<clip>.mov. It can be stopped and run
// again: files already complete are skipped.
//
// INCLUDE does not name its signers. Clips of a word were filmed in runs of
// three or four with consecutive camera numbers, one person per run, so each
// run becomes a signer group (g1, g2, …) that can be held out when testing.

import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const REF = "ravijavitharana/include50g";
const API = "https://www.kaggle.com/api/v1/datasets";
const DST = resolve(root, opt("dst", "datasets/include"));
const JOBS = 2;
const TAKES = Number(opt("takes", 99)); // clips per signer group; 1 is enough for "some other sign" examples
const WORDS = opt(
  "words",
  "Hello,Thank you,Good Morning,Good afternoon,Good evening,Good night,How are you,Alright,I,You,Mother,Father,Friend,Doctor,House,School,Hospital,Good,Bad,Happy,Sick,Hot,Cold,Money,Medicine",
).split(",");

const files = [];
let token = "";
do {
  const r = await fetch(`${API}/list/${REF}?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
  if (!r.ok) throw new Error(`file list: HTTP ${r.status}`);
  const j = await r.json();
  files.push(...j.datasetFiles.map((f) => ({ name: f.name, size: f.totalBytes })));
  token = j.nextPageTokenNullable ?? "";
} while (token);

const jobs = [];
for (const word of WORDS) {
  const clips = files
    .filter((f) => f.name.split("/").at(-2)?.replace(/^\d+\. /, "").toLowerCase() === word.toLowerCase())
    .map((f) => ({ ...f, n: Number(f.name.match(/(\d+)\D*\.\w+$/)?.[1] ?? 0) }))
    .filter((f) => f.n)
    .sort((a, b) => a.n - b.n);
  // a gap in the camera numbers, or a fifth clip in a row, starts the next signer group
  let group = 0;
  let run = 0;
  clips.forEach((c, i) => {
    if (i === 0 || c.n - clips[i - 1].n > 2) {
      group++;
      run = 0;
    }
    run++;
    if (run > TAKES) return;
    const ext = c.name.split(".").at(-1).toLowerCase();
    jobs.push({ ...c, out: join(DST, word, `g${group}_${c.n}.${ext}`) });
  });
  console.log(`${word}: ${clips.length} clips, ${group} signer groups`);
}
const todo = jobs.filter((j) => !existsSync(j.out));
console.log(`${jobs.length} clips, ${(jobs.reduce((s, j) => s + j.size, 0) / 1e9).toFixed(1)} GB; ${todo.length} left to download`);
if (args.includes("--dry")) process.exit(0);

let done = 0;
let stopped = null;
await Promise.all(
  Array.from({ length: JOBS }, async () => {
    while (todo.length && !stopped) {
      const j = todo.shift();
      mkdirSync(join(j.out, ".."), { recursive: true });
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const r = await fetch(`${API}/download/${REF}/${encodeURIComponent(j.name)}`);
          if (r.status === 403 || r.status === 429) {
            stopped = `the server refused further downloads (HTTP ${r.status}); try again later`;
            return;
          }
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          await pipeline(Readable.fromWeb(r.body), createWriteStream(`${j.out}.part`));
          if (statSync(`${j.out}.part`).size !== j.size) throw new Error("incomplete file");
          renameSync(`${j.out}.part`, j.out);
          break;
        } catch (e) {
          if (attempt === 3) console.log(`failed ${j.name}: ${e.message}`);
          else await new Promise((res) => setTimeout(res, 3000 * attempt));
        }
      }
      if (++done % 25 === 0) console.log(`${done} downloaded, ${todo.length} left`);
    }
  }),
);
console.log(stopped ?? "done");
