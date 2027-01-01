// Reads the landmark files of the word and sentence recordings (written by
// scripts/extract-dynamic.mjs --pose) and cuts them as the live camera does.
// Used by train-signs.mjs and sign-guide.mjs.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DynamicSegmenter } from "../src/features/recognition/dynamic-model.ts";
import { HandSpeed, handMotion } from "../src/features/recognition/isl-model.ts";
import { SIGN_NONE } from "../src/features/recognition/sign-model.ts";
import { SEGMENT_MS } from "../src/features/recognition/sign-timing.ts";

const DIR = resolve(import.meta.dirname, "../datasets");
const FILES = {
  words: ["lm-words.json", "lm-greetings.json", "lm-idsld.json"],
  sentences: ["lm-sentences.json", "lm-greetings.json", "lm-idsld.json", "lm-idsld-name.json"],
};
/** Phrases from the word datasets that complete the 100 sentences. */
const PHRASES = ["how-are-you", "what-is-your-name", "good-morning"];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Folder names that mean the same class. */
const SAME = { "what-is-your-name": "what-is-your-name", "no-need-to-worry-dont-worry": "do-not-worry", "i-dont-agree": "i-do-not-agree" };

const toFrames = (c, withBody) =>
  c.frames.map((f) => ({
    t: f.t * 1000,
    aspect: c.width / c.height,
    body: withBody && f.b ? [0, 2, 4].map((i) => ({ x: f.b[i], y: f.b[i + 1] })) : null,
    hands: f.hands.map((h) => ({ handedness: h.h, landmarks: Array.from({ length: 21 }, (_, i) => ({ x: h.p[3 * i], y: h.p[3 * i + 1] })) })),
  }));

export function liveSegments(set, frames, early = () => false) {
  const seg = new DynamicSegmenter(...SEGMENT_MS[set]);
  const out = [];
  const speed = new HandSpeed();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const s = seg.push(f, speed.push(f.t, f.hands, f.aspect), i ? (f.t - frames[i - 1].t) / 1000 : 1 / 15);
    if (s) out.push(s);
    else {
      const e = seg.early(f.t);
      if (e && early(e)) {
        out.push(e);
        seg.reset();
      }
    }
  }
  // a clip that ends mid-movement: the hands leave the frame, as on the live camera
  for (const after of [66, 1500]) {
    const tail = seg.push({ t: frames.at(-1).t + after, hands: [], aspect: frames[0].aspect }, 0, 0.066);
    if (tail) out.push(tail);
  }
  return out;
}
const travel = (s) => s.reduce((d, f, i) => d + (i ? handMotion(s[i - 1].hands, f.hands, f.aspect) : 0), 0);
function trimHands(frames) {
  const has = frames.map((f) => f.hands.length > 0);
  return frames.slice(has.indexOf(true), has.lastIndexOf(true) + 1);
}

/**
 * Every recording of one set, cut to the movement. Signs outside `classes` are
 * labelled "no sign"; `fold` keeps all recordings of one signer together.
 */
export function loadClips(set, classes = null, folds = 5, withBody = true) {
  const clips = [];
  const seen = new Set();
  for (const name of FILES[set]) {
    const path = resolve(DIR, name);
    if (!existsSync(path)) continue;
    for (const c of JSON.parse(readFileSync(path, "utf8")).clips) {
      const base = slug(c.label);
      const sign = SAME[base] ?? base;
      const phrase = name !== "lm-sentences.json";
      if (set === "sentences" ? phrase && !PHRASES.includes(sign) : PHRASES.includes(sign)) continue;
      const key = `${sign}/${c.file.replace(/^g\d+_/, "")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const frames = toFrames(c, withBody);
      if (frames.filter((f) => f.hands.length).length < 5) continue;
      const segs = liveSegments(set, frames);
      let segment;
      if (set === "sentences") {
        // the whole sentence, from the first to the last movement
        segment = segs.length ? frames.filter((f) => f.t >= segs[0][0].t && f.t <= segs.at(-1).at(-1).t) : trimHands(frames);
      } else segment = segs.length ? segs.reduce((a, b) => (travel(b) > travel(a) ? b : a)) : trimHands(frames);
      const signer = name.startsWith("lm-idsld") ? `i${c.signer}` : c.signer;
      const n = Number(signer.replace(/\D/g, "")) || 0;
      clips.push({ sign, label: !classes || classes.includes(sign) ? sign : SIGN_NONE, signer, fold: n % folds, file: c.file, segment });
    }
  }
  return clips;
}
