"use client";

import Link from "next/link";
import { ArrowRight, Camera, CircleCheck, Play, Star } from "lucide-react";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { CATEGORY_LABELS, type SignCategory } from "@/animation/types";
import { SignThumb } from "@/components/SignThumb";
import { ProgressBar } from "@/components/ui/motion";
import type { Lesson } from "@/features/learning/progress";
import { ISL_DIGITS, ISL_LETTERS } from "@/features/recognition/isl-model";
import { PHRASES } from "@/features/vocabulary/data";

const ABOUT: Record<SignCategory, string> = {
  alphabet: "Letters, one hand shape at a time.",
  number: "Count on one hand, held still.",
  greeting: "Say hello, thank you and sorry.",
  daily: "Yes, no, come, go and other everyday signs.",
  food: "Ask to eat or drink.",
  emergency: "Ask for help, a doctor, or for someone to stop.",
  emotion: "Say how you feel.",
  family: "Talk about the people around you.",
  question: "Ask a question.",
  common: "Me, you, good and home.",
};

/** Lesson cards. Choosing one fills the practice area below with its signs. */
export function Lessons({ all, next, current, onOpen }: { all: Lesson[]; next: Lesson | null; current: SignCategory | null; onOpen: (l: Lesson) => void }) {
  return (
    <ul className="stagger grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {all.map((l) => {
        const isNext = l.id === next?.id;
        const open = l.id === current;
        return (
          <li key={l.id}>
            <button type="button" onClick={() => onOpen(l)} aria-pressed={open} className={`sign-card card card-lift group flex h-full w-full flex-col overflow-hidden text-left ${open ? "!border-primary ring-1 ring-primary" : ""}`}>
              <span className="relative flex w-full justify-center bg-stage bg-[radial-gradient(70%_70%_at_50%_40%,var(--surface),transparent)]">
                <span className="w-[82%]">
                  <SignThumb clip={l.signs[0]} />
                </span>
                {(l.done || isNext) && (
                  <span className={`absolute left-2 top-2 sm:left-3 sm:top-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${l.done ? "bg-success text-[#06291a]" : "bg-[image:var(--brand)] text-white"}`}>
                    {l.done ? <CircleCheck aria-hidden="true" size={14} /> : <Star aria-hidden="true" size={13} fill="currentColor" />}
                    {l.done ? "Completed" : l.practised ? "Continue here" : "Start here"}
                  </span>
                )}
              </span>
              <span className="flex w-full flex-1 flex-col p-3.5 sm:p-5">
                <span className="font-display font-semibold leading-snug text-ink sm:text-lg">{CATEGORY_LABELS[l.id]}</span>
                <span className="mt-0.5 flex-1 text-sm sm:text-[0.95rem] leading-snug text-ink-3">{ABOUT[l.id]}</span>
                <span className="mt-4 flex items-center justify-between text-sm text-ink-2">
                  <span>
                    {l.learned} of {l.signs.length} learned
                  </span>
                  <ArrowRight aria-hidden="true" size={17} className="text-primary transition-transform duration-200 group-hover:translate-x-1" />
                </span>
                <ProgressBar value={l.learned} max={l.signs.length} tone="ok" label={`${CATEGORY_LABELS[l.id]} progress`} className="mt-2" />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Practice that happens on other pages: the camera reads letters live, and phrases play in Text to Sign. */
export function MoreLessons() {
  const phrases = PHRASES.filter((p, i) => PHRASES.findIndex((q) => q.sequence.join() === p.sequence.join()) === i);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section aria-labelledby="alpha-h" className="card p-5 sm:p-6">
        <h3 id="alpha-h" className="text-lg font-semibold text-ink">
          Alphabet and numbers
        </h3>
        <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-3">The camera reads these letters and numbers as you hold them. There are no letter animations yet: they are waiting for a checked ISL reference.</p>
        <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Letters and numbers the camera reads">
          {[...ISL_LETTERS, ...ISL_DIGITS].map((c) => (
            <li key={c} className="flex size-9 items-center justify-center rounded-[10px] bg-subtle font-display font-semibold text-ink">
              {c}
            </li>
          ))}
        </ul>
        <Link href="/sign-to-text?reading=letters" className="mt-5 inline-flex h-11 items-center gap-2 rounded-[var(--radius)] border border-line-strong bg-surface px-4 font-medium text-ink transition-colors hover:border-primary hover:text-primary">
          <Camera aria-hidden="true" size={18} />
          Practise letters on camera
        </Link>
      </section>
      <section aria-labelledby="phrases-h" className="card p-5 sm:p-6">
        <h3 id="phrases-h" className="text-lg font-semibold text-ink">
          Common phrases
        </h3>
        <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-3">Short sign sequences. Watch how one sign flows into the next, then try them yourself.</p>
        <ul className="mt-4 space-y-2">
          {phrases.map((p) => (
            <li key={p.id}>
              <Link href={`/text-to-sign?text=${encodeURIComponent(p.phrase)}`} className="sign-card group flex items-center gap-4 rounded-2xl bg-subtle p-2.5 pr-4 transition-colors hover:bg-primary-soft">
                <span className="w-16 shrink-0 overflow-hidden rounded-xl bg-stage">
                  <SignThumb clip={SIGN_CLIP_MAP[p.sequence[0]]} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink first-letter:uppercase">{p.phrase}</span>
                  <span className="block text-sm text-ink-3">{p.sequence.map((id) => SIGN_CLIP_MAP[id].label).join(", then ")}</span>
                </span>
                <Play aria-hidden="true" size={18} fill="currentColor" className="shrink-0 text-primary transition-transform group-hover:scale-110" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
