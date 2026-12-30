"use client";

import { useMemo, type CSSProperties } from "react";
import { Rig, STAGE } from "@/animation/avatar/Avatar";
import { signImages } from "@/animation/sign-images";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import type { SignClip } from "@/animation/types";

/**
 * Picture of a sign, drawn by the 3D signer. Inside an element with the class
 * `sign-card` it plays the sign while the card is pointed at or focused.
 * Signs made while the app runs have no picture, so the 2D rig draws them.
 */
export function SignThumb({ clip }: { clip: SignClip }) {
  const img = clip.authoringBasis === "ai-generated" ? null : signImages(clip.id);
  if (!img) return <DrawnThumb clip={clip} />;
  const strip = { "--strip": `url(${img.strip})`, "--strip-ms": `${img.ms}ms`, "--strip-frames": img.frames } as CSSProperties;
  return (
    <span className="sign-thumb relative block aspect-[480/420] w-full" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed; the image optimiser would add a request to the server for each */}
      <img src={img.still} alt="" width={320} height={280} loading="lazy" decoding="async" className="sign-still absolute inset-0 h-full w-full" />
      <span className="sign-strip absolute inset-0" style={strip} />
    </span>
  );
}

function DrawnThumb({ clip }: { clip: SignClip }) {
  const pose = useMemo(() => {
    const tl = compileTimeline([clip]);
    const span = tl.clips[0];
    return resolvePose(tl, (span.start + span.end) / 2);
  }, [clip]);
  return (
    <svg viewBox={`0 0 ${STAGE.w} ${STAGE.h}`} className="block h-auto w-full" aria-hidden="true">
      <Rig pose={pose} />
    </svg>
  );
}
