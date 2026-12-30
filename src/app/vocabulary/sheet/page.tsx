import type { Metadata } from "next";
import { Rig, STAGE } from "@/animation/avatar/Avatar";
import { compileTimeline, resolvePose, sampleTrail } from "@/animation/timeline";
import { SIGN_CLIPS } from "@/animation/timelines/signs";

export const metadata: Metadata = { title: "Word sign practice sheet" };

// Printable practice sheet: every curated word sign drawn at three moments
// (start, middle, end) by the same rig that animates Text to Sign. Also the
// source of the word pages in docs/SignBridge-Supported-Gestures.pdf.

const BASIS: Record<string, string> = {
  legacy: "first prototype",
  iconic: "common Indian gesture",
  recalled: "from ISL descriptions",
  illustrated: "matches a published ISL illustration",
  "ai-generated": "AI generated",
};

const words = SIGN_CLIPS.filter((c) => c.view === "avatar");

function frames(clipId: string) {
  const clip = words.find((c) => c.id === clipId)!;
  const tl = compileTimeline([clip]);
  const span = tl.clips[0];
  const ks = clip.keyframes;
  const pick = [ks[0], ks[Math.floor((ks.length - 1) / 2)], ks[ks.length - 1]];
  const times = [...new Set(pick.map((k) => span.start + k.t))];
  const trail = sampleTrail(tl, 0);
  return times.map((t, i) => ({ pose: resolvePose(tl, t), trail: trail.length ? { points: trail, progress: times.length > 1 ? i / (times.length - 1) : 1 } : null }));
}

export default function WordSheetPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 print:max-w-none print:p-0">
      <h1 className="font-display text-3xl font-semibold text-ink">Word sign practice sheet</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink-3">
        {words.length} word signs from the SignBridge library, each shown at its start, middle and end. The figure faces you, so its right hand is on your left. All are unverified prototypes: check them against an ISL reference before teaching them.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {words.map((c) => (
          <section key={c.id} className="break-inside-avoid rounded-xl border border-line bg-surface p-3" id={c.id}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-ink">{c.label}</h2>
              <span className="text-xs text-ink-3">
                {c.twoHanded ? "2 hands" : "1 hand"} · {c.motion === "dynamic" ? "moves" : "still"} · {BASIS[c.authoringBasis] ?? c.authoringBasis}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {frames(c.id).map((f, i) => (
                <div key={i} className="relative overflow-hidden rounded-lg bg-subtle">
                  <svg viewBox={`40 70 ${STAGE.w - 80} ${STAGE.h - 80}`} className="block h-auto w-full" role="img" aria-label={`${c.label}, ${["start", "middle", "end"][i] ?? "end"}`}>
                    <Rig pose={f.pose} trail={f.trail} />
                  </svg>
                  <span className="absolute left-1.5 top-1 text-[10px] font-semibold text-ink-3">{i + 1}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-sm leading-snug text-ink-2">{c.description}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
