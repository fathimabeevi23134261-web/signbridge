// Downloads the ready-made still frames of the ISL-CSLTR sentences (1.3 GB) without
// the 7.6 GB of video: reads the archive's file list, then only the bytes it needs.
// Safe to stop and run again.
//
//   node scripts/download-isl-frames.mjs
//
// ISL-CSLTR (Elakkiya R, Natarajan B), CC BY 4.0: https://data.mendeley.com/datasets/kcmpdxky7p/1
// Writes datasets/sentence-frames/<sentence>/<take>/<frame>.jpg

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const OUT = join(root, "datasets/sentence-frames");
const URL_ = "https://www.kaggle.com/api/v1/datasets/download/drblack00/isl-csltr-indian-sign-language-dataset";
const CHUNK = 6e6;
const JOBS = 4;

async function range(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(URL_, { headers: { Range: from < 0 ? `bytes=${from}` : `bytes=${from}-${to}` }, signal: AbortSignal.timeout(180_000) });
      if (r.status !== 206) throw new Error(`HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (from >= 0 && b.length !== to - from + 1) throw new Error("incomplete");
      return { b, total: Number(r.headers.get("content-range").split("/")[1]) };
    } catch (e) {
      if (attempt === 8) throw e;
      await new Promise((res) => setTimeout(res, 3000 * attempt));
    }
  }
}

const u64 = (b, o) => Number(b.readBigUInt64LE(o));
const listFile = join(OUT, "files.json");
let files;
if (existsSync(listFile)) files = JSON.parse(readFileSync(listFile, "utf8"));
else {
  const { b: end, total } = await range(-66000);
  const e = end.lastIndexOf(Buffer.from("504b0506", "hex"));
  let size = end.readUInt32LE(e + 12);
  let at = end.readUInt32LE(e + 16);
  const z = end.lastIndexOf(Buffer.from("504b0606", "hex"));
  if (z >= 0) [size, at] = [u64(end, z + 40), u64(end, z + 48)];
  console.log(`archive ${(total / 1e9).toFixed(1)} GB, file list ${(size / 1e6).toFixed(1)} MB`);
  const { b: dir } = await range(at, at + size - 1);
  files = [];
  for (let p = 0; p < dir.length && dir.readUInt32LE(p) === 0x02014b50; ) {
    const [n, x, c] = [28, 30, 32].map((o) => dir.readUInt16LE(p + o));
    const name = dir.toString("utf8", p + 46, p + 46 + n);
    let raw = dir.readUInt32LE(p + 24);
    let packed = dir.readUInt32LE(p + 20);
    let offset = dir.readUInt32LE(p + 42);
    for (let q = p + 46 + n; q < p + 46 + n + x; q += 4 + dir.readUInt16LE(q + 2)) {
      if (dir.readUInt16LE(q) !== 1) continue;
      let o = q + 4;
      if (raw === 0xffffffff) (raw = u64(dir, o)), (o += 8);
      if (packed === 0xffffffff) (packed = u64(dir, o)), (o += 8);
      if (offset === 0xffffffff) offset = u64(dir, o);
    }
    const m = name.match(/Frames_Sentence_Level\/([^/]+)\/([^/]+)\/([^/]+\.(?:jpe?g|png))$/i);
    if (m) files.push({ out: `${m[1]}/${m[2]}/${m[3]}`, method: dir.readUInt16LE(p + 10), packed, offset, head: n });
    p += 46 + n + x + c;
  }
  files.sort((a, b) => a.offset - b.offset);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(listFile, JSON.stringify(files));
}

const todo = files.filter((f) => !existsSync(join(OUT, f.out)));
const bytes = todo.reduce((s, f) => s + f.packed, 0);
console.log(`${files.length} frames, ${todo.length} left, ${(bytes / 1e6).toFixed(0)} MB`);
// neighbours in the archive are read together (100 bytes or so of header each)
const chunks = [];
for (const f of todo) {
  const end = f.offset + 30 + f.head + 64 + f.packed;
  const c = chunks.at(-1);
  if (c && f.offset - c.end < 200_000 && end - c.from < CHUNK) (c.end = end), c.files.push(f);
  else chunks.push({ from: f.offset, end, files: [f] });
}
const started = Date.now();
let got = 0;
let done = 0;
const all = chunks.length;
await Promise.all(
  Array.from({ length: JOBS }, async () => {
    while (chunks.length) {
      const c = chunks.shift();
      const { b } = await range(c.from, c.end - 1);
      for (const f of c.files) {
        const o = f.offset - c.from;
        if (b.readUInt32LE(o) !== 0x04034b50) throw new Error(`bad entry ${f.out}`);
        const s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28);
        const data = b.subarray(s, s + f.packed);
        if (data.length !== f.packed) throw new Error(`short entry ${f.out}`);
        const path = join(OUT, f.out);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, f.method ? inflateRawSync(data) : data);
      }
      got += b.length;
      if (++done % 10 === 0 || done === all) console.log(`${done}/${all}, ${(got / 1e6).toFixed(0)} MB, ${(got / (Date.now() - started)).toFixed(0)} kB/s`);
    }
  }),
);
console.log("FRAMESDONE");
