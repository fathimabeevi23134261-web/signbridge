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

// Reads the nose and shoulders (Apache-2.0), for the word and sentence models.
const POSE_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

for (const [name, path, url] of [
  ["hand landmarker", modelPath, MODEL_URL],
  ["pose landmarker", join(modelDir, "pose_landmarker_lite.task"), POSE_URL],
]) {
  if (existsSync(path)) {
    console.log(`[setup-assets] ${name} model already present`);
    continue;
  }
  console.log(`[setup-assets] Downloading ${name} model (one time)...`);
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[setup-assets] Model download failed: HTTP ${res.status}`);
    process.exit(1);
  }
  writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  console.log(`[setup-assets] Model saved to ${path}`);
}
