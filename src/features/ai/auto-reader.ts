"use client";

import { useEffect, useState, type RefObject } from "react";
import type { FrameResult } from "@/components/CameraPanel/CameraPanel";
import { ai } from "./client";
import { cropFor, encodeCrop, growBox, type Box } from "./framing";
import type { AiRecognition } from "./types";

// Hands-free sign reading. While AI is on and the camera runs, every time
// hands come into view a short segment is recorded (a frame every ~280 ms);
// when the hands leave or ~3 s pass, the segment is cropped to the signer
// and sent to Gemini. No button press needed.

const GRAB_MS = 280;
const MAX_FRAMES = 10;
const MAX_SEGMENT_MS = 3200;
const END_AFTER_NO_HANDS_MS = 600;
const MIN_FRAMES = 3;
const SOURCE_WIDTH = 720;

export type AutoState = "off" | "waiting" | "recording" | "reading";

interface Options {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  language: string;
  context: () => string;
  onResult: (r: AiRecognition) => void;
  onError: (message: string) => void;
}

interface Segment {
  frames: HTMLCanvasElement[];
  box: Box | null;
  startedAt: number;
  lastGrab: number;
  lastHand: number;
}

/** Camera-driven state machine; lives outside React so per-frame work causes no renders. */
class AutoReader {
  opts: Options | null = null;
  private seg: Segment | null = null;
  private inflight = false;
  private queued: string[] | null = null;
  private state: AutoState = "waiting";

  constructor(private onState: (s: AutoState) => void) {}

  setOptions(o: Options) {
    const wasEnabled = this.opts?.enabled;
    this.opts = o;
    if (wasEnabled && !o.enabled) {
      this.seg = null;
      this.queued = null;
    }
  }

  private set(s: AutoState) {
    if (s !== this.state) {
      this.state = s;
      this.onState(s);
    }
  }

  private idle() {
    this.set(this.seg ? "recording" : "waiting");
  }

  private async send(frames: string[]) {
    if (this.inflight) {
      this.queued = frames; // keep only the newest waiting segment
      return;
    }
    const o = this.opts;
    if (!o) return;
    this.inflight = true;
    this.set("reading");
    try {
      o.onResult(await ai.recognise(frames, o.language, o.context()));
    } catch (e) {
      o.onError(e instanceof Error ? e.message : String(e));
    } finally {
      this.inflight = false;
      const next = this.queued;
      this.queued = null;
      if (next && this.opts?.enabled) void this.send(next);
      else this.idle();
    }
  }

  private grab(video: HTMLVideoElement): HTMLCanvasElement {
    const scale = Math.min(1, SOURCE_WIDTH / video.videoWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(video.videoWidth * scale);
    c.height = Math.round(video.videoHeight * scale);
    c.getContext("2d")!.drawImage(video, 0, 0, c.width, c.height);
    return c;
  }

  private finish() {
    const s = this.seg;
    this.seg = null;
    if (!s || s.frames.length < MIN_FRAMES) {
      if (!this.inflight) this.idle();
      return;
    }
    const { width, height } = s.frames[0];
    const crop = cropFor(s.box, width, height);
    // up to 8 frames spread evenly across the segment
    const pick = s.frames.length <= 8 ? s.frames : Array.from({ length: 8 }, (_, i) => s.frames[Math.round((i * (s.frames.length - 1)) / 7)]);
    void this.send(pick.map((f) => encodeCrop(f, crop)));
  }

  /** Call from the camera's onFrame. */
  feed(r: FrameResult | null) {
    const o = this.opts;
    const video = o?.videoRef.current;
    if (!o?.enabled || !video || !video.videoWidth) return;
    const now = performance.now();
    const hands = r?.hands ?? [];
    let s = this.seg;
    if (!s) {
      if (!hands.length) return;
      s = this.seg = { frames: [], box: null, startedAt: now, lastGrab: 0, lastHand: now };
      if (!this.inflight) this.set("recording");
    }
    if (hands.length) {
      s.lastHand = now;
      s.box = growBox(s.box, hands);
      if (now - s.lastGrab >= GRAB_MS && s.frames.length < MAX_FRAMES) {
        s.frames.push(this.grab(video));
        s.lastGrab = now;
      }
    }
    if (s.frames.length >= MAX_FRAMES || now - s.startedAt > MAX_SEGMENT_MS || now - s.lastHand > END_AFTER_NO_HANDS_MS) this.finish();
  }
}

export function useAutoSignReader(opts: Options) {
  const [state, setState] = useState<AutoState>("waiting");
  const [reader] = useState(() => new AutoReader(setState));
  useEffect(() => {
    reader.setOptions(opts);
  });
  return { state: opts.enabled ? state : ("off" as AutoState), reader };
}
