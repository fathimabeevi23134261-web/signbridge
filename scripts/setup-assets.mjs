// One-time offline preparation: copies the MediaPipe WASM runtime out of
// node_modules and downloads the Hand Landmarker model into public/ so the
// app never fetches them from a CDN at runtime.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const wasmSrc = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmDest = join(root, "public", "mediapipe", "wasm");
const modelDir = join(root, "public", "mediapipe", "models");
const modelPath = join(modelDir, "hand_landmarker.task");
// Official MediaPipe model (Apache-2.0), see README "Data provenance".
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

mkdirSync(wasmDest, { recursive: true });
mkdirSync(modelDir, { recursive: true });

for (const file of readdirSync(wasmSrc)) {
  copyFileSync(join(wasmSrc, file), join(wasmDest, file));
}
console.log(`[setup-assets] MediaPipe WASM copied to public/mediapipe/wasm`);

if (existsSync(modelPath)) {
  console.log("[setup-assets] Hand landmarker model already present");
} else {
  console.log("[setup-assets] Downloading hand landmarker model (one time)...");
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    console.error(`[setup-assets] Model download failed: HTTP ${res.status}`);
    process.exit(1);
  }
  writeFileSync(modelPath, Buffer.from(await res.arrayBuffer()));
  console.log("[setup-assets] Model saved to public/mediapipe/models/hand_landmarker.task");
}
