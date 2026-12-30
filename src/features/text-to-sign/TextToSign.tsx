"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookmarkCheck, CircleCheck, Eraser, Info, LoaderCircle, Play, Sparkles, TriangleExclamationPoint, Volume2 } from "lucide-react";
import type { SignClip } from "@/animation/types";
import { unifyViews } from "@/animation/view";
import { AiBar, MicButton } from "@/features/ai/components";
import { ai, useAiReady } from "@/features/ai/client";
import type { AiTextToSign } from "@/features/ai/types";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { SignAnimationPlayer } from "@/components/SignAnimationPlayer/SignAnimationPlayer";
import { Badge, Button, Notice, Panel } from "@/components/ui/primitives";
import type { SignAnimationRow } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { speak, useSpeechSupported } from "@/lib/speech";
import { EXAMPLE_INPUTS, PHRASES, WORD_ALIASES } from "../vocabulary/data";
import { buildSkipLookup, explainSkipped } from "./explain";
import { normalise, parseText, sentenceWords, sentenceWordsFromSigns, type Token } from "./parse";

const MAX_CHARS = 500;

interface LookupRequest {
  text: string;
  tokens: Token[];
  nonce: number;
}

/** Supported entries for suggestions, each with the sign sequence it plays. */
const SUGGESTIONS: { text: string; glosses: string }[] = [
  ...PHRASES.map((p) => ({ text: p.phrase, glosses: p.sequence.map((id) => SIGN_CLIP_MAP[id]?.gloss ?? id).join(" + ") })),
  ...Object.entries(WORD_ALIASES).map(([w, id]) => ({ text: w, glosses: SIGN_CLIP_MAP[id]?.gloss ?? id })),
].filter((s, i, all) => all.findIndex((x) => x.text === s.text) === i);

/** /text-to-sign?text=please%20help opens with that text already converted. It is not logged to the history again. Next keeps visited pages mounted, so a new link has to start the page afresh (key). */
export function TextToSign() {
  const text = (useSearchParams().get("text") ?? "").slice(0, MAX_CHARS);
  return <Converter key={text} initialText={text} />;
}

function Converter({ initialText }: { initialText: string }) {
  const [input, setInput] = useState(initialText);
  const [req, setReq] = useState<LookupRequest | null>(() => (initialText.trim() ? { text: initialText.trim(), tokens: parseText(initialText.trim()), nonce: 1 } : null));
  const [playingClip, setPlayingClip] = useState(0);
  const vocab = useResource(api.vocabulary);
  const speechOk = useSpeechSupported();
  const { ready: aiReady, settings: aiSettings } = useAiReady();
  const [aiRes, setAiRes] = useState<{ nonce: number; loading: boolean; data?: AiTextToSign; error?: string } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const meta = useMemo(() => Object.fromEntries((vocab.data?.signs ?? []).map((s) => [s.id, s])) as Record<string, SignAnimationRow>, [vocab.data]);
  const skipLookup = useMemo(() => buildSkipLookup(vocab.data?.signs ?? []), [vocab.data]);

  const libClips = useMemo(() => (req ? req.tokens.flatMap((t) => (t.kind === "sign" ? t.clipIds.map((id) => SIGN_CLIP_MAP[id]).filter(Boolean) : [])) : []), [req]);
  // Gemini's sequence, when it answered for the current request
  const aiData = aiRes && req && aiRes.nonce === req.nonce ? aiRes.data : undefined;
  const aiPlayable = useMemo(
    () => (aiData ? aiData.signs.map((s, i) => ({ i, clip: s.source === "library" ? SIGN_CLIP_MAP[s.clipId ?? ""] : s.clip })).filter((x): x is { i: number; clip: SignClip } => Boolean(x.clip)) : []),
    [aiData],
  );
  const usingAi = aiPlayable.length > 0;
  const aiLoading = Boolean(aiRes?.loading && req && aiRes.nonce === req.nonce);
  // While AI is still working, play nothing: starting with the curated words
  // and then restarting with the AI sequence splits the sentence in two.
  const clips = useMemo(() => (aiLoading ? [] : unifyViews(usingAi ? aiPlayable.map((x) => x.clip) : libClips)), [aiLoading, usingAi, aiPlayable, libClips]);
  // the whole typed sentence, each word linked to the clips that sign it
  const sentence = useMemo(() => {
    if (!req) return [];
    if (usingAi) return sentenceWordsFromSigns(req.text, aiPlayable.map((x) => aiData?.signs[x.i]?.word ?? ""));
    return sentenceWords(req.text, req.tokens, (t) => t.clipIds.filter((id) => SIGN_CLIP_MAP[id]).length);
  }, [req, usingAi, aiPlayable, aiData]);
  const unsupported = req?.tokens.filter((t) => t.kind === "unsupported") ?? [];
  // which typed token each played clip belongs to, for current-word highlighting
  const clipOwner = useMemo(() => (req ? req.tokens.flatMap((t, i) => (t.kind === "sign" ? t.clipIds.filter((id) => SIGN_CLIP_MAP[id]).map(() => i) : [])) : []), [req]);
  const currentToken = !usingAi && clips.length ? clipOwner[playingClip] : -1;
  const currentAiSign = usingAi ? (aiPlayable[playingClip]?.i ?? -1) : -1;

  // On phones the player sits below the form: bring it into view once there is something to watch.
  useEffect(() => {
    if (!req || clips.length === 0 || !window.matchMedia("(max-width: 1023px)").matches) return;
    stageRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }, [req, clips.length, usingAi]);
  const words = normalise(input);
  const lastWord = /\s$/.test(input) ? "" : (words.at(-1) ?? "");
  const matches = lastWord ? SUGGESTIONS.filter((s) => s.text.startsWith(lastWord) && s.text !== lastWord).slice(0, 6) : [];

  const submit = (text: string) => {
    const trimmed = text.trim().slice(0, MAX_CHARS);
    if (!trimmed) return;
    const tokens = parseText(trimmed);
    const nonce = (req?.nonce ?? 0) + 1;
    setReq({ text: trimmed, tokens, nonce });
    setPlayingClip(0);
    // Ask Gemini only when the curated library cannot sign everything, or for another sign language.
    const needsAi = aiSettings.language !== "ISL" || tokens.some((t) => t.kind === "unsupported");
    if (aiReady && needsAi) {
      setAiRes({ nonce, loading: true });
      ai.textToSign(trimmed, aiSettings.language)
        .then((data) => setAiRes((r) => (r?.nonce === nonce ? { nonce, loading: false, data } : r)))
        .catch((e: Error) => setAiRes((r) => (r?.nonce === nonce ? { nonce, loading: false, error: e.message } : r)));
    } else {
      setAiRes(null);
    }
    const seq = tokens.flatMap((t) => (t.kind === "sign" ? t.clipIds : []));
    api
      .logEvent({
        event_type: "text_to_sign",
        input_text: trimmed,
        predicted_label: seq.join(" ") || null,
        corrected_label:
          tokens
            .filter((t) => t.kind === "unsupported")
            .map((t) => t.text)
            .join(" ") || null,
      })
      .catch(() => {});
  };

  const complete = (s: string) => {
    const base = input.replace(/[^\s]*$/, "");
    setInput(`${base}${s} `);
    document.getElementById("sb-text")?.focus();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:gap-x-8">
      <div className="space-y-6 lg:col-span-5 lg:row-start-1">
        <Panel className="p-4 sm:p-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(input);
            }}
          >
            <label htmlFor="sb-text" className="font-display text-xl font-semibold text-ink">
              What would you like to say?
            </label>
            <p id="sb-text-hint" className="mt-0.5 text-sm text-ink-3">
              {aiReady ? "Type or speak anything. Words outside the curated vocabulary are signed by AI." : "Only words in the demo vocabulary can be signed. Press Enter to convert."}
            </p>
            <textarea
              id="sb-text"
              value={input}
              maxLength={MAX_CHARS}
              rows={5}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(input);
                }
              }}
              aria-describedby="sb-text-hint sb-text-count"
              placeholder="e.g. Please help"
              autoComplete="off"
              spellCheck
              className="mt-4 block w-full resize-y rounded-2xl border-2 border-line-strong bg-canvas px-5 py-4 text-2xl leading-relaxed text-ink transition-[border-color,background-color,box-shadow] duration-200 placeholder:text-ink-3/80 hover:border-ink-3 focus:border-primary focus:bg-surface focus:shadow-[0_14px_34px_-18px_var(--primary)] focus:outline-none"
            />
            <div className="mt-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5" aria-label="Word suggestions">
                {matches.map((m) => (
                  <button
                    key={m.text}
                    type="button"
                    onClick={() => complete(m.text)}
                    aria-label={`${m.text}, signs as ${m.glosses}`}
                    className="rounded-md bg-primary-soft px-2 py-1 text-sm font-semibold text-primary hover:bg-primary/25"
                  >
                    {m.text}
                    {m.glosses.toLowerCase() !== m.text && <span className="ml-1 font-mono text-xs font-normal opacity-80">{m.glosses}</span>}
                  </button>
                ))}
              </div>
              <p id="sb-text-count" className="ml-auto font-mono text-xs tabular-nums text-ink-3">
                {words.length} {words.length === 1 ? "word" : "words"} · {input.length}/{MAX_CHARS}
              </p>
            </div>
            <MicButton
              className="mt-3"
              onText={(t) => {
                setInput(t.slice(0, MAX_CHARS));
                submit(t);
              }}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" size="lg" disabled={!input.trim()} className="group w-full sm:w-auto">
                Convert to sign language
                <ArrowRight aria-hidden="true" size={18} className="transition-transform duration-200 group-hover:translate-x-1" />
              </Button>
              <Button
                size="lg"
                variant="ghost"
                icon={Eraser}
                disabled={!input && !req}
                onClick={() => {
                  setInput("");
                  setReq(null);
                  setAiRes(null);
                }}
              >
                Clear
              </Button>
            </div>
          </form>

          <div className="mt-5 border-t border-line pt-4">
            <p className="text-sm font-semibold text-ink-2">Try an example</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLE_INPUTS.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setInput(ex);
                    submit(ex);
                  }}
                  className="rounded-full border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-ink-2 transition-[color,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary hover:text-primary active:scale-[0.97]"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        </Panel>
        <AiBar what="your text or voice recording" />
      </div>

      <div className="lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
        <div ref={stageRef} className="scroll-mt-20 lg:sticky lg:top-8">
          {clips.length > 0 ? (
            <SignAnimationPlayer key={`${req!.nonce}-${usingAi ? "ai" : "lib"}`} clips={clips} meta={meta} sentence={sentence} onClipChange={setPlayingClip} showDetails={clips.length === 1} />
          ) : (
            <EmptyStage unsupportedOnly={!!req && !aiLoading} loading={aiLoading} />
          )}
        </div>
      </div>

      <div className="space-y-6 lg:col-span-5 lg:row-start-2">
        {req && (
          <section aria-labelledby="lookup-h" className="animate-enter" aria-live="polite">
            <div className="flex items-center justify-between">
              <h2 id="lookup-h" className="text-lg font-semibold text-ink">
                How your text was matched
              </h2>
              {speechOk && (
                <Button size="sm" variant="ghost" icon={Volume2} onClick={() => speak(req.text)}>
                  Speak text
                </Button>
              )}
            </div>
            {aiLoading && (
              <p className="mt-3 flex items-center gap-2 rounded-[var(--radius)] bg-primary-soft px-3 py-2.5 text-sm font-semibold text-primary" role="status">
                <LoaderCircle aria-hidden="true" size={16} className="animate-spin" />
                AI is working out the {aiSettings.language} signs…
              </p>
            )}
            {aiRes?.error && req && aiRes.nonce === req.nonce && (
              <div className="mt-3">
                <Notice tone="warn" icon={TriangleExclamationPoint} title="AI signing failed">
                  {aiRes.error} Showing the curated signs only.
                </Notice>
              </div>
            )}
            {aiData && (
              <div className="mt-3 space-y-2">
                {aiData.glossOrder && (
                  <p className="text-sm text-ink-3">
                    {aiSettings.language} order: <span className="font-mono font-semibold text-ink">{aiData.glossOrder}</span>
                  </p>
                )}
                <details className="group rounded-[var(--radius)] border border-line bg-surface">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold text-ink">
                    How each sign is made
                    <span className="text-xs font-normal text-ink-3">{aiData.signs.length} signs · tap to {""}<span className="group-open:hidden">open</span><span className="hidden group-open:inline">close</span></span>
                  </summary>
                <ol className="space-y-2 border-t border-line p-2" aria-label="Signs chosen by AI">
                  {aiData.signs.map((s, i) => (
                    <li
                      key={i}
                      aria-current={i === currentAiSign ? "true" : undefined}
                      className={`rounded-[var(--radius)] border px-3 py-2.5 transition-colors ${i === currentAiSign ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-ink">{s.gloss}</span>
                        {s.word && s.word.toUpperCase() !== s.gloss && <span className="text-sm text-ink-3">“{s.word}”</span>}
                        <span className="ml-auto">
                          {s.source === "library" ? (
                            <Badge tone="primary" icon={CircleCheck}>Curated</Badge>
                          ) : s.source === "learned" ? (
                            <Badge tone="warn" icon={BookmarkCheck}>AI · learned</Badge>
                          ) : s.source === "new" ? (
                            <Badge tone="warn" icon={Sparkles}>AI · new</Badge>
                          ) : (
                            <Badge tone="bad">No animation</Badge>
                          )}
                        </span>
                      </div>
                      {s.description && <p className="mt-1 text-sm leading-relaxed text-ink-2">{s.description}</p>}
                      {s.source !== "library" && s.confidence === "low" && <p className="mt-1 text-xs text-warn">AI is unsure about this one: signs vary by region.</p>}
                    </li>
                  ))}
                </ol>
                </details>
                {aiData.notes && <p className="text-xs text-ink-3">{aiData.notes}</p>}
              </div>
            )}
            {!aiData && <ul className="stagger mt-3 flex flex-wrap gap-2" aria-label="Words in your text">
              {req.tokens.map((t, i) =>
                t.kind === "sign" ? (
                  <li
                    key={i}
                    aria-current={i === currentToken ? "true" : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${i === currentToken ? "bg-primary text-on-primary" : "bg-primary-soft text-primary"}`}
                  >
                    {i === currentToken && <span className="sr-only">Now signing: </span>}
                    <CircleCheck aria-hidden="true" size={15} />
                    {t.text}
                    <span className="font-mono text-xs font-normal opacity-85">{t.clipIds.map((id) => SIGN_CLIP_MAP[id]?.gloss).join(" + ")}</span>
                  </li>
                ) : (
                  <li key={i} className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-warn/60 bg-warn-soft px-3 py-1.5 text-sm font-semibold text-warn">
                    <TriangleExclamationPoint aria-hidden="true" size={15} />
                    <span className="line-through decoration-1">{t.text}</span>
                    <span className="font-normal">not available</span>
                  </li>
                ),
              )}
            </ul>}
            {unsupported.length > 0 && !aiData && !aiLoading && (
              <div className="mt-3">
                <Notice tone="warn" icon={TriangleExclamationPoint} title={`${unsupported.length === 1 ? "1 word" : `${unsupported.length} words`} skipped`}>
                  <ul className="mt-1 space-y-1.5">
                    {unsupported.map((u, i) => {
                      const why = explainSkipped(u.text, skipLookup);
                      return (
                        <li key={i}>
                          <b className="text-ink">“{u.text}”</b>{" "}
                          {!vocab.data
                            ? "has no animation (checking the vocabulary for details…)."
                            : why.kind === "not-in-vocabulary"
                            ? "is not in the vocabulary."
                            : why.kind === "retired"
                              ? `has no animation. ${why.note}`
                              : `is listed (${why.label}) but has no animation yet: awaiting a credible ISL reference.`}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2">No sign is shown for skipped words and nothing is substituted. Fingerspelling is not used: no ISL alphabet animation is available yet.</p>
                </Notice>
              </div>
            )}
            {clips.length > 1 && !usingAi && <p className="mt-3 text-sm text-ink-3">Signs play in a curated order. English word order is not assumed to be ISL grammar.</p>}
          </section>
        )}

        <details className="card">
          <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-5 text-sm font-semibold text-ink">
            Supported words and phrases
            <span className="text-xs font-normal text-ink-3">{SUGGESTIONS.length} words and phrases</span>
          </summary>
          <ul className="flex flex-wrap gap-1.5 border-t border-line px-5 py-4">
            {SUGGESTIONS.map((w) => (
              <li key={w.text} className="rounded-md bg-subtle px-2 py-1 text-sm text-ink-2">
                {w.text}
                {w.glosses.toLowerCase() !== w.text && <span className="ml-1 font-mono text-xs text-ink-3">→ {w.glosses}</span>}
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3 text-xs text-ink-3">Every supported sign is an unverified prototype unless marked reviewed. See the Vocabulary page for unsupported entries and why.</p>
        </details>

        {vocab.error && (
          <Notice tone="warn" icon={TriangleExclamationPoint} title="Vocabulary database unavailable">
            Animations still play, but review status could not be loaded ({vocab.error}). Is the local server running?
          </Notice>
        )}
      </div>

    </div>
  );
}

function EmptyStage({ unsupportedOnly, loading = false }: { unsupportedOnly: boolean; loading?: boolean }) {
  if (loading) {
    return (
      <div className="flex aspect-[480/420] w-full items-center justify-center rounded-[20px] border border-line bg-stage p-8 text-center" role="status">
        <p className="flex flex-col items-center gap-5 font-display text-lg font-semibold text-ink">
          <span aria-hidden="true" className="flex h-12 items-center gap-1.5 text-primary">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="h-full w-1.5 animate-wave-bar rounded-full bg-current" style={{ animationDelay: `${i * 110}ms` }} />
            ))}
          </span>
          Preparing signs with AI…
        </p>
      </div>
    );
  }
  const Icon = unsupportedOnly ? Info : Play;
  return (
    <div className="overflow-hidden card">
      <div className="relative flex aspect-[480/420] w-full items-end justify-center overflow-hidden bg-stage bg-[radial-gradient(70%_60%_at_50%_38%,var(--surface),transparent)] p-5 text-center">
        {!unsupportedOnly && (
          // eslint-disable-next-line @next/next/no-img-element -- one fixed, already compressed picture
          <img src="/avatar/hello.webp" alt="" width={960} height={840} className="absolute inset-0 h-full w-full" />
        )}
        <div className={`relative animate-enter rounded-2xl bg-surface/95 px-5 py-4 shadow-card ${unsupportedOnly ? "my-auto max-w-sm" : "max-w-md"}`}>
          <span className={`mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary ${unsupportedOnly ? "" : "hidden"}`}>
            <Icon aria-hidden="true" size={24} />
          </span>
          <p className="font-display text-xl font-semibold text-ink">{unsupportedOnly ? "Not available in this demo vocabulary" : "Ready to sign for you"}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-2">
            {unsupportedOnly ? "None of the words you typed has an animation, so nothing is shown and nothing is substituted. “How your text was matched” says why each word was skipped." : "Type a supported word or phrase, or choose an example, and the signer will show it here."}
          </p>
        </div>
      </div>
      <div className="flex h-[66px] items-center gap-3 border-t border-line px-3 opacity-50" aria-hidden="true">
        <span className="size-11 rounded-full bg-subtle" />
        <span className="h-2 flex-1 rounded-full bg-subtle" />
      </div>
    </div>
  );
}
