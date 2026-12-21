import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Camera, Captions, Cpu, Database, Hand, ListOrdered, ScanLine, ShieldCheck, Type, type LucideIcon } from "lucide-react";
import { Rig, STAGE } from "@/animation/avatar/Avatar";
import { compileTimeline, resolvePose } from "@/animation/timeline";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { HAND_CONNECTIONS } from "@/features/recognition/connections";
import { HomeVocabularyLine } from "@/components/VocabularyCounts";

// 21-point hand skeleton (MediaPipe topology) for an open hand, the "Five"
// handshape the recogniser supports. Illustrative coordinates, not captured data.
const SKELETON: [number, number][] = [
  [100, 135], [82, 125], [70, 110], [62, 97], [56, 86],
  [86, 88], [80, 66], [76, 52], [73, 40],
  [100, 85], [102, 61], [103, 46], [104, 33],
  [113, 88], [117, 70], [119, 58], [120, 48],
  [124, 95], [131, 82], [135, 73], [138, 65],
];

function LandmarkIllustration() {
  return (
    <svg viewBox="30 18 140 130" className="h-full w-full" aria-hidden="true">
      <g stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" fill="none">
        {HAND_CONNECTIONS.map(([a, b], i) => (
          <line
            key={`${a}-${b}`}
            x1={SKELETON[a][0]}
            y1={SKELETON[a][1]}
            x2={SKELETON[b][0]}
            y2={SKELETON[b][1]}
            pathLength={1}
            strokeDasharray="1"
            className="animate-draw"
            style={{ animationDelay: `${200 + i * 35}ms` }}
          />
        ))}
      </g>
      {SKELETON.map(([x, y], i) => {
        const tip = i % 4 === 0 && i > 0;
        return <circle key={i} cx={x} cy={y} r={tip ? 3.6 : 2.7} fill={tip ? "#14b8a6" : "#0f766e"} stroke="#fff" strokeWidth="1.2" className="animate-fade" style={{ animationDelay: `${150 + i * 30}ms` }} />;
      })}
    </svg>
  );
}

const helloPose = (() => {
  const tl = compileTimeline([SIGN_CLIP_MAP.hello]);
  return resolvePose(tl, tl.clips[0].start + 500);
})();

function HeroVisual() {
  return (
    <div className="relative" aria-label="Illustration: a hand skeleton becomes the text “Five”, and typed text becomes a signing avatar." role="img">
      <div className="grid grid-cols-5 gap-3">
        {/* camera tile */}
        <div className="relative col-span-3 overflow-hidden rounded-[16px] bg-night shadow-[0_8px_24px_rgb(20_35_45/0.14)]">
          <div className="aspect-[4/4.4] w-full p-4">
            <LandmarkIllustration />
          </div>
          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white">
            <Camera aria-hidden="true" size={13} /> Camera
          </span>
          <span className="pointer-events-none absolute inset-x-6 top-[12%] h-0.5 rounded-full bg-accent/50 opacity-0 motion-safe:animate-scan" />
        </div>

        <div className="col-span-2 flex flex-col gap-3">
          {/* recognised text */}
          <div className="flex flex-1 flex-col justify-center rounded-[16px] border border-line bg-surface p-4 animate-enter [animation-delay:1100ms]">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ok">
              <ScanLine aria-hidden="true" size={13} /> Recognised
            </span>
            <span className="mt-1 font-display text-4xl font-semibold tracking-[-0.02em] text-ink">Five</span>
            <span className="mt-1 text-xs text-ink-3">Text from landmarks</span>
          </div>
          {/* avatar */}
          <div className="overflow-hidden rounded-[16px] border border-line bg-stage animate-enter [animation-delay:1350ms]">
            <svg viewBox={`60 60 ${STAGE.w - 120} ${STAGE.h - 100}`} className="block h-auto w-full">
              <Rig pose={helloPose} />
            </svg>
            <div className="flex flex-wrap items-center justify-between gap-1 border-t border-line bg-surface px-3 py-2">
              <span className="text-xs font-medium text-ink">Hello</span>
              <span className="rounded bg-warn-soft px-1.5 py-0.5 text-[11px] font-medium text-warn">Unverified prototype</span>
            </div>
          </div>
        </div>
      </div>

      <p className="absolute -bottom-4 left-4 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 shadow-[0_2px_8px_rgb(20_35_45/0.06)] animate-enter [animation-delay:1600ms]">
        <ShieldCheck aria-hidden="true" size={15} className="text-primary" />
        Processed on this device · nothing uploaded
      </p>
    </div>
  );
}

function ModeCard({ href, icon: I, title, body, points, cta }: { href: string; icon: LucideIcon; title: string; body: string; points: string[]; cta: string }) {
  return (
    <Link
      href={href}
      className="group flex flex-col rounded-[16px] border border-line bg-surface p-6 transition-[border-color,background-color] duration-150 hover:border-line-strong sm:p-7"
    >
      <h3 className="flex items-center gap-2.5 text-xl font-semibold text-ink">
        <I aria-hidden="true" size={20} strokeWidth={1.75} className="text-primary" />
        {title}
      </h3>
      <p className="mt-2 leading-relaxed text-ink-2">{body}</p>
      <ul className="mt-4 space-y-1.5 text-sm text-ink-2">
        {points.map((p) => (
          <li key={p} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[9px] h-px w-2.5 shrink-0 bg-line-strong" />
            {p}
          </li>
        ))}
      </ul>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-6 font-medium text-primary group-hover:text-primary-strong">
        {cta}
        <ArrowRight aria-hidden="true" size={16} strokeWidth={1.75} />
      </span>
    </Link>
  );
}

const PIPELINES: { title: string; steps: { icon: LucideIcon; label: string; detail: string }[] }[] = [
  {
    title: "Sign to Text",
    steps: [
      { icon: Camera, label: "Camera frame", detail: "Read in memory, never saved" },
      { icon: Hand, label: "21 hand landmarks", detail: "MediaPipe, in the browser" },
      { icon: Captions, label: "Text result", detail: "Or an honest “Not recognised”" },
    ],
  },
  {
    title: "Text to Sign",
    steps: [
      { icon: Type, label: "Typed text", detail: "Matched to curated entries" },
      { icon: ListOrdered, label: "Sign sequence", detail: "Unsupported words flagged" },
      { icon: Cpu, label: "Signer animation", detail: "3D, or a lighter 2D view" },
    ],
  },
];

export default function Home() {
  return (
    <div className="-mt-2">
      <section className="grid items-center gap-x-14 gap-y-14 pb-6 lg:grid-cols-12" aria-labelledby="hero-h">
        <div className="stagger lg:col-span-6">
          <h1 id="hero-h" className="max-w-[16ch] text-[2.5rem] font-semibold leading-[1.08] text-ink sm:text-[3.25rem]">
            Indian Sign Language, read and signed on your computer
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-2">
            Show a handshape to the camera and get text. Type a word and watch a signer play it. Everything runs on this computer, and nothing is uploaded.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/sign-to-text" className="inline-flex h-12 items-center gap-2 rounded-[var(--radius)] bg-primary px-5 font-medium text-on-primary transition-[background-color,transform] duration-150 hover:bg-primary-strong active:scale-[0.97]">
              <Hand aria-hidden="true" size={18} strokeWidth={1.75} />
              Start sign recognition
            </Link>
            <Link
              href="/text-to-sign"
              className="inline-flex h-12 items-center gap-2 rounded-[var(--radius)] border border-line-strong bg-surface px-5 font-medium text-ink transition-[background-color,border-color,transform] duration-150 hover:border-ink-3 hover:bg-subtle active:scale-[0.97]"
            >
              <Type aria-hidden="true" size={18} strokeWidth={1.75} />
              Convert text to sign
            </Link>
          </div>
          <p className="mt-6 max-w-xl text-sm leading-relaxed text-ink-3">
            {/* counts are read from the local SQLite database on each request */}
            <Suspense fallback="A limited, curated vocabulary, each sign labelled with its review status. Not a replacement for a qualified interpreter.">
              <HomeVocabularyLine />
            </Suspense>
          </p>
        </div>
        <div className="lg:col-span-6">
          <HeroVisual />
        </div>
      </section>

      <section className="mt-24" aria-labelledby="modes-h">
        <h2 id="modes-h" className="text-2xl font-semibold text-ink sm:text-[1.75rem]">
          Two directions, one workspace
        </h2>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <ModeCard
            href="/sign-to-text"
            icon={Hand}
            title="Sign to Text"
            body="For a signer. The camera finds hand landmarks and matches them to supported handshapes, or says plainly that it did not recognise them."
            points={["Live confidence against a visible threshold", "Speak, copy or correct each result", "Works with rules out of the box, or a trained kNN"]}
            cta="Open sign to text"
          />
          <ModeCard
            href="/text-to-sign"
            icon={Type}
            title="Text to Sign"
            body="For a hearing person. Type a supported word or phrase and a 3D signer (or the lighter 2D one) plays the mapped sign sequence."
            points={["Play, pause, scrub and slow to 0.5×", "Unsupported words are flagged, never guessed", "Review status shown on every sign"]}
            cta="Open text to sign"
          />
        </div>
      </section>

      <section className="mt-24" aria-labelledby="how-h">
        <h2 id="how-h" className="text-2xl font-semibold text-ink sm:text-[1.75rem]">
          How it works
        </h2>
        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          {PIPELINES.map((p) => (
            <div key={p.title} className="rounded-[16px] border border-line bg-surface p-6">
              <h3 className="text-sm font-medium text-ink-3">{p.title}</h3>
              <ol className="mt-4 grid grid-cols-3 gap-2">
                {p.steps.map((s, i) => (
                  <li key={s.label} className="relative">
                    <span className="flex size-11 items-center justify-center rounded-full border border-line bg-canvas text-primary">
                      <s.icon aria-hidden="true" size={18} strokeWidth={1.75} />
                    </span>
                    {i < p.steps.length - 1 && <span aria-hidden="true" className="absolute left-14 right-2 top-[22px] h-px bg-line-strong" />}
                    <p className="mt-3 text-sm font-medium text-ink">{s.label}</p>
                    <p className="mt-0.5 text-xs leading-snug text-ink-3">{s.detail}</p>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-24 grid gap-x-10 gap-y-8 rounded-[16px] border border-line bg-night/85 p-7 text-white backdrop-blur-sm sm:grid-cols-3 sm:p-10" aria-label="Principles">
        {(
          [
            [ShieldCheck, "Local only", "Camera frames are analysed in the browser and discarded. History lives in a SQLite file in the project folder."],
            [Database, "Limited on purpose", "A small, curated vocabulary of isolated signs. This is not continuous ISL translation."],
            [Captions, "Honest about content", "Every animation shows whether it has been reviewed against an ISL reference."],
          ] as const
        ).map(([I, t, b]) => (
          <div key={t}>
            <I aria-hidden="true" size={20} strokeWidth={1.75} className="text-accent-night" />
            <h2 className="mt-3 font-display text-lg font-semibold">{t}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-night-ink-2">{b}</p>
          </div>
        ))}
        <p className="text-sm text-night-ink-2 sm:col-span-3">
          <Link href="/about" className="font-medium text-white underline decoration-white/40 underline-offset-4 transition-colors hover:text-accent-night hover:decoration-accent-night">
            Read about privacy, limitations and validation
          </Link>
        </p>
      </section>
    </div>
  );
}
