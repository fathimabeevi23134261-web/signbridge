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
/** The moment shown in /avatar/hero.webp, so the live character takes over without a jump. */
const STILL = (timeline.clips[0].start + timeline.clips[0].end) / 2;
/** Longest step the sign may advance in one frame. */
const MAX_STEP_MS = 50;
/** Lets the page appear before the 3D engine starts to load. */
const AUTO_START_MS = 600;
/** How many times the sign plays in a row, when the page opens and on each press of Replay. */
const PLAYS = 3;

/**
 * A character greeting the visitor with the app's own Hello sign. It signs by itself, PLAYS times,
 * when the page opens. People who ask for reduced motion see the picture until they press the button.
 */
export function HelloSigner({ reviewed }: { reviewed: boolean }) {
  const [, , webgl] = useAvatarMode();
  const [run, setRun] = useState(0);
  const [time, setTime] = useState(STILL);
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => {
    // back to the picture
    setRun(0);
    setReady(false);
    setLive(false);
  }, []);

  useEffect(() => {
    if (!webgl || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => setRun((r) => r || 1), AUTO_START_MS);
    return () => window.clearTimeout(id);
  }, [webgl]);

  useEffect(() => {
    if (run === 0 || !ready) return;
    let last = 0;
    let t = 0;
    let raf = requestAnimationFrame(function tick(now) {
      // a slow frame (the first one uploads the textures) must not skip the sign
      if (last) t += Math.min(now - last, MAX_STEP_MS);
      last = now;
      // the first frames draw the character behind the picture
      if (t > 0) setLive(true);
      const done = t >= timeline.duration * PLAYS;
      // the timeline starts and ends at rest, so the next play follows without a jump
      setTime(done ? STILL : t % timeline.duration);
      if (!done) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [run, ready]);

  const showLive = live && run > 0;
  return (
    <figure className="relative mx-auto w-full max-w-[30rem]">
      <div aria-hidden="true" className="ambient absolute inset-x-[8%] top-[4%] aspect-square animate-float rounded-full bg-[radial-gradient(closest-side,rgb(255_255_255/0.34),rgb(170_150_255/0.18)_60%,transparent)]" />
      <div className="relative aspect-[480/420]">
        {/* eslint-disable-next-line @next/next/no-img-element -- one fixed, already compressed picture */}
        <img src="/avatar/hero.webp" alt="A 3D character with long auburn hair and a navy top raising a hand to sign Hello" width={960} height={840} fetchPriority="high" className={`absolute inset-0 h-full w-full transition-opacity duration-300 ${showLive ? "opacity-0" : ""}`} />
        {run > 0 && (
          <div className={`absolute inset-0 transition-opacity duration-300 ${showLive ? "" : "opacity-0"}`}>
            <Avatar3D pose={resolvePose3d(timeline, time)} trail={null} mirrored={false} preset="portrait" animateCamera={false} label="A 3D character signing Hello" onError={onError} onReady={onReady} />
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
