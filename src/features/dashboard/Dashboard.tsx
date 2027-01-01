"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Camera, CirclePlay, Clock, Flame, GraduationCap, Hand, Info, Languages, Sparkles, Type, type LucideIcon } from "lucide-react";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { CATEGORY_LABELS } from "@/animation/types";
import { LessonVideo } from "@/components/LessonVideo";
import { SignThumb } from "@/components/SignThumb";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/link-button";
import { AnimatedNumber } from "@/components/ui/motion";
import { Notice, Skeleton } from "@/components/ui/primitives";
import { useAiReady } from "@/features/ai/client";
import { Celebration } from "@/features/learning/Celebration";
import { BadgeList, LearnedBar, StreakWeek } from "@/features/learning/components";
import { parseUtc, type SignUse } from "@/features/learning/progress";
import { useLearning, type Learning } from "@/features/learning/store";
import { useModelStatus } from "@/features/recognition/landmarker";
import { REFERENCE_LESSONS } from "@/features/vocabulary/reference";
import type { HistoryRow } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { rowText } from "@/lib/labels";
import { HelloSigner } from "./HelloSigner";

/** The colour families of this page, defined in globals.css. */
type Tone = "blue" | "violet" | "green" | "amber" | "pink" | "teal";

const greeting = (hour: number | null) => (hour === null ? "Welcome" : hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");
/** Shown under "Popular ISL signs" until this app has a history of its own. */
const STARTERS: SignUse[] = ["hello", "namaste", "thank-you", "please", "help", "yes"].map((id) => ({ id, label: SIGN_CLIP_MAP[id].label, clipId: id, count: 0 }));

export function Dashboard({ vocabularyLine }: { vocabularyLine: ReactNode }) {
  const l = useLearning();
  const vocab = useResource(api.vocabulary);
  const hello = vocab.data?.signs.find((s) => s.id === "hello");
  const popular = l.popular.filter((s) => s.clipId).slice(0, 6);

  return (
    <div className="space-y-12 sm:space-y-14">
      <Celebration l={l} />
      <section aria-labelledby="hero-h" className="relative isolate overflow-hidden rounded-[28px] bg-[image:var(--brand)] text-white shadow-raised">
        <span aria-hidden="true" className="ambient absolute -right-24 -top-40 -z-10 size-[34rem] animate-drift rounded-full bg-[radial-gradient(closest-side,rgb(150_110_255/0.75),transparent)]" />
        <span aria-hidden="true" className="ambient absolute -bottom-52 -left-32 -z-10 size-[32rem] animate-drift rounded-full bg-[radial-gradient(closest-side,rgb(54_120_255/0.6),transparent)] [animation-delay:-8s] [animation-direction:alternate-reverse]" />
        <div className="grid items-center gap-8 p-6 sm:p-10 md:grid-cols-[1.2fr_1fr] xl:p-12">
          <div className="stagger">
            <h1 id="hero-h" className="font-display text-[2.35rem] font-semibold leading-[1.08] sm:text-5xl xl:text-[3.5rem]">
              Bridging Communication Together.
            </h1>
            <p className="mt-5 max-w-[46ch] text-lg leading-relaxed text-[#e4e6ff]">
              {greeting(l.hour)}. SignBridge reads Indian Sign Language from your camera as text, and turns what you type or say into signs you can watch and learn.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-to-text" className="group inline-flex h-14 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-2xl bg-white px-4 sm:w-auto sm:px-6 font-semibold text-[#3a1d9c] shadow-[0_18px_36px_-18px_rgb(8_10_60/0.8)] transition-[background-color,transform] duration-200 hover:-translate-y-0.5 hover:bg-[#ebe6ff] active:scale-[0.98]">
                <Camera aria-hidden="true" size={20} className="transition-transform duration-200 group-hover:scale-110" />
                Start Sign Translation
              </Link>
              <Link href="/text-to-sign" className="group inline-flex h-14 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-2xl border border-white/45 bg-white/10 px-4 sm:w-auto sm:px-6 font-semibold text-white transition-[background-color,transform] duration-200 hover:-translate-y-0.5 hover:bg-white/20 active:scale-[0.98]">
                <Languages aria-hidden="true" size={20} className="transition-transform duration-200 group-hover:scale-110" />
                Convert Text to Sign Language
              </Link>
            </div>
            <LiveStatus />
          </div>
          <HelloSigner reviewed={hello?.validation_status === "verified"} />
        </div>
      </section>

      {l.error && (
        <Notice tone="bad" title="Your history could not be loaded">
          {l.error}. Your translations and streak will return when the service is running again.
        </Notice>
      )}

      <Stats l={l} />

      <section aria-labelledby="explore-h" data-tone="violet" className="tone-panel">
        <h2 id="explore-h" className="text-2xl font-semibold text-ink">
          Everything in SignBridge
        </h2>
        <ul className="stagger mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Go tone="violet" href="/sign-to-text" icon={Hand} title="Sign to Text" body="Sign to the camera and read letters, numbers and moving signs as text." />
          <Go tone="blue" href="/text-to-sign" icon={Languages} title="Text to Sign" body="Type or speak, and watch the signer play it as slowly as you like." />
          <Go tone="green" href="/practice" icon={GraduationCap} title="Learn ISL" body="Short lessons: watch a sign, try it, and check your hands." />
          <Go tone="pink" href="/vocabulary" icon={BookOpen} title="Vocabulary" body="Search every sign, save favourites and see references." />
          <Go tone="amber" href="/history" icon={Clock} title="History" body="Your translations, streak and achievements in one place." />
          <Go tone="teal" href="/about" icon={Info} title="About" body="How it works, what stays private, and what it cannot do." />
        </ul>
        <p className="mt-5 max-w-[75ch] text-sm leading-relaxed text-ink-3">{vocabularyLine}</p>
      </section>

      <div className="grid gap-x-6 gap-y-12 sm:gap-y-14 lg:grid-cols-[1.15fr_1fr]">
        <RecentTranslations l={l} />
        <section aria-labelledby="progress-h" data-tone="green" className="tone-panel">
          <Heading id="progress-h" href="/practice" link="Open lessons">
            Learning progress
          </Heading>
          <div className="card mt-5 space-y-7 p-5 sm:p-6">
            <StreakWeek l={l} />
            <LearnedBar l={l} />
            {l.next && (
              <Link href={`/practice?lesson=${l.next.id}`} className="sign-card group flex items-center gap-4 rounded-2xl bg-subtle p-3 pr-4 transition-colors hover:bg-primary-soft">
                <span className="w-20 shrink-0 overflow-hidden rounded-xl bg-stage">
                  <SignThumb clip={l.next.signs[0]} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-ink-3">{l.next.practised ? "Continue your lesson" : "Next lesson"}</span>
                  <span className="block font-display font-semibold text-ink">{CATEGORY_LABELS[l.next.id]}</span>
                </span>
                <ArrowRight aria-hidden="true" size={19} className="shrink-0 text-primary transition-transform group-hover:translate-x-1" />
              </Link>
            )}
          </div>
        </section>
      </div>

      <section aria-labelledby="popular-h" data-tone="pink" className="tone-panel">
        <Heading id="popular-h" href="/vocabulary" link="See all signs">
          Popular ISL signs
        </Heading>
        <p className="mt-1 text-ink-3">{popular.length ? "The signs used most often in this app." : "Good signs to start with. The ones you use most will take their place."}</p>
        {l.loading ? (
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6" aria-hidden="true">
            {STARTERS.map((s) => (
              <Skeleton key={s.id} className="aspect-[4/5]" />
            ))}
          </div>
        ) : (
          <ul className="stagger mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
            {(popular.length ? popular : STARTERS).map((s) => (
              <li key={s.id}>
                <Link href={`/vocabulary?sign=${encodeURIComponent(s.id)}`} className="sign-card card card-lift block overflow-hidden">
                  <span className="block bg-stage">
                    <SignThumb clip={SIGN_CLIP_MAP[s.clipId!]} />
                  </span>
                  <span className="block px-4 py-3">
                    <span className="block font-semibold leading-snug text-ink">{s.label}</span>
                    <span className="block text-sm text-ink-3">{s.count ? `Used ${s.count === 1 ? "once" : `${s.count} times`}` : CATEGORY_LABELS[SIGN_CLIP_MAP[s.id].category]}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="badges-h" data-tone="amber" className="tone-panel">
        <Heading id="badges-h">Achievements</Heading>
        <div className="mt-5">
          <BadgeList items={l.badges} />
        </div>
      </section>

      <section aria-labelledby="videos-h" data-tone="teal" className="tone-panel">
        <h2 id="videos-h" className="flex items-center gap-2.5 text-2xl font-semibold text-ink">
          <CirclePlay aria-hidden="true" size={24} className="text-[var(--tone)]" />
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

function Heading({ id, href, link, children }: { id: string; href?: string; link?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3">
      <h2 id={id} className="text-2xl font-semibold text-ink">
        {children}
      </h2>
      {href && (
        <Link href={href} className="font-semibold text-[var(--tone)] underline-offset-4 hover:underline">
          {link}
        </Link>
      )}
    </div>
  );
}

function Stats({ l }: { l: Learning }) {
  const items: [string, number, string, LucideIcon, Tone][] = [
    ["Translations", l.translations, "in both directions", Languages, "blue"],
    ["Signs practised", l.practised, `of ${l.total} in the lessons`, Hand, "violet"],
    ["Signs learned", l.learned, "camera check passed", Sparkles, "green"],
    ["Day streak", l.streak, l.best > 1 ? `longest ${l.best} days` : "practise daily to grow it", Flame, "amber"],
  ];
  return (
    <section aria-label="Your numbers">
      <dl className="stagger grid grid-cols-2 gap-4 lg:grid-cols-4">
        {items.map(([label, value, note, I, tone]) => (
          <div key={label} data-tone={tone} className="tone-card card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
            <span className="tone-icon flex size-12 shrink-0 items-center justify-center rounded-2xl">
              <I aria-hidden="true" size={22} strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <dt className="text-sm font-medium text-ink-2">{label}</dt>
              <dd className="font-display text-3xl font-semibold leading-tight text-ink">{l.loading || !l.today ? <Skeleton className="my-1 h-7 w-14" /> : <AnimatedNumber value={value} />}</dd>
              <dd className="text-sm leading-snug text-ink-3">{note}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

const when = (r: HistoryRow, today: string | null) => {
  const d = parseUtc(r.created_at);
  if (!d) return r.created_at;
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const [y, m, day] = (today ?? "").split("-").map(Number);
  return d.toDateString() === new Date(y, m - 1, day).toDateString() ? time : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${time}`;
};

function RecentTranslations({ l }: { l: Learning }) {
  const rows = l.rows.filter((r) => r.event_type === "text_to_sign" || r.predicted_label !== "unknown").slice(0, 6);
  return (
    <section aria-labelledby="recent-h" data-tone="blue" className="tone-panel">
      <Heading id="recent-h" href="/history" link="Full history">
        Recent translations
      </Heading>
      {l.loading ? (
        <div className="card mt-5 space-y-3 p-5" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState className="mt-5" title="No translations yet" actions={<LinkButton href="/text-to-sign?text=Hello">Try “Hello”</LinkButton>}>
          Signs you read with the camera and text you convert appear here, newest first.
        </EmptyState>
      ) : (
        <ol className="stagger card mt-5 divide-y divide-line">
          {rows.map((r) => {
            const camera = r.event_type === "recognition";
            const I = camera ? Hand : Type;
            return (
              <li key={r.id} className="flex items-center gap-3.5 px-4 py-3.5 sm:px-5">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${camera ? "bg-primary-soft text-primary" : "bg-blue-soft text-blue"}`}>
                  <I aria-hidden="true" size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{rowText(r)}</span>
                  <span className="block text-sm text-ink-3">
                    {camera ? "Sign to text" : "Text to sign"}
                    {camera && r.confidence !== null ? `, ${Math.round(r.confidence * 100)}% sure` : ""}
                  </span>
                </span>
                <time className="shrink-0 text-sm tabular-nums text-ink-3">{when(r, l.today)}</time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** Truthful readiness of each part of the live translation. */
function LiveStatus() {
  const model = useModelStatus();
  const { ready, status } = useAiReady();
  const [files, setFiles] = useState<"checking" | "ok" | "missing">("checking");
  useEffect(() => {
    let live = true;
    Promise.all(["/models/isl-mlp.json", "/models/isl-words.json", "/models/isl-sentences.json", "/mediapipe/models/hand_landmarker.task"].map((u) => fetch(u, { method: "HEAD" }).then((r) => r.ok)))
      .then((ok) => live && setFiles(ok.every(Boolean) ? "ok" : "missing"))
      .catch(() => live && setFiles("missing"));
    return () => {
      live = false;
    };
  }, []);
  const camera = model === "error" || files === "missing" ? "ISL translation unavailable: model files missing" : files === "checking" ? "Checking ISL translation" : model === "loading" ? "ISL translation is loading" : "Live ISL translation is ready";
  const ok = files === "ok" && model !== "error";
  return (
    <p role="status" className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#e4e6ff]">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2.5 rounded-full ${ok ? "bg-success" : files === "checking" ? "animate-pulse-dot bg-white/60" : "bg-[#ffb3be]"}`} />
        {camera}
      </span>
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2.5 rounded-full ${ready ? "bg-success" : "bg-white/40"}`} />
        {ready ? "AI assist is on" : status === null ? "Checking AI assist" : status.enabled ? "AI assist is switched off" : "AI assist is not set up"}
      </span>
    </p>
  );
}

function Go({ tone, href, icon: I, title, body }: { tone: Tone; href: string; icon: LucideIcon; title: string; body: string }) {
  return (
    <li>
      <Link href={href} data-tone={tone} className="group card card-lift flex h-full items-start gap-4 p-5">
        <span className="flex size-12 shrink-0 items-center justify-center tone-icon rounded-2xl transition-transform duration-200 group-hover:scale-105">
          <I aria-hidden="true" size={22} strokeWidth={1.9} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-semibold text-ink">{title}</span>
          <span className="mt-0.5 block text-[0.95rem] leading-snug text-ink-3">{body}</span>
        </span>
        <ArrowRight aria-hidden="true" size={19} className="mt-1 shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[var(--tone)]" />
      </Link>
    </li>
  );
}
