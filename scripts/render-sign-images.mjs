// Draws the pictures used on sign cards with the app's own 3D signer:
//   public/avatar/signs/<id>.webp       a still from the middle of the sign
//   public/avatar/signs/<id>-play.webp  a strip of frames, played on hover
//   public/avatar/hello.webp            the larger still on Text to Sign
//   public/avatar/hero.webp             the closer still on the dashboard
// and src/animation/sign-images.json, which a test compares with the signs.
// Run after changing a sign or the signer: node scripts/render-sign-images.mjs
// Needs Google Chrome (set CHROME to its path if it is not found).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "avatar");
const ts = createRequire(join(root, "package.json"))("typescript");
const chrome = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) throw new Error("Google Chrome was not found. Set CHROME to its path.");

const page = `
import { SignerScene } from "/src/animation/three/SignerScene.ts";
import { resolvePose3d } from "/src/animation/three/pose3d.ts";
import { compileTimeline } from "/src/animation/timeline.ts";
import { SIGN_CLIPS } from "/src/animation/timelines/signs.ts";
const W = 320, H = 280, FRAMES = 14;
const post = (name, body) => fetch("/save?name=" + encodeURIComponent(name), { method: "POST", body });
const blob = (c, q) => new Promise((r) => c.toBlob(r, "image/webp", q));
const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
try {
  const gl = document.createElement("canvas");
  const s = await new Promise((ok, no) => { const scene = new SignerScene(gl, (m) => no(new Error(m)), "hero", () => ok(scene)); });
  s.renderer.setPixelRatio(1);
  const draw = (tl, t, ctx, x, w, h) => { s.setPose(resolvePose3d(tl, t)); s.renderer.render(s.scene, s.camera); ctx.drawImage(gl, x, 0, w, h); };
  const manifest = {};
  s.resize(W * 1.5, H * 1.5);
  for (const clip of SIGN_CLIPS.filter((c) => c.keyframes.length)) {
    const tl = compileTimeline([clip]), k = tl.clips[0], mid = (k.start + k.end) / 2;
    const still = sheet(W, H);
    draw(tl, mid, still.getContext("2d"), 0, W, H);
    await post("signs/" + clip.id + ".webp", await blob(still, 0.82));
    // starts at the still, runs to the end and round again, so hovering never jumps
    const strip = sheet(W * FRAMES, H), ctx = strip.getContext("2d");
    for (let i = 0; i < FRAMES; i++) draw(tl, (mid + (i / FRAMES) * tl.duration) % tl.duration, ctx, i * W, W, H);
    await post("signs/" + clip.id + "-play.webp", await blob(strip, 0.7));
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(clip.keyframes))));
    manifest[clip.id] = { ms: Math.round(tl.duration), hash: [...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("") };
  }
  await post("sign-images.json", JSON.stringify({ frames: FRAMES, signs: manifest }, null, 1) + "\\n");
  s.resize(1440, 1260);
  const tl = compileTimeline([SIGN_CLIPS.find((c) => c.id === "hello")]), hero = sheet(960, 840);
  draw(tl, tl.clips[0].start + (tl.clips[0].end - tl.clips[0].start) * 0.5, hero.getContext("2d"), 0, 960, 840);
  await post("hello.webp", await blob(hero, 0.88));
  s.setPreset("portrait", false);
  hero.getContext("2d").clearRect(0, 0, 960, 840);
  draw(tl, (tl.clips[0].start + tl.clips[0].end) / 2, hero.getContext("2d"), 0, 960, 840);
  await post("hero.webp", await blob(hero, 0.88));
  await fetch("/done", { method: "POST" });
} catch (e) { await fetch("/done", { method: "POST", body: String(e.stack || e) }); }`;

let browser;
const finish = (code, text) => {
  console.log(text);
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(browser.pid), "/T", "/F"]);
  else browser.kill();
  process.exit(code);
};
mkdirSync(join(out, "signs"), { recursive: true });
let saved = 0;
const importMap = '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/":"/node_modules/three/"}}</script>';
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "POST") {
    const parts = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => {
      res.end();
      const body = Buffer.concat(parts);
      if (url.pathname === "/done") return finish(body.length ? 1 : 0, body.length ? body.toString() : `Saved ${saved} files in public/avatar`);
      const name = url.searchParams.get("name");
      if (!/^(signs\/)?[\w-]+\.(webp|json)$/.test(name)) return;
      writeFileSync(name.endsWith(".json") ? join(root, "src", "animation", name) : join(out, name), body);
      saved++;
    });
    return;
  }
  if (url.pathname === "/") return res.writeHead(200, { "Content-Type": "text/html" }).end(`<!doctype html>${importMap}<script type="module" src="/page.js"></script>`);
  if (url.pathname === "/page.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end(page);
  const base = [join(root, url.pathname), join(root, "public", url.pathname)];
  const file = base.flatMap((p) => [p, `${p}.ts`, `${p}.tsx`, join(p, "index.ts")]).find((p) => existsSync(p) && !statSync(p).isDirectory());
  if (!file) return res.writeHead(404).end();
  if (!/\.(m?js|tsx?)$/.test(file)) return res.writeHead(200).end(readFileSync(file));
  const src = readFileSync(file, "utf8");
  const js = /\.tsx?$/.test(file) ? ts.transpileModule(src, { compilerOptions: { module: 99, target: 9, jsx: 4 } }).outputText : src;
  res.writeHead(200, { "Content-Type": "text/javascript" }).end(js);
});
server.listen(0, "127.0.0.1", () => {
  const profile = mkdtempSync(join(tmpdir(), "signbridge-render-"));
  browser = spawn(chrome, ["--headless=new", "--no-first-run", "--disable-extensions", "--enable-unsafe-swiftshader", `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" });
  setTimeout(() => finish(1, "Timed out after 10 minutes"), 600_000);
});
