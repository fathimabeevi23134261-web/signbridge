"use client";

import { useEffect, useState, type RefObject } from "react";
import type { FrameResult } from "@/components/CameraPanel/CameraPanel";
import { ai } from "./client";
import { analyseHand, describeHand } from "@/features/recognition/features";
import { cropFor, encodeCrop, growBox, type Box } from "./framing";
import type { AiRecognition } from "./types";

// Hands-free sign reading. While AI is on and the camera runs, every time
// hands come into view a short segment is recorded (a frame every ~280 ms);
// when the hands leave, a movement ends or ~3 s pass, the segment is cropped to the signer
// and sent to Gemini. No button press needed.

const GRAB_MS = 250;
const MAX_FRAMES = 10;
const MAX_SEGMENT_MS = 2600;
const END_AFTER_NO_HANDS_MS = 250;
/** Frames sent per segment: fewer images = faster answers; 6 still show the movement. */
const SEND_FRAMES = 6;
/** After a quota/busy error, wait this long before calling the AI again. */
const ERROR_BACKOFF_MS = 20_000;
const MIN_FRAMES = 3;
const SOURCE_WIDTH = 720;

export type AutoState = "off" | "waiting" | "recording" | "reading";

interface Options {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  language: string;
  context: () => string;
  /** `span`: when the segment was signed (performance.now() ms), to match it with on-device results. */
  onResult: (r: AiRecognition, span: { start: number; end: number }) => void;
  onError: (message: string) => void;
}

interface Segment {
  frames: HTMLCanvasElement[];
  /** On-device finger-state reading taken with each frame. */
  hints: string[];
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
  private queued: { frames: string[]; hints: string; span: { start: number; end: number } } | null = null;
  private pausedUntil = 0;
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

  private async send(frames: string[], hints: string, span: { start: number; end: number }) {
    if (performance.now() < this.pausedUntil) return; // AI recently over quota or busy: do not queue up more waiting
    if (this.inflight) {
      this.queued = { frames, hints, span }; // keep only the newest waiting segment
      return;
    }
    const o = this.opts;
    if (!o) return;
    this.inflight = true;
    this.set("reading");
    try {
      o.onResult(await ai.recognise(frames, o.language, o.context(), hints), span);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/quota|busy|too many|429|503/i.test(message)) this.pausedUntil = performance.now() + ERROR_BACKOFF_MS;
      o.onError(message);
    } finally {
      this.inflight = false;
      const next = this.queued;
      this.queued = null;
      if (next && this.opts?.enabled) void this.send(next.frames, next.hints, next.span);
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
    // up to SEND_FRAMES frames spread evenly across the segment
    const n = SEND_FRAMES;
    const idx = s.frames.length <= n ? s.frames.map((_, i) => i) : Array.from({ length: n }, (_, i) => Math.round((i * (s.frames.length - 1)) / (n - 1)));
    const hints = idx.map((i, n) => `frame ${n + 1}: ${s.hints[i]}`).join("; ");
    void this.send(
      idx.map((i) => encodeCrop(s.frames[i], crop)),
      hints,
      { start: s.startedAt, end: s.lastHand },
    );
  }

  /** The signer finished a movement: read what was recorded now instead of waiting for the segment to fill up. */
  flush() {
    if (this.seg && this.seg.frames.length >= MIN_FRAMES) this.finish();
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
      s = this.seg = { frames: [], hints: [], box: null, startedAt: now, lastGrab: 0, lastHand: now };
      if (!this.inflight) this.set("recording");
    }
    if (hands.length) {
      s.lastHand = now;
      s.box = growBox(s.box, hands);
      if (now - s.lastGrab >= GRAB_MS && s.frames.length < MAX_FRAMES) {
        s.frames.push(this.grab(video));
        s.hints.push(
          hands.map((h, i) => `${hands.length > 1 ? `hand ${i + 1}: ` : ""}${describeHand(analyseHand(h.landmarks, r!.aspect, h.handedness === "Left", h.world))}`).join(" | "),
        );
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
