"use client";

import { useMemo } from "react";
import { Rig, STAGE } from "@/animation/avatar/Avatar";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import type { SignClip } from "@/animation/types";

/** Static still from the middle of a clip, drawn by the same rig as the player. */
export function SignThumb({ clip }: { clip: SignClip }) {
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
