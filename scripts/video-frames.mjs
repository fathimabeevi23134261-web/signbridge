// Turns sign videos into small still frames that extract-dynamic.mjs --images can read.
// Needed because browsers cannot decode the MPEG-4 Part 2 videos of the word datasets.
//
//   node scripts/video-frames.mjs --ffmpeg <path to ffmpeg> --videos datasets/words --out datasets/word-frames [--per 2] [--others 1]
//
// Words with 4 clips or fewer are only "some other sign" examples: --others keeps that many of each.
// Writes <out>/<word>/<signer_clip>/001.jpg, 002.jpg … at 12 frames per second. Safe to run again.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : dflt);
const VIDEOS = resolve(root, opt("videos"));
const OUT = resolve(root, opt("out"));
const PER = Number(opt("per", 2));
const OTHERS = Number(opt("others", 1));

const jobs = [];
for (const word of readdirSync(VIDEOS)) {
  const clips = readdirSync(join(VIDEOS, word)).filter((f) => /\.(mp4|mov)$/i.test(f)).sort();
  const kept = {};
  clips.forEach((f, i) => {
    const signer = f.split("_")[0];
    if (clips.length <= 4 ? i >= OTHERS : (kept[signer] = (kept[signer] ?? 0) + 1) > PER) return;
    const out = join(OUT, word, f.replace(/\.\w+$/, ""));
    if (!existsSync(out)) jobs.push({ path: join(VIDEOS, word, f), out });
  });
}
const total = jobs.length;
console.log(`${total} clips to convert`);
let done = 0;
let failed = 0;
const started = Date.now();
await Promise.all(
  Array.from({ length: Number(opt("jobs", 2)) }, async () => {
    while (jobs.length) {
      const j = jobs.shift();
      const part = `${j.out}.part`;
      rmSync(part, { recursive: true, force: true });
      mkdirSync(part, { recursive: true });
      const code = await new Promise((res) =>
        spawn(opt("ffmpeg", "ffmpeg"), ["-v", "error", "-threads", "2", "-i", j.path, "-an", "-vf", "fps=12,scale=640:-2", "-q:v", "4", join(part, "%03d.jpg")], { stdio: ["ignore", "ignore", "inherit"] }).on("exit", res).on("error", () => res(1)),
      );
      if (code === 0) renameSync(part, j.out);
      else failed++;
      if (++done % 100 === 0 || done === total) console.log(`${done}/${total}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
    }
  }),
);
console.log(`FRAMESREADY, ${failed} failed`);
