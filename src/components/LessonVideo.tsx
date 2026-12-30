"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import type { ReferenceLesson } from "@/features/vocabulary/reference";

/** An ISLRTC lesson. YouTube is only contacted after the learner presses play. */
export function LessonVideo({ lesson }: { lesson: ReferenceLesson }) {
  const [playing, setPlaying] = useState(false);
  if (playing)
    return (
      <div className="aspect-video overflow-hidden rounded-2xl bg-night">
        <iframe
          className="h-full w-full"
          src={`https://www.youtube-nocookie.com/embed/${lesson.videoId}?autoplay=1`}
          title={lesson.title}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    );
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      aria-label={`Play ${lesson.title} from YouTube`}
      className="group flex aspect-video w-full flex-col items-start justify-between rounded-2xl p-5 text-left text-white"
      style={{ backgroundImage: "linear-gradient(140deg, #6a34d6, #3a2bb8 55%, #17379f)" }}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-white text-[#4f2bc4] transition-transform duration-200 group-hover:scale-105">
        <Play aria-hidden="true" size={20} fill="currentColor" className="ml-0.5" />
      </span>
      <span>
        <span className="block font-display text-lg font-semibold leading-snug">{lesson.topic}</span>
        <span className="mt-1 block text-sm text-[#e4dbff]">ISLRTC official lesson, plays from YouTube</span>
      </span>
    </button>
  );
}
