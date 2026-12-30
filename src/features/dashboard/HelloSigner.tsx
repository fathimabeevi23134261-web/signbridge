"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { Play, RotateCcw } from "lucide-react";
import { resolvePose3d } from "@/animation/three/pose3d";
import { compileTimeline } from "@/animation/timeline";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { useAvatarMode } from "@/components/SignAnimationPlayer/avatar-mode";

const Avatar3D = dynamic(() => import("@/components/SignAnimationPlayer/Avatar3D"), { ssr: false });
const timeline = compileTimeline([SIGN_CLIP_MAP.hello]);
/** The moment shown in /avatar/hello.webp, so the live signer takes over without a jump. */
const STILL = (timeline.clips[0].start + timeline.clips[0].end) / 2;
/** After the model has loaded: time to draw its first frame before it replaces the picture. */
const SETTLE_MS = 250;

/**
 * The app's own signer greeting the visitor. A picture until Play is pressed:
 * the 3D engine is not loaded for people who only pass through.
 */
export function HelloSigner({ reviewed }: { reviewed: boolean }) {
  const [, , webgl] = useAvatarMode();
  const [run, setRun] = useState(0);
  const [time, setTime] = useState(STILL);
  const [live, setLive] = useState(false);
  const onError = useCallback(() => setRun(0), []); // back to the picture

  useEffect(() => {
    if (run === 0) return;
    let raf = 0;
    let gone = false;
    let t0 = 0;
    const tick = (now: number) => {
      const t = now - t0;
      if (t >= timeline.duration) return setTime(STILL);
      if (t >= 0) {
        setLive(true);
        setTime(t);
      }
      raf = requestAnimationFrame(tick);
    };
    // the same cached model the canvas uses, so this only waits for it
    import("@/animation/three/HumanRig")
      .then((h) => h.loadHuman())
      .then(() => {
        if (gone) return;
        t0 = performance.now() + SETTLE_MS;
        raf = requestAnimationFrame(tick);
      })
      .catch(() => !gone && setRun(0));
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
    };
  }, [run]);

  const showLive = live && run > 0;
  return (
    <figure className="relative mx-auto w-full max-w-[30rem]">
      <div aria-hidden="true" className="ambient absolute inset-x-[8%] top-[4%] aspect-square animate-float rounded-full bg-[radial-gradient(closest-side,rgb(255_255_255/0.34),rgb(170_150_255/0.18)_60%,transparent)]" />
      <div className="relative aspect-[480/420]">
        {/* eslint-disable-next-line @next/next/no-img-element -- one fixed, already compressed picture */}
        <img src="/avatar/hello.webp" alt="The SignBridge signer raising a hand to sign Hello" width={960} height={840} fetchPriority="high" className={`absolute inset-0 h-full w-full transition-opacity duration-300 ${showLive ? "opacity-0" : ""}`} />
        {run > 0 && (
          <div className={`absolute inset-0 transition-opacity duration-300 ${showLive ? "" : "opacity-0"}`}>
            <Avatar3D pose={resolvePose3d(timeline, time)} trail={null} mirrored={false} preset="front" animateCamera={false} label="The SignBridge signer signing Hello" onError={onError} />
          </div>
        )}
      </div>
      <figcaption className="relative -mt-3 flex items-center justify-between gap-2 rounded-2xl bg-white py-1.5 pl-4 pr-1.5 text-[#131640] shadow-[0_18px_40px_-18px_rgb(8_10_60/0.7)]">
        <span className="leading-tight">
          <span className="block font-display font-semibold">Hello</span>
          <span className="block text-xs text-[#565c8a]">{reviewed ? "Reviewed sign" : "Prototype sign, not yet reviewed"}</span>
        </span>
        {webgl && (
          <button type="button" onClick={() => setRun((r) => r + 1)} className="inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 font-semibold text-[#4f2bc4] transition-colors hover:bg-[#ebe6ff]">
            {run ? <RotateCcw aria-hidden="true" size={18} /> : <Play aria-hidden="true" size={18} fill="currentColor" />}
            {run && !live ? "Loading…" : run ? "Replay" : "Watch it"}
          </button>
        )}
      </figcaption>
    </figure>
  );
}
