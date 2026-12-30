// Converts the IDSLD videos (MPEG-4 Part 2 "mp4v", which browsers cannot
// decode) to H.264 at 15 fps, 480 px wide, so scripts/extract-dynamic.mjs can
// read them in headless Chrome.
//
//   node scripts/convert-idsld.mjs [--src datasets/idsld] [--dst datasets/idsld-h264] [--jobs 4] [--ffmpeg-core <dir>]
//
// Uses ffmpeg compiled to WebAssembly (@ffmpeg/core 0.12), because Windows
// Smart App Control blocks unsigned native ffmpeg builds. It is a one-off
// dataset tool, not an app dependency, so it is not in package.json: install
// it outside the project, e.g.
//   mkdir ..\tools-ffmpeg && cd ..\tools-ffmpeg && npm init -y && npm i @ffmpeg/core@0.12
// and pass --ffmpeg-core ..\tools-ffmpeg\node_modules\@ffmpeg\core
//
// Notes: this ffmpeg.wasm build crashes in its JPEG encoder on some clips, and
// a core instance cannot be reused after a crash, so each video runs in its
// own child process.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const CORE = resolve(root, opt("ffmpeg-core", "../tools-ffmpeg/node_modules/@ffmpeg/core"));

// ---- child: convert one file ---------------------------------------------------------
if (args[0] === "--one") {
  const [, inp, out] = args;
  globalThis.self = globalThis;
  globalThis.location = { href: import.meta.url };
  const { default: createFFmpegCore } = await import(pathToFileURL(join(CORE, "dist/esm/ffmpeg-core.js")).href);
  const core = await createFFmpegCore({ wasmBinary: readFileSync(join(CORE, "dist/esm/ffmpeg-core.wasm")) });
  core.FS.writeFile("in.mp4", readFileSync(inp));
  const ret = core.exec("-i", "in.mp4", "-vf", "fps=15,scale=480:-2", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "20", "-pix_fmt", "yuv420p", "-an", "out.mp4");
  if (ret !== 0) process.exit(1);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, core.FS.readFile("out.mp4"));
  process.exit(0);
}

// ---- parent: run every video ---------------------------------------------------------
if (!existsSync(join(CORE, "dist/esm/ffmpeg-core.js"))) {
  console.error(`@ffmpeg/core not found at ${CORE}; see the comment at the top of this script`);
  process.exit(1);
}
const SRC = resolve(root, opt("src", "datasets/idsld"));
const DST = resolve(root, opt("dst", "datasets/idsld-h264"));
const JOBS = Number(opt("jobs", 4));
const jobs = [];
for (const c of readdirSync(SRC).sort())
  for (const f of readdirSync(join(SRC, c)).sort()) if (f.toLowerCase().endsWith(".mp4") && !existsSync(join(DST, c, f))) jobs.push([join(SRC, c, f), join(DST, c, f)]);
console.log(`${jobs.length} videos to convert`);
const self = new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
let done = 0;
const failed = [];
await Promise.all(
  Array.from({ length: JOBS }, async () => {
    while (jobs.length) {
      const [inp, out] = jobs.shift();
      const code = await new Promise((res) => spawn(process.execPath, [self, "--one", inp, out, "--ffmpeg-core", CORE], { stdio: "ignore" }).on("exit", res));
      if (code !== 0) failed.push(inp);
      process.stdout.write(`\r${++done} converted, ${failed.length} failed   `);
    }
  }),
);
console.log(failed.length ? `\nfailed: ${failed.join(", ")}` : "\ndone");
