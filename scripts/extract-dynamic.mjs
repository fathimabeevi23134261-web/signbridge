// Extracts MediaPipe hand landmarks from the IDSLD sign videos, so the dynamic
// sign model can be trained on landmark sequences (never on pixels).
//
//   node scripts/extract-dynamic.mjs [--videos datasets/idsld-h264] [--out datasets/idsld-landmarks.json] [--fps 15]
//
// No Python or native packages: a tiny local HTTP server serves a page that
// runs the same Hand Landmarker as the app (public/mediapipe) inside headless
// Chrome or Edge, and posts the landmarks back. Nothing leaves this machine.
//
// The IDSLD videos are MPEG-4 Part 2, which browsers cannot decode, so they are
// first converted to H.264 (see docs/DYNAMIC_SIGNS.md):
//   <videos>/<Class name>/<signer>_base_<n>.mp4
//
// INCLUDE videos (scripts/download-include.mjs) can be read as they are:
//   node scripts/extract-dynamic.mjs --gpu --all --videos datasets/include --out datasets/include-landmarks.json --source "INCLUDE (AI4Bharat), CC BY 4.0"
//
// --images reads folders of still frames, <videos>/<sentence>/<take>/<frame>.jpg, as one
// clip per take (scripts/download-isl-frames.mjs); --per N keeps N clips per sign and signer.

import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const VIDEOS = resolve(root, opt("videos", "datasets/idsld-h264"));
const OUT = resolve(root, opt("out", "datasets/idsld-landmarks.json"));
const FPS = Number(opt("fps", 15));
const GPU = args.includes("--gpu"); // run the hand model on the graphics card (much faster where it works)
const PAGES = Number(opt("pages", 2)); // headless browsers working in parallel (each needs ~300 MB)

// Basic communication words: every base clip. The animal signs are only used as
// "some other movement" examples, so two takes per signer are enough.
const WORDS = opt("words", "Good Morning,Hello,Hug,Thank you,What_is_your_name,Wrong").split(",");
const OTHER_TAKES = Number(opt("other-takes", 2));
const POSE = args.includes("--pose"); // also read the nose and shoulders, twice a second as the app does
const ALL = args.includes("--all"); // every clip of every folder
const FOLDERS = opt("folders", "").split(",").filter(Boolean); // only these signs
const SOURCE = opt("source", "Indian Dynamic Sign Language Dataset (Kaggle: pratikshadewarde/indian-dynamic-sign-language-dataset), base videos only");

const IMAGES = args.includes("--images");
const PER = Number(opt("per", Infinity));
const HEAD = Number(opt("limit", Infinity)); // stop after this many clips (to measure speed)

const videos = [];
for (const cls of readdirSync(VIDEOS).sort()) {
  const dir = join(VIDEOS, cls);
  if (!statSync(dir).isDirectory() || (FOLDERS.length && !FOLDERS.includes(cls))) continue;
  if (IMAGES) {
    for (const take of readdirSync(dir).sort()) {
      if (take.endsWith(".part")) continue;
      const images = readdirSync(join(dir, take)).filter((n) => /\.(jpe?g|png)$/i.test(n)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
      const signer = take.match(/^([sg]\d+)_/)?.[1] ?? `s${take}`;
      if (images.length) videos.push({ id: videos.length, label: cls, signer, file: take, path: join(dir, take), images });
    }
    continue;
  }
  const kept = {};
  for (const f of readdirSync(dir).sort()) {
    if (![".mp4", ".mov"].includes(extname(f).toLowerCase())) continue;
    if (!ALL && !WORDS.includes(cls) && Number(f.match(/_(\d+)\.mp4$/i)?.[1] ?? 1) > OTHER_TAKES) continue;
    const signer = f.match(/^([sg]\d+)_/)?.[1] ?? "unknown";
    if ((kept[signer] = (kept[signer] ?? 0) + 1) > PER) continue;
    videos.push({ id: videos.length, label: cls, signer, file: f.replace(/\.(mp4|mov)$/i, ""), path: join(dir, f) });
  }
}
if (videos.length > HEAD) videos.length = HEAD;
if (!videos.length) {
  console.error(`no videos found under ${VIDEOS}`);
  process.exit(1);
}
console.log(`${videos.length} clips at ${FPS} fps`);

const PAGE = `<!doctype html><meta charset="utf-8"><body><video id="v" muted playsinline></video><script type="module">
import { FilesetResolver, HandLandmarker, PoseLandmarker } from "/tasks-vision/vision_bundle.mjs";
const FPS = ${FPS};
const worker = Number(new URLSearchParams(location.search).get("w") ?? 0);
const list = (await (await fetch("/list")).json()).filter((_, i) => i % ${PAGES} === worker);
const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const v = document.getElementById("v");
const once = (el, ev) => new Promise((res, rej) => {
  el.addEventListener(ev, res, { once: true });
  el.addEventListener("error", () => rej(new Error("video error " + (el.error?.code ?? "?") + " " + (el.error?.message ?? ""))), { once: true });
});
// one landmarker per page; clips are spaced 10 s apart in its clock so
// tracking from the previous clip is dropped
const makeLandmarker = () => HandLandmarker.createFromOptions(fileset, {
  baseOptions: { modelAssetPath: "/mediapipe/models/hand_landmarker.task", delegate: "${GPU ? "GPU" : "CPU"}" },
  runningMode: "VIDEO", numHands: 2,
  minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
});
const makePose = () => ${POSE} ? PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: "/mediapipe/models/pose_landmarker_lite.task", delegate: "${GPU ? "GPU" : "CPU"}" }, runningMode: "VIDEO", numPoses: 1 }) : null;
let lm = await makeLandmarker();
let pose = await makePose();
let clock = 0;
setInterval(() => fetch("/list").catch(() => window.close()), 5000);
for (const item of list) {
  for (let attempt = 1; attempt <= 2; attempt++) try {
    if (!item.images) {
      v.src = "/video/" + item.id;
      await once(v, "loadeddata");
    }
    // Step through the clip by seeking to the middle of every frame: no frame
    // is skipped, and the speed is limited by the CPU, not by playback time.
    const frames = [];
    let seekMs = 0;
    let detectMs = 0;
    const base = clock + 10000;
    const count = item.images || Math.max(1, Math.floor(v.duration * FPS + 0.01));
    let pic = v;
    // the next image is fetched while this one is read
    const load = async (i) => (i < count ? createImageBitmap(await (await fetch("/image/" + item.id + "/" + i)).blob()) : null);
    let next = item.images ? load(0) : null;
    for (let i = 0; i < count; i++) {
      const t0 = performance.now();
      if (item.images) {
        if (pic !== v) pic.close();
        pic = await next;
        next = load(i + 1);
      } else {
        const seeked = once(v, "seeked");
        v.currentTime = Math.min(v.duration - 0.001, (i + 0.5) / FPS);
        await seeked;
      }
      const t1 = performance.now();
      clock = base + Math.round((i * 1000) / FPS);
      const res = lm.detectForVideo(pic, clock);
      const body = pose && i % Math.round(FPS / 2) === 0 ? pose.detectForVideo(pic, clock).landmarks[0] : null;
      seekMs += t1 - t0;
      detectMs += performance.now() - t1;
      frames.push({ t: r4(i / FPS), ...(body ? { b: [0, 11, 12].flatMap((k) => [r4(body[k].x), r4(body[k].y)]) } : {}), hands: res.landmarks.map((pts, k) => ({
        h: res.handedness[k]?.[0]?.categoryName ?? "Right",
        s: r4(res.handedness[k]?.[0]?.score ?? 0),
        p: pts.flatMap((q) => [r4(q.x), r4(q.y), r4(q.z)]),
      })) });
    }
    clock = base + Math.round((count * 1000) / FPS);
    await fetch("/result", { method: "POST", body: JSON.stringify({ id: item.id, width: pic.videoWidth ?? pic.width, height: pic.videoHeight ?? pic.height, duration: item.images ? count / FPS : v.duration, seekMs, detectMs, frames }) });
    break;
  } catch (e) {
    // after an error the landmarker rejects every later frame, so start a new one
    try { lm.close(); } catch {}
    try { pose?.close(); } catch {}
    lm = await makeLandmarker();
    pose = await makePose();
    clock = 0;
    await fetch("/log", { method: "POST", body: "retry " + item.id + ": " + String(e?.message ?? e).slice(0, 300) });
    if (attempt === 2) await fetch("/result", { method: "POST", body: JSON.stringify({ id: item.id, error: String(e?.message ?? e) }) });
  }
}
await fetch("/done?w=" + worker, { method: "POST" });
</script>`;

const types = { ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm", ".task": "application/octet-stream", ".mp4": "video/mp4", ".mov": "video/mp4" };
const results = new Map();
// resume: clips already in the output file are not read again (delete it to start over)
if (existsSync(OUT)) {
  for (const { label, file, signer: _signer, ...r } of JSON.parse(readFileSync(OUT, "utf8")).clips) {
    const v = videos.find((x) => x.label === label && x.file === file);
    if (v && r.frames) results.set(v.id, r);
  }
  if (results.size) console.log(`${results.size} clips already read`);
}
let pagesDone = 0;
const browsers = [];
let finished = false;

function sendFile(req, res, path) {
  if (!existsSync(path)) return res.writeHead(404).end();
  const size = statSync(path).size;
  const type = types[extname(path).toLowerCase()] ?? "application/octet-stream";
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    return createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
  createReadStream(path).pipe(res);
}

/** Closes the headless browsers with all their child processes (kill() alone leaves those running on Windows). */
function stopBrowsers() {
  for (const b of browsers) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(b.pid), "/T", "/F"], { stdio: "ignore" });
    else b.kill();
  }
}
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    finished = true;
    save();
    stopBrowsers();
    process.exit(1);
  });

function save() {
  const out = {
    format: "signbridge-dynamic-landmarks-v1",
    source: SOURCE,
    fps: FPS,
    extractedAt: new Date().toISOString(),
    clips: videos.map((v) => ({ label: v.label, signer: v.signer, file: v.file, ...results.get(v.id) })).filter((c) => c.frames),
  };
  if (!out.clips.length) {
    console.error("\nno clip could be read; output not written");
    process.exitCode = 1;
  } else {
    writeFileSync(OUT + ".tmp", JSON.stringify(out));
    renameSync(OUT + ".tmp", OUT);
  }
  return out;
}

function finish() {
  const out = save();
  const failed = videos.filter((v) => !results.get(v.id)?.frames);
  console.log(`\nwrote ${out.clips.length} clips to ${OUT}`);
  if (failed.length) console.log(`failed ${failed.length}: ${failed.slice(0, 10).map((v) => `${v.label}/${v.file} (${results.get(v.id)?.error ?? "no result"})`).join(", ")}${failed.length > 10 ? " …" : ""}`);
  finished = true;
  stopBrowsers();
  server.close();
  setTimeout(() => process.exit(), 300);
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") return res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
  if (url.pathname === "/list") return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(videos.filter((v) => !results.has(v.id)).map(({ id, images }) => ({ id, images: images?.length }))));
  if (url.pathname.startsWith("/video/")) return sendFile(req, res, videos[Number(url.pathname.slice(7))]?.path ?? "");
  if (url.pathname.startsWith("/image/")) {
    const [id, i] = url.pathname.slice(7).split("/").map(Number);
    return sendFile(req, res, join(videos[id].path, videos[id].images[i]));
  }
  if (url.pathname.startsWith("/tasks-vision/")) return sendFile(req, res, join(root, "node_modules/@mediapipe/tasks-vision", url.pathname.slice(14).replace(/\.\./g, "")));
  if (url.pathname.startsWith("/mediapipe/")) return sendFile(req, res, join(root, "public", url.pathname.replace(/\.\./g, "")));
  if (req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(204).end();
      if (url.pathname === "/log") return console.log(`\n${body}`);
      if (url.pathname === "/done") {
        if (++pagesDone === PAGES) finish();
        return;
      }
      const { seekMs, detectMs, ...r } = JSON.parse(body);
      results.set(r.id, r);
      if (results.size % 10 === 0) save();
      const v = videos[r.id];
      const seen = r.frames ? r.frames.filter((f) => f.hands.length).length : 0;
      process.stdout.write(`\r${results.size}/${videos.length}  ${v.label}/${v.file}: ${r.error ? `ERROR ${r.error}` : `${seen}/${r.frames.length} frames with hands, ${Math.round(seekMs / r.frames.length)} ms seek + ${Math.round(detectMs / r.frames.length)} ms detect per frame`}        `);
    });
    return;
  }
  res.writeHead(404).end();
});

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const exe = candidates.find((p) => existsSync(p));
  if (!exe) {
    console.error("Chrome or Edge not found; set CHROME_PATH");
    process.exit(1);
  }
  for (let w = 0; w < PAGES; w++) {
    // one browser per worker, each with its own throwaway profile
    const profile = mkdtempSync(join(tmpdir(), "signbridge-extract-"));
    const b = spawn(exe, ["--headless=new", ...(GPU ? [] : ["--disable-gpu"]), "--autoplay-policy=no-user-gesture-required", "--disable-background-media-suspend", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--no-first-run", "--no-default-browser-check", "--mute-audio", `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/?w=${w}`], { stdio: "ignore" });
    browsers.push(b);
    b.on("exit", () => {
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {}
      if (!finished && results.size < videos.length) {
        console.error(`\nbrowser ${w} exited early (${results.size}/${videos.length} done)`);
        finish();
      }
    });
  }
});
