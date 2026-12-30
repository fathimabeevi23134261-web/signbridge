"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Rig } from "@/animation/avatar/Avatar";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";

const timeline = compileTimeline([SIGN_CLIP_MAP.hello]);
const REST = timeline.clips[0].start + 500;

/** The app's own signer greeting the visitor with the vocabulary's HELLO clip. */
export function HelloSigner({ reviewed }: { reviewed: boolean }) {
  const [time, setTime] = useState(REST);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (run === 0 && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = now - t0;
      if (t >= timeline.duration) return setTime(REST);
      setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run]);

  return (
    <figure className="relative mx-auto w-full max-w-[26rem]">
      <svg viewBox="70 40 340 350" className="block h-auto w-full" role="img" aria-label="The SignBridge signer signing Hello">
        <defs>
          <radialGradient id="sb-hero-glow">
            <stop stopColor="#dcd2ff" stopOpacity="0.95" />
            <stop offset="1" stopColor="#b79cff" stopOpacity="0.85" />
          </radialGradient>
          <clipPath id="sb-hero-clip">
            <rect x="70" y="40" width="340" height="350" rx="36" />
          </clipPath>
        </defs>
        <g clipPath="url(#sb-hero-clip)">
          <rect x="70" y="40" width="340" height="350" fill="url(#sb-hero-glow)" />
          <Rig pose={resolvePose(timeline, time)} />
        </g>
      </svg>
      <figcaption className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-2xl bg-white/90 py-1.5 pl-4 pr-1.5 text-[#1e1442] backdrop-blur">
        <span className="leading-tight">
          <span className="block font-display font-semibold">Hello</span>
          <span className="block text-xs text-[#5b4f85]">{reviewed ? "Reviewed sign" : "Prototype sign, not yet reviewed"}</span>
        </span>
        <button type="button" onClick={() => setRun((r) => r + 1)} aria-label="Replay the Hello sign" className="inline-flex size-11 items-center justify-center rounded-xl text-[#4927b8] transition-colors hover:bg-[#ece5ff]">
          <RotateCcw aria-hidden="true" size={19} />
        </button>
      </figcaption>
    </figure>
  );
}
