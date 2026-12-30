"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Camera, CirclePlay, GraduationCap, Hand, Languages, type LucideIcon } from "lucide-react";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { LessonVideo } from "@/components/LessonVideo";
import { SignThumb } from "@/components/SignThumb";
import { Notice, Skeleton } from "@/components/ui/primitives";
import { useAiReady } from "@/features/ai/client";
import { BadgeList, LearnedBar, StreakWeek } from "@/features/learning/components";
import type { SignUse } from "@/features/learning/progress";
import { useLearning } from "@/features/learning/store";
import { useModelStatus } from "@/features/recognition/landmarker";
import { REFERENCE_LESSONS } from "@/features/vocabulary/reference";
import { api, useResource } from "@/lib/client-api";
import { HelloSigner } from "./HelloSigner";

const greeting = (hour: number | null) => (hour === null ? "Welcome" : hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

export function Dashboard({ vocabularyLine }: { vocabularyLine: ReactNode }) {
  const l = useLearning();
  const vocab = useResource(api.vocabulary);
  const hello = vocab.data?.signs.find((s) => s.id === "hello");

  return (
    <div className="space-y-12 sm:space-y-16">
      <section
        aria-labelledby="hero-h"
        className="grid items-center gap-8 rounded-[28px] p-6 text-white shadow-raised sm:p-10 lg:grid-cols-[1.25fr_1fr]"
        style={{ backgroundImage: "radial-gradient(40rem 26rem at 100% 0%, #8b65e9, transparent 65%), linear-gradient(135deg, #4927b8, #341a92)" }}
      >
        <div>
          <h1 id="hero-h" className="font-display text-[2.25rem] font-semibold leading-[1.12] sm:text-5xl">
            {greeting(l.hour)}, and welcome to SignBridge
          </h1>
          <p className="mt-4 text-xl text-[#e9e2ff]">Let’s communicate without barriers.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/sign-to-text" className="inline-flex h-13 items-center gap-2.5 rounded-2xl bg-white px-6 font-semibold text-[#4927b8] transition-[background-color,transform] duration-150 hover:bg-[#ece5ff] active:scale-[0.98]">
              <Camera aria-hidden="true" size={20} />
              Translate with camera
            </Link>
            <Link href="/text-to-sign" className="inline-flex h-13 items-center gap-2.5 rounded-2xl border border-white/45 px-6 font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-white/15 active:scale-[0.98]">
              <Languages aria-hidden="true" size={20} />
              Turn text into signs
            </Link>
          </div>
          <LiveStatus />
        </div>
        <HelloSigner reviewed={hello?.validation_status === "verified"} />
      </section>

      <section aria-labelledby="explore-h">
        <h2 id="explore-h" className="text-2xl font-semibold text-ink">
          What would you like to do?
        </h2>
        <ul className="mt-5 grid gap-x-10 sm:grid-cols-2">
          <Go href="/sign-to-text" icon={Hand} title="Sign to the camera" body="Read letters, numbers and moving signs as text" />
          <Go href="/text-to-sign" icon={Languages} title="Type or speak" body="Watch the signer play it, as slowly as you like" />
          <Go href="/practice" icon={GraduationCap} title="Learn Indian Sign Language" body="Watch a sign, try it, and check your hands" />
          <Go href="/vocabulary" icon={BookOpen} title="Explore the vocabulary" body="Search signs, save favourites, see references" />
        </ul>
        <p className="mt-5 max-w-[75ch] text-sm leading-relaxed text-ink-3">{vocabularyLine}</p>
      </section>

      {l.error && (
        <Notice tone="bad" title="Your history could not be loaded">
          {l.error}. Recent and popular signs will return when the local service is running.
        </Notice>
      )}

      <section aria-labelledby="signs-h" className="grid gap-x-10 gap-y-10 lg:grid-cols-2">
        <h2 id="signs-h" className="sr-only">
          Your signs
        </h2>
        <SignRow title="Recently used" loading={l.loading} items={l.recent.slice(0, 4)} empty="Signs you translate will appear here, newest first." />
        <SignRow title="Popular signs" note="Used most often on this device" loading={l.loading} items={l.popular.slice(0, 4)} showCount empty="Your most used signs will collect here." />
      </section>

      <section aria-labelledby="progress-h">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="progress-h" className="text-2xl font-semibold text-ink">
            Your learning
          </h2>
          <Link href="/practice" className="font-semibold text-primary underline-offset-4 hover:underline">
            Practise a sign
          </Link>
        </div>
        <div className="card mt-5 p-6 sm:p-8">
          <div className="grid gap-8 md:grid-cols-2 md:gap-12">
            <StreakWeek l={l} />
            <LearnedBar l={l} />
          </div>
          <h3 className="mb-4 mt-8 border-t border-line pt-6 font-semibold text-ink">Achievements</h3>
          <BadgeList items={l.badges} />
        </div>
      </section>

      <section aria-labelledby="videos-h">
        <h2 id="videos-h" className="flex items-center gap-2.5 text-2xl font-semibold text-ink">
          <CirclePlay aria-hidden="true" size={24} className="text-primary" />
          Official ISL reference videos
        </h2>
        <p className="mt-1.5 max-w-[70ch] text-ink-3">Lessons from the Indian Sign Language Research and Training Centre. They play from YouTube, so they need internet.</p>
        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <LessonVideo lesson={REFERENCE_LESSONS.greeting} />
          <LessonVideo lesson={REFERENCE_LESSONS.manners} />
        </div>
      </section>
    </div>
  );
}

/** Truthful readiness of each part of the live translation. */
function LiveStatus() {
  const model = useModelStatus();
  const { ready, status } = useAiReady();
  const [files, setFiles] = useState<"checking" | "ok" | "missing">("checking");
  useEffect(() => {
    let live = true;
    Promise.all(["/models/isl-mlp.json", "/models/isl-dynamic.json", "/mediapipe/models/hand_landmarker.task"].map((u) => fetch(u, { method: "HEAD" }).then((r) => r.ok)))
      .then((ok) => live && setFiles(ok.every(Boolean) ? "ok" : "missing"))
      .catch(() => live && setFiles("missing"));
    return () => {
      live = false;
    };
  }, []);
  const camera = model === "error" || files === "missing" ? "ISL translation unavailable: model files missing" : files === "checking" ? "Checking ISL translation" : model === "loading" ? "ISL translation is loading" : "Live ISL translation is ready";
  const ok = files === "ok" && model !== "error";
  return (
    <p role="status" className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#e9e2ff]">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2.5 rounded-full ${ok ? "bg-success" : files === "checking" ? "bg-white/60" : "bg-[#ffb3be]"}`} />
        {camera}
      </span>
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2.5 rounded-full ${ready ? "bg-success" : "bg-white/40"}`} />
        {ready ? "AI assist is on" : status === null ? "Checking AI assist" : status.enabled ? "AI assist is switched off" : "AI assist is not set up"}
      </span>
    </p>
  );
}

function Go({ href, icon: I, title, body }: { href: string; icon: LucideIcon; title: string; body: string }) {
  return (
    <li className="border-b border-line">
      <Link href={href} className="group flex items-center gap-4 rounded-xl py-4 transition-colors hover:text-primary">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-on-primary">
          <I aria-hidden="true" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display font-semibold text-ink">{title}</span>
          <span className="block text-sm text-ink-3">{body}</span>
        </span>
        <ArrowRight aria-hidden="true" size={19} className="shrink-0 text-ink-3 transition-transform group-hover:translate-x-1 group-hover:text-primary" />
      </Link>
    </li>
  );
}

function SignRow({ title, note, items, loading, showCount = false, empty }: { title: string; note?: string; items: SignUse[]; loading: boolean; showCount?: boolean; empty: string }) {
  return (
    <div>
      <h3 className="text-xl font-semibold text-ink">{title}</h3>
      {note && <p className="text-sm text-ink-3">{note}</p>}
      {loading ? (
        <div className="mt-4 grid grid-cols-4 gap-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-square" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="mt-4 rounded-[20px] border border-dashed border-line-strong px-5 py-7 text-ink-3">
          {empty}{" "}
          <Link href="/text-to-sign" className="font-semibold text-primary underline-offset-4 hover:underline">
            Try “Hello”
          </Link>
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {items.map((s) => {
            const clip = s.clipId ? SIGN_CLIP_MAP[s.clipId] : undefined;
            const body = (
              <>
                <span className="block overflow-hidden rounded-2xl bg-stage">
                  {clip ? (
                    <SignThumb clip={clip} />
                  ) : (
                    <span className="flex aspect-[480/420] items-center justify-center text-ink-3">
                      <Hand aria-hidden="true" size={26} />
                    </span>
                  )}
                </span>
                <span className="mt-2 block text-sm font-semibold leading-snug text-ink">{s.label}</span>
                <span className="block text-xs text-ink-3">{showCount ? `Used ${s.count === 1 ? "once" : `${s.count} times`}` : clip ? "Open sign" : "No animation yet"}</span>
              </>
            );
            return (
              <li key={s.id}>
                {clip ? (
                  <Link href={`/vocabulary?sign=${encodeURIComponent(clip.id)}`} className="block rounded-2xl transition-opacity hover:opacity-85">
                    {body}
                  </Link>
                ) : (
                  body
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
