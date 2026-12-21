"use client";

import { useCallback, useRef, useState, type RefObject } from "react";
import { LoaderCircle } from "lucide-react";
import { captureFrames } from "./client";
import type { Box } from "./framing";

export type CapturePhase = "idle" | "countdown" | "capturing" | "thinking";

export const FRAME_COUNT = 8;
export const FRAME_INTERVAL_MS = 300;

/**
 * Countdown, then a burst of still frames from the camera, then `handle`.
 * The countdown gives a phone user time to get both hands into view.
 */
export function useFrameCapture(videoRef: RefObject<HTMLVideoElement | null>, getBox?: () => Box | null) {
  const [phase, setPhase] = useState<CapturePhase>("idle");
  const [count, setCount] = useState(0);
  const [frame, setFrame] = useState(0);
  const busy = useRef(false);

  const run = useCallback(
    async (handle: (frames: string[]) => Promise<void>, countdown = 3) => {
      const video = videoRef.current;
      if (busy.current || !video) return;
      busy.current = true;
      try {
        setPhase("countdown");
        for (let n = countdown; n > 0; n--) {
          setCount(n);
          await new Promise((r) => setTimeout(r, 1000));
        }
        setPhase("capturing");
        setFrame(0);
        const frames = await captureFrames(video, FRAME_COUNT, FRAME_INTERVAL_MS, 448, (i) => setFrame(i + 1), getBox);
        setPhase("thinking");
        await handle(frames);
      } finally {
        busy.current = false;
        setPhase("idle");
      }
    },
    [videoRef, getBox],
  );

  return { phase, count, frame, run, busy: phase !== "idle" };
}

/** Large overlay for the camera stage while a capture is in progress. */
export function CaptureOverlay({ phase, count, frame }: { phase: CapturePhase; count: number; frame: number }) {
  if (phase === "idle") return null;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25" role="status" aria-live="assertive">
      {phase === "countdown" && (
        <div className="text-center">
          <span key={count} className="block font-display text-8xl font-semibold text-white drop-shadow-lg animate-enter">
            {count}
          </span>
          <span className="mt-2 inline-block rounded-full bg-black/60 px-3 py-1 text-sm font-semibold text-white">Get ready to sign</span>
        </div>
      )}
      {phase === "capturing" && (
        <div className="absolute inset-x-0 top-0 flex flex-col items-center gap-2 p-3">
          <span className="flex items-center gap-2 rounded-full bg-bad px-3 py-1 text-sm font-semibold text-white">
            <span className="size-2.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" />
            Sign now
          </span>
          <span className="h-1.5 w-40 overflow-hidden rounded-full bg-white/30">
            <span className="block h-full bg-white transition-[width] duration-200" style={{ width: `${(frame / FRAME_COUNT) * 100}%` }} />
          </span>
        </div>
      )}
      {phase === "thinking" && (
        <span className="flex items-center gap-2 rounded-full bg-surface/95 px-4 py-2 text-sm font-semibold text-ink">
          <LoaderCircle aria-hidden="true" size={18} className="animate-spin text-primary" />
          AI is reading the sign…
        </span>
      )}
    </div>
  );
}
