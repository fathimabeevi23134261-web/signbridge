"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, BookmarkCheck, Check, CircleCheck, Eye, GraduationCap, LoaderCircle, Pencil, RotateCcw, Search, Sparkles, Trash2, TriangleExclamationPoint } from "lucide-react";
import { SIGN_CLIPS } from "@/animation/timelines/signs";
import type { SignClip } from "@/animation/types";
import { CameraPanel, type CameraStatus, type FrameResult } from "@/components/CameraPanel/CameraPanel";
import { SignAnimationPlayer } from "@/components/SignAnimationPlayer/SignAnimationPlayer";
import { Badge, Button, Notice, Panel, SegmentedControl } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import { AiBar } from "@/features/ai/components";
import { ai, useAiReady } from "@/features/ai/client";
import { CaptureOverlay, useFrameCapture } from "@/features/ai/capture";
import { growBox, type Box } from "@/features/ai/framing";
import type { AiCoaching, LearnedSign } from "@/features/ai/types";
import { classifyRules } from "@/features/recognition/classifiers";
import { analyseHand } from "@/features/recognition/features";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";

// Practice with feedback for beginners: watch a sign, try it on camera, get
// specific corrections. Gemini coaches any sign; for the six handshapes the
// on-device classifier also checks the handshape instantly.

type Source = "curated" | "any" | "learned";

// ---- progress (localStorage) ------------------------------------------------
type Progress = Record<string, { best: number; attempts: number }>;
const PKEY = "signbridge.practice";
const plisteners = new Set<() => void>();
let pRaw: string | null = null;
let pCache: Progress = {};
function readProgress(): Progress {
  const now = localStorage.getItem(PKEY);
  if (now !== pRaw) {
    pRaw = now;
    try {
      pCache = now ? (JSON.parse(now) as Progress) : {};
    } catch {
      pCache = {};
    }
  }
  return pCache;
}
function recordAttempt(id: string, score: number) {
  const p = readProgress();
  const cur = p[id] ?? { best: 0, attempts: 0 };
  localStorage.setItem(PKEY, JSON.stringify({ ...p, [id]: { best: Math.max(cur.best, score), attempts: cur.attempts + 1 } }));
  plisteners.forEach((l) => l());
}
const EMPTY: Progress = {};
function useProgress(): Progress {
  return useSyncExternalStore(
    (cb) => {
      plisteners.add(cb);
      return () => plisteners.delete(cb);
    },
    readProgress,
    () => EMPTY,
  );
}

const CURATED = SIGN_CLIPS.filter((c) => c.keyframes.length > 0);
const VERDICT: Record<AiCoaching["verdict"], { title: string; tone: "ok" | "warn" | "bad" | "neutral" }> = {
  correct: { title: "You got it!", tone: "ok" },
  almost: { title: "Almost there", tone: "warn" },
  "try-again": { title: "Let’s try again", tone: "bad" },
  "no-sign-seen": { title: "I couldn’t see your hands", tone: "neutral" },
};

export function Practice() {
  const { ready: aiReady, settings } = useAiReady();
  const progress = useProgress();
  const [source, setSource] = useState<Source>("curated");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<SignClip | null>(null);
  const [anyWord, setAnyWord] = useState("");
  const [finding, setFinding] = useState(false);
  const [learned, setLearned] = useState<LearnedSign[] | null>(null);
  const [cam, setCam] = useState<CameraStatus>("idle");
  const [coach, setCoach] = useState<AiCoaching | null>(null);
  const [localNote, setLocalNote] = useState("");
  const [error, setError] = useState("");
  const [replay, setReplay] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // recent hand area, so frames sent for feedback are cropped to the learner
  const recentBox = useRef<{ box: Box | null; at: number }>({ box: null, at: 0 });
  const getBox = useCallback(() => recentBox.current.box, []);
  const capture = useFrameCapture(videoRef, getBox);
  const tryRef = useRef<HTMLDivElement>(null);
  // on-device handshape votes collected while frames are captured
  const votes = useRef<Map<string, number> | null>(null);

  // ISL curated clips only make sense when practising ISL
  const curatedOk = settings.language === "ISL";
  const effectiveSource: Source = !curatedOk && source === "curated" ? "any" : source;

  useEffect(() => {
    if (effectiveSource !== "learned" || !aiReady) return;
    let live = true;
    ai.learned(settings.language)
      .then((s) => live && setLearned(s))
      .catch(() => live && setLearned([]));
    return () => {
      live = false;
    };
  }, [effectiveSource, aiReady, settings.language]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CURATED.filter((c) => !q || c.label.toLowerCase().includes(q) || c.gloss.toLowerCase().includes(q));
  }, [query]);

  const choose = (clip: SignClip) => {
    setTarget(clip);
    setCoach(null);
    setLocalNote("");
    setError("");
    setReplay((r) => r + 1);
    if (window.matchMedia("(max-width: 1023px)").matches) setTimeout(() => tryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const findAny = async () => {
    const word = anyWord.trim();
    if (!word) return;
    setFinding(true);
    setError("");
    try {
      const out = await ai.textToSign(word, settings.language);
      const first = out.signs.find((s) => s.source === "library" || s.clip);
      const clip = first?.source === "library" ? CURATED.find((c) => c.id === first.clipId) : first?.clip;
      if (clip) choose(clip);
      else setError(`AI could not make an animation for “${word}”. Try another word.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setFinding(false);
    }
  };

  const forget = async (s: LearnedSign) => {
    try {
      await ai.forget(s.language, s.gloss);
      setLearned((l) => l?.filter((x) => x.gloss !== s.gloss) ?? null);
      if (target?.id === s.clip.id) setTarget(null);
      toast(`Removed ${s.gloss}. It will be generated again next time.`, "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not remove it", "bad");
    }
  };

  const onFrame = useCallback(
    (r: FrameResult | null) => {
      if (r?.hands.length) {
        const now = performance.now();
        const prev = now - recentBox.current.at < 1500 ? recentBox.current.box : null;
        recentBox.current = { box: growBox(prev, r.hands), at: now };
      }
      const v = votes.current;
      if (!v || !r || !target?.recognitionClass) return;
      const hand = r.hands[0];
      if (!hand) {
        v.set("(no hand)", (v.get("(no hand)") ?? 0) + 1);
        return;
      }
      const p = classifyRules(analyseHand(hand.landmarks, r.aspect, hand.handedness === "Left"), 0.6, GESTURE_CLASSES.map((g) => g.id));
      const label = p.label ?? "(unclear)";
      v.set(label, (v.get(label) ?? 0) + 1);
    },
    [target],
  );

  /** Countdown, capture, then on-device handshape check (when it applies) and AI coaching (when on). */
  const check = () => {
    if (!target) return;
    setError("");
    setCoach(null);
    setLocalNote("");
    votes.current = target.recognitionClass ? new Map() : null;
    capture
      .run(async (frames) => {
        const v = votes.current;
        votes.current = null;
        let local = "";
        let localMatch = false;
        if (v && v.size) {
          const [top, n] = [...v.entries()].sort((x, y) => y[1] - x[1])[0];
          const total = [...v.values()].reduce((x, y) => x + y, 0);
          const want = GESTURE_CLASSES.find((g) => g.id === target.recognitionClass);
          const seen = GESTURE_CLASSES.find((g) => g.id === top)?.label ?? top;
          localMatch = top === target.recognitionClass;
          local = `${seen} in ${Math.round((n / total) * 100)}% of frames (target handshape: ${want?.label})`;
          setLocalNote(localMatch ? `On-device check: your handshape matches ${want?.label}.` : `On-device check: saw ${seen}, expected ${want?.label}. ${want?.description ?? ""}`);
        }
        if (!aiReady) {
          recordAttempt(target.id, localMatch ? 100 : 30);
          return;
        }
        const out = await ai.coach(frames, settings.language, { gloss: target.gloss, label: target.label, description: target.description }, local);
        setCoach(out);
        recordAttempt(target.id, out.score);
      }, 3)
      .catch((e: Error) => setError(e.message));
  };

  const canCheck = cam === "running" && !!target && !capture.busy && (aiReady || !!target.recognitionClass);
  const best = target ? progress[target.id] : undefined;

  return (
    <div className="space-y-6">
      <AiBar what="a burst of 8 still camera frames of your attempt" />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* 1. choose */}
        <Panel aria-labelledby="pick-h" className="p-4 sm:p-5 lg:col-span-4">
          <h2 id="pick-h" className="flex items-center gap-2 font-semibold text-ink">
            <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-on-primary">1</span>
            Pick a sign
          </h2>
          <div className="mt-3 overflow-x-auto">
            <SegmentedControl
              label="Where the sign comes from"
              value={effectiveSource}
              onChange={setSource}
              options={[
                { value: "curated", label: "Curated", disabled: !curatedOk },
                { value: "any", label: "Any word", disabled: !aiReady },
                { value: "learned", label: "AI-learned", disabled: !aiReady },
              ]}
            />
          </div>

          {effectiveSource === "curated" && (
            <>
              <label className="relative mt-3 block">
                <span className="sr-only">Search signs</span>
                <Search aria-hidden="true" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-11 w-full rounded-[var(--radius)] border border-line-strong bg-canvas pl-9 pr-3 text-ink placeholder:text-ink-3" />
              </label>
              <ul className="mt-3 grid max-h-[22rem] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-2">
                {list.map((c) => {
                  const p = progress[c.id];
                  const on = target?.id === c.id;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => choose(c)}
                        aria-pressed={on}
                        className={`flex min-h-12 w-full flex-col items-start rounded-[var(--radius)] border px-3 py-2 text-left transition-colors ${on ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-ink-3"}`}
                      >
                        <span className="text-sm font-semibold text-ink">{c.label}</span>
                        <span className="text-xs text-ink-3">{p ? `Best ${p.best}% · ${p.attempts} tries` : c.recognitionClass ? "Instant handshape check" : "Not tried yet"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {effectiveSource === "any" && (
            <form
              className="mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                findAny();
              }}
            >
              <label htmlFor="any-word" className="text-sm text-ink-2">
                Type any word. AI will show you the {settings.language} sign.
              </label>
              <div className="mt-2 flex gap-2">
                <input id="any-word" value={anyWord} maxLength={40} onChange={(e) => setAnyWord(e.target.value)} placeholder="e.g. water" className="h-12 min-w-0 flex-1 rounded-[var(--radius)] border border-line-strong bg-canvas px-3 text-ink placeholder:text-ink-3" />
                <Button type="submit" variant="primary" size="lg" disabled={!anyWord.trim() || finding} icon={finding ? LoaderCircle : ArrowRight}>
                  {finding ? "…" : "Show"}
                </Button>
              </div>
            </form>
          )}

          {effectiveSource === "learned" && (
            <div className="mt-3">
              <p className="text-sm text-ink-3">Signs AI has already created for {settings.language}. If one looks wrong, remove it and it will be generated again.</p>
              {!learned ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-ink-3">
                  <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> Loading…
                </p>
              ) : learned.length === 0 ? (
                <p className="mt-3 text-sm text-ink-3">Nothing yet. Use “Any word” or Text to Sign to teach it new signs.</p>
              ) : (
                <ul className="mt-3 max-h-[22rem] divide-y divide-line overflow-y-auto rounded-[var(--radius)] border border-line">
                  {learned.map((s) => (
                    <li key={s.gloss} className="flex items-center gap-2 px-3 py-2">
                      <button type="button" onClick={() => choose(s.clip)} className="min-h-10 flex-1 text-left">
                        <span className="block text-sm font-semibold text-ink">{s.word || s.gloss}</span>
                        <span className="text-xs text-ink-3">
                          {s.gloss} · used {s.uses}×{progress[s.clip.id] ? ` · best ${progress[s.clip.id].best}%` : ""}
                        </span>
                      </button>
                      <button type="button" onClick={() => forget(s)} aria-label={`Remove ${s.gloss}: it looks wrong`} title="Looks wrong: remove" className="inline-flex size-10 items-center justify-center rounded-[var(--radius)] text-ink-3 hover:bg-bad-soft hover:text-bad">
                        <Trash2 aria-hidden="true" size={17} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {error && (
            <div className="mt-3">
              <Notice tone="bad" icon={TriangleExclamationPoint}>
                {error}
              </Notice>
            </div>
          )}
        </Panel>

        {/* 2. watch */}
        <section aria-labelledby="watch-h" className="lg:col-span-4">
          <h2 id="watch-h" className="mb-3 flex items-center gap-2 font-semibold text-ink">
            <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-on-primary">2</span>
            Watch it
          </h2>
          {target ? (
            <>
              <SignAnimationPlayer key={`${target.id}-${replay}`} clips={[target]} meta={{}} showDetails={false} />
              <div className="mt-3 rounded-[var(--radius)] border border-line bg-surface p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-xl font-semibold text-ink">{target.label}</p>
                  <span className="font-mono text-xs text-ink-3">{target.gloss}</span>
                  {target.authoringBasis === "ai-generated" ? (
                    <Badge tone="warn" icon={Sparkles}>AI-generated</Badge>
                  ) : (
                    <Badge tone="primary" icon={BookmarkCheck}>Curated</Badge>
                  )}
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{target.description}</p>
                {best && <p className="mt-2 text-xs text-ink-3">Your best: {best.best}% after {best.attempts} tries</p>}
              </div>
            </>
          ) : (
            <div className="flex aspect-[480/420] items-center justify-center rounded-[14px] border border-dashed border-line-strong bg-surface p-6 text-center text-sm text-ink-3">
              <span>
                <GraduationCap aria-hidden="true" size={32} className="mx-auto mb-2 text-primary" />
                Pick a sign to see how it is made.
              </span>
            </div>
          )}
        </section>

        {/* 3. try */}
        <section aria-labelledby="try-h" ref={tryRef} className="scroll-mt-20 lg:col-span-4">
          <h2 id="try-h" className="mb-3 flex items-center gap-2 font-semibold text-ink">
            <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-on-primary">3</span>
            Try it and get feedback
          </h2>
          <CameraPanel onFrame={onFrame} onStatus={setCam} videoRef={videoRef} overlay={<CaptureOverlay phase={capture.phase} count={capture.count} frame={capture.frame} />} />
          <Button variant="primary" size="lg" icon={Check} disabled={!canCheck} onClick={check} className="mt-3 w-full">
            {capture.busy ? "Checking…" : "Check my sign"}
          </Button>
          <p className="mt-1.5 text-xs text-ink-3">
            {!target ? "Pick a sign first." : cam !== "running" ? "Start the camera first." : !aiReady && !target.recognitionClass ? "Turn on AI assist to get feedback on this sign." : "A 3-second countdown starts, then sign for about 2 seconds."}
          </p>

          {localNote && (
            <p className="mt-3 rounded-[var(--radius)] bg-subtle px-3 py-2 text-sm text-ink-2" role="status">
              {localNote}
            </p>
          )}

          {coach && <CoachCard coach={coach} onWatch={() => setReplay((r) => r + 1)} onRetry={check} canRetry={canCheck} />}
        </section>
      </div>

      <Notice icon={Eye} title="How the feedback works">
        AI compares 8 still frames of your attempt with the target sign. Still frames lose some movement, so treat the score as a guide, not a grade. For the six numbered or “Good” handshapes, the on-device recogniser also checks your handshape. Always confirm signs you rely on with a fluent signer or a dictionary.
      </Notice>
    </div>
  );
}

function CoachCard({ coach, onWatch, onRetry, canRetry }: { coach: AiCoaching; onWatch: () => void; onRetry: () => void; canRetry: boolean }) {
  const v = VERDICT[coach.verdict];
  const ring = v.tone === "ok" ? "text-ok" : v.tone === "warn" ? "text-warn" : v.tone === "bad" ? "text-bad" : "text-ink-3";
  return (
    <div className="mt-4 rounded-[14px] border border-line bg-surface p-4 animate-enter" aria-live="polite">
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 44 44" className={`size-16 shrink-0 ${ring}`} role="img" aria-label={`Score ${coach.score} out of 100`}>
          <circle cx="22" cy="22" r="19" fill="none" stroke="var(--line)" strokeWidth="4" />
          <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(coach.score / 100) * 119.4} 119.4`} transform="rotate(-90 22 22)" />
          <text x="22" y="26.5" textAnchor="middle" className="fill-ink font-display text-[12px] font-semibold">
            {coach.score}
          </text>
        </svg>
        <div>
          <p className={`font-display text-2xl font-semibold ${ring}`}>{v.title}</p>
          {coach.seenDescription && <p className="text-sm text-ink-3">{coach.seenDescription}</p>}
        </div>
      </div>
      {coach.topTip && (
        <p className="mt-4 rounded-[var(--radius)] bg-primary-soft px-3 py-2.5 font-semibold text-primary">
          <span className="sr-only">Most important: </span>
          {coach.topTip}
        </p>
      )}
      {coach.aspects.length > 0 && (
        <ul className="mt-3 space-y-2">
          {coach.aspects.map((a, i) => (
            <li key={i} className="flex gap-2.5 text-sm">
              {a.status === "good" ? <CircleCheck aria-label="Good" size={18} className="mt-0.5 shrink-0 text-ok" /> : <Pencil aria-label="Fix" size={18} className="mt-0.5 shrink-0 text-warn" />}
              <span>
                <b className="capitalize text-ink">{a.aspect}: </b>
                <span className="text-ink-2">{a.feedback}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {coach.encouragement && <p className="mt-3 text-sm italic text-ink-3">{coach.encouragement}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button icon={Eye} onClick={onWatch}>
          Watch again
        </Button>
        <Button variant="primary" icon={RotateCcw} onClick={onRetry} disabled={!canRetry}>
          Try again
        </Button>
      </div>
    </div>
  );
}
