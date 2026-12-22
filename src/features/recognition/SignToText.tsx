"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Check,
  CircleCheck,
  CircleDot,
  Copy,
  Eraser,
  Hand,
  LoaderCircle,
  ScanLine,
  Sparkles,
  TriangleExclamationPoint,
  CircleExclamationPoint,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { CameraPanel, type CameraStatus, type FrameResult } from "@/components/CameraPanel/CameraPanel";
import { ConfidenceMeter } from "@/components/RecognitionResult/ConfidenceMeter";
import { HandGlyph } from "@/components/RecognitionResult/HandGlyph";
import { Badge, Button, Notice, Panel, SegmentedControl } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import { NONE_LABEL, UNKNOWN_LABEL } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { speak, useSpeechSupported } from "@/lib/speech";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";
import { classifyKnn, classifyRules, type LabelledVector, type Prediction } from "./classifiers";
import { analyseHand } from "./features";
import { Stabiliser, type StableState } from "./stabiliser";
import { AiBar } from "@/features/ai/components";
import { ai, useAiReady } from "@/features/ai/client";
import { CaptureOverlay, useFrameCapture } from "@/features/ai/capture";
import { useAutoSignReader } from "@/features/ai/auto-reader";
import { growBox, type Box } from "@/features/ai/framing";
import type { AiRecognition } from "@/features/ai/types";

const LABEL: Record<string, string> = { ...Object.fromEntries(GESTURE_CLASSES.map((g) => [g.id, g.label])), [NONE_LABEL]: "Not a supported sign" };
const MIN_SAMPLES_PER_CLASS = 20;
const MIN_SESSIONS_PER_CLASS = 2;
/** Below this, a declined prediction is described as an unsupported handshape rather than a low-confidence match. */
const LOW_CONFIDENCE_FLOOR = 0.45;

type Mode = "rules" | "knn";
interface Logged {
  key: number;
  id: number | null;
  label: string;
  confidence: number;
  at: Date;
  feedback: "pending" | "confirmed" | "corrected";
  correctedTo?: string;
}

type ViewState = { icon: LucideIcon; tone: "neutral" | "ok" | "warn" | "bad" | "primary"; chip: string; title: string; body: string; spin?: boolean };

function describe(cam: CameraStatus, s: StableState, threshold: number): ViewState {
  if (cam === "idle") return { icon: Camera, tone: "neutral", chip: "Camera inactive", title: "Ready when you are", body: "Start the camera to begin recognising handshapes." };
  if (cam === "requesting") return { icon: Camera, tone: "neutral", chip: "Permission required", title: "Waiting for camera permission", body: "Choose Allow in the browser prompt." };
  if (cam === "loading-model") return { icon: LoaderCircle, spin: true, tone: "primary", chip: "Model loading", title: "Loading hand model", body: "The local model takes a few seconds the first time." };
  if (cam !== "running") return { icon: CircleExclamationPoint, tone: "bad", chip: "Camera or model error", title: "Recognition unavailable", body: "See the camera panel for details and a retry option." };
  switch (s.kind) {
    case "no-hand":
      return { icon: Hand, tone: "neutral", chip: "No hand detected", title: "Show one hand", body: "Hold your hand inside the frame, palm toward the camera, in even light." };
    case "settling":
      return { icon: ScanLine, tone: "primary", chip: "Detecting gesture", title: "Hold it steady…", body: "A result appears once 7 of the last 10 frames agree." };
    case "recognised":
      return { icon: CircleCheck, tone: "ok", chip: "Recognised", title: LABEL[s.label] ?? s.label, body: "Stable across the last 10 frames." };
    case "not-recognised":
      return s.confidence >= LOW_CONFIDENCE_FLOOR
        ? {
            icon: TriangleExclamationPoint,
            tone: "warn",
            chip: "Low confidence",
            title: "Not recognised",
            body: `Closest match: ${LABEL[s.closest] ?? s.closest} at ${Math.round(s.confidence * 100)}% — ${s.confidence >= threshold ? "too close to another sign" : `below the ${Math.round(threshold * 100)}% threshold`}.`,
          }
        : { icon: CircleExclamationPoint, tone: "bad", chip: "Unsupported gesture", title: "Not recognised", body: "This handshape does not match any sign in the demo vocabulary." };
  }
}

const chipTone: Record<ViewState["tone"], string> = {
  neutral: "bg-subtle text-ink-2",
  primary: "bg-primary-soft text-primary",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};

export function SignToText() {
  const [mode, setMode] = useState<Mode>("rules");
  const [threshold, setThreshold] = useState(0.7);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [state, setState] = useState<StableState>({ kind: "no-hand" });
  const [live, setLive] = useState<Prediction | null>(null);
  const [cam, setCam] = useState<CameraStatus>("idle");
  const [transcript, setTranscript] = useState<string[]>([]);
  const [recent, setRecent] = useState<Logged[]>([]);
  const [missedLabel, setMissedLabel] = useState("");
  const speechOk = useSpeechSupported();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // where the hands were recently (normalised), used to crop frames sent to AI
  const recentBox = useRef<{ box: Box | null; at: number }>({ box: null, at: 0 });
  const getBox = useCallback(() => recentBox.current.box, []);
  const capture = useFrameCapture(videoRef, getBox);
  const { ready: aiReady, settings: aiSettings } = useAiReady();
  const [aiResult, setAiResult] = useState<AiRecognition | null>(null);
  const [aiError, setAiError] = useState("");

  const stabiliser = useRef(new Stabiliser());
  const lastShown = useRef<string | null>(null);
  const keyRef = useRef(1);
  const settings = useRef({ mode, threshold, autoSpeak });
  useEffect(() => {
    settings.current = { mode, threshold, autoSpeak };
  }, [mode, threshold, autoSpeak]);

  const samplesRes = useResource(api.samples);
  const knnSet: LabelledVector[] = useMemo(() => (samplesRes.data?.rows ?? []).map((r) => ({ label: r.class_id, vector: r.features, session: r.session_id })), [samplesRes.data]);
  const trainedClasses = useMemo(() => {
    const counts = new Map<string, { samples: number; sessions: Set<string> }>();
    knnSet.forEach((s) => {
      const entry = counts.get(s.label) ?? { samples: 0, sessions: new Set<string>() };
      entry.samples += 1;
      if (s.session) entry.sessions.add(s.session);
      counts.set(s.label, entry);
    });
    return [...counts.values()].filter((entry) =>
      entry.samples >= MIN_SAMPLES_PER_CLASS && entry.sessions.size >= MIN_SESSIONS_PER_CLASS,
    ).length;
  }, [knnSet]);
  const knnReady = trainedClasses >= 2;
  const knnRef = useRef(knnSet);
  useEffect(() => {
    knnRef.current = knnSet;
  }, [knnSet]);

  // hands-free AI reading (the only AI mode on phones)
  const [autoAi, setAutoAi] = useState(true);
  const autoActive = aiReady && autoAi && cam === "running";
  const autoActiveRef = useRef(autoActive);
  useEffect(() => {
    autoActiveRef.current = autoActive;
  }, [autoActive]);
  const transcriptRef = useRef<string[]>([]);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  const lastAi = useRef<{ text: string; at: number }>({ text: "", at: 0 });

  const applyAiResult = useCallback((r: AiRecognition) => {
    setAiError("");
    if (!r.text) return;
    // the same sign held across two segments is one sign
    const now = Date.now();
    if (r.text.toLowerCase() === lastAi.current.text.toLowerCase() && now - lastAi.current.at < 6000) return;
    lastAi.current = { text: r.text, at: now };
    setAiResult(r);
    setTranscript((t) => [...t.slice(-19), r.text]);
    if (settings.current.autoSpeak) speak(r.text);
    api.logEvent({ event_type: "recognition", predicted_label: r.gloss || r.text, confidence: r.confidence, classifier: "gemini" }).catch(() => {});
  }, []);

  const auto = useAutoSignReader({
    videoRef,
    enabled: autoActive,
    language: aiSettings.language,
    context: () => transcriptRef.current.slice(-6).join(" "),
    onResult: applyAiResult,
    onError: setAiError,
  });

  const onRecognised = useCallback((label: string, confidence: number) => {
    // with AI reading on, the transcript comes from AI only (no double entries)
    if (!autoActiveRef.current) setTranscript((t) => [...t.slice(-19), LABEL[label] ?? label]);
    if (settings.current.autoSpeak) speak(LABEL[label] ?? label);
    const key = keyRef.current++;
    setRecent((r) => [{ key, id: null, label, confidence, at: new Date(), feedback: "pending" as const }, ...r].slice(0, 8));
    api
      .logEvent({ event_type: "recognition", predicted_label: label, confidence, classifier: settings.current.mode })
      .then(({ id }) => setRecent((r) => r.map((e) => (e.key === key ? { ...e, id } : e))))
      .catch((e: Error) => toast(`History not saved: ${e.message}`, "bad"));
  }, []);

  const onFrame = useCallback(
    (r: FrameResult | null) => {
      if (!r) {
        auto.reader.feed(null);
        stabiliser.current.reset();
        lastShown.current = null;
        setState({ kind: "no-hand" });
        setLive(null);
        return;
      }
      auto.reader.feed(r);
      if (r.hands.length) {
        const now = performance.now();
        const prev = now - recentBox.current.at < 1500 ? recentBox.current.box : null;
        recentBox.current = { box: growBox(prev, r.hands), at: now };
      }
      const hand = r.hands[0];
      let pred: Prediction | null = null;
      if (hand) {
        const a = analyseHand(hand.landmarks, r.aspect, hand.handedness === "Left");
        const { mode: m, threshold: th } = settings.current;
        pred = m === "knn" ? classifyKnn(a.vector, knnRef.current, th) : classifyRules(a, th, GESTURE_CLASSES.map((g) => g.id));
      }
      setLive(pred);
      const s = stabiliser.current.push(pred);
      // only re-render the result when its meaning changes, so the UI stays calm
      setState((prev) =>
        prev.kind === s.kind && (s.kind !== "recognised" || (prev.kind === "recognised" && prev.label === s.label)) && (s.kind !== "not-recognised" || (prev.kind === "not-recognised" && prev.closest === s.closest && Math.abs(prev.confidence - s.confidence) < 0.05))
          ? prev
          : s,
      );
      if (s.kind === "recognised") {
        if (lastShown.current !== s.label) {
          lastShown.current = s.label;
          onRecognised(s.label, s.confidence);
        }
      } else if (s.kind === "no-hand") {
        lastShown.current = null; // the same sign shown again later counts as a new event
      }
    },
    [onRecognised, auto.reader],
  );

  const feedback = (entry: Logged, corrected: string) => {
    if (!entry.id) return;
    api
      .correct(entry.id, corrected)
      .then(() => {
        setRecent((r) => r.map((e) => (e.key === entry.key ? { ...e, feedback: corrected === entry.label ? "confirmed" : "corrected", correctedTo: corrected } : e)));
        toast(corrected === entry.label ? "Marked correct and saved to history" : `Corrected to “${LABEL[corrected]}” and saved`);
      })
      .catch((e: Error) => toast(`Correction not saved: ${e.message}`, "bad"));
  };

  const reportMissed = () => {
    if (!missedLabel) return;
    api
      .logEvent({ event_type: "recognition", predicted_label: UNKNOWN_LABEL, confidence: live?.confidence ?? null, corrected_label: missedLabel, classifier: mode })
      .then(() => {
        toast(`Saved: you were showing “${LABEL[missedLabel]}”`);
        setMissedLabel("");
      })
      .catch((e: Error) => toast(`Correction not saved: ${e.message}`, "bad"));
  };

  const readWithAi = () => {
    setAiError("");
    capture
      .run(async (frames) => {
        const r = await ai.recognise(frames, aiSettings.language, transcript.slice(-6).join(" "));
        lastAi.current = { text: "", at: 0 }; // a manual read always counts
        setAiResult(r);
        applyAiResult(r);
      })
      .catch((e: Error) => setAiError(e.message));
  };

  /** The user picked one of the AI's alternative readings: replace the last AI entry. */
  const chooseAlternative = (alt: string) => {
    if (!aiResult) return;
    setTranscript((t) => (aiResult.text && t.at(-1) === aiResult.text ? [...t.slice(0, -1), alt] : [...t.slice(-11), alt]));
    setAiResult({ ...aiResult, text: alt, alternatives: aiResult.alternatives.filter((a) => a !== alt) });
    api.logEvent({ event_type: "recognition", predicted_label: aiResult.gloss || aiResult.text, confidence: aiResult.confidence, corrected_label: alt, classifier: "gemini" }).catch(() => {});
    toast(`Changed to “${alt}”`);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcript.join(" "));
      toast("Recognised text copied");
    } catch {
      toast("Copy is not available in this browser", "bad");
    }
  };

  const clearAll = () => {
    setTranscript([]);
    stabiliser.current.reset();
    lastShown.current = null;
    toast("Result cleared", "info");
  };

  const view = describe(cam, state, threshold);
  const ViewIcon = view.icon;
  const highlight = cam === "running" ? (state.kind === "recognised" ? "ok" : state.kind === "not-recognised" ? "warn" : null) : null;
  const latest = recent[0];

  // Movie-style caption inside the video: the newest words, with a marker while AI reads.
  const captionWords = transcript.slice(-5).join(" ");
  const subtitle =
    captionWords || (autoActive && auto.state === "reading") ? (
      <>
        {captionWords}
        {autoActive && auto.state === "reading" && <span className="ml-1.5 inline-block text-white/70 motion-safe:animate-pulse">…</span>}
      </>
    ) : null;
  const aiShown = autoActive && aiResult && aiResult.text;

  const guide =
    state.kind === "no-hand" ? (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center animate-fade" aria-hidden="true">
        <div className="flex aspect-[3/4] h-[72%] flex-col items-center justify-end rounded-[28px] border-2 border-dashed border-white/70 pb-4">
          <span className="rounded-full bg-black/60 px-3 py-1 text-sm font-semibold text-white">Place one hand inside the frame</span>
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-10">
      <AiBar what="short bursts of still camera frames, cropped to your hands and face, each time you sign" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <CameraPanel
            onFrame={onFrame}
            onStatus={setCam}
            highlight={highlight}
            videoRef={videoRef}
            subtitle={subtitle}
            overlay={capture.phase !== "idle" ? <CaptureOverlay phase={capture.phase} count={capture.count} frame={capture.frame} /> : guide}
          />
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-3" aria-label="Positioning tips">
            <li>• About an arm’s length from the camera</li>
            <li>• Palm toward the camera, fingers up</li>
            <li>• Even light, plain background</li>
          </ul>
          {aiReady && (
            <Panel aria-labelledby="ai-read-h" className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="ai-read-h" className="flex items-center gap-2 font-semibold text-ink">
                    <Sparkles aria-hidden="true" size={18} className="text-primary" />
                    Any sign, read by AI
                  </h2>
                  <p className="mt-0.5 text-sm text-ink-3">Any sign, including movement, in {aiSettings.language}. Just sign: AI reads each sign when your hands pause or drop.</p>
                </div>
                {!autoAi && (
                  <Button variant="primary" size="lg" icon={Sparkles} disabled={cam !== "running" || capture.busy} onClick={readWithAi} className="hidden lg:inline-flex">
                    {capture.busy ? "Reading…" : "Read with AI"}
                  </Button>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="flex items-center gap-2 text-sm font-semibold">
                  <span
                    aria-hidden="true"
                    className={`size-2.5 rounded-full ${auto.state === "recording" ? "bg-bad motion-safe:animate-pulse" : auto.state === "reading" ? "bg-primary motion-safe:animate-pulse" : auto.state === "waiting" ? "bg-ok" : "bg-ink-3"}`}
                  />
                  <span className="text-ink-2">
                    {cam !== "running"
                      ? "Start the camera to begin"
                      : !autoAi
                        ? "Automatic reading is off"
                        : auto.state === "recording"
                          ? "Watching your sign…"
                          : auto.state === "reading"
                            ? "AI is reading…"
                            : "Ready: start signing"}
                  </span>
                </p>
                <label className="hidden min-h-10 cursor-pointer items-center gap-2 text-sm text-ink-2 lg:flex">
                  <input type="checkbox" checked={autoAi} onChange={(e) => setAutoAi(e.target.checked)} className="size-4 accent-[var(--primary)]" />
                  Read automatically
                </label>
              </div>
              {aiError && (
                <div className="mt-3">
                  <Notice tone="bad" icon={CircleExclamationPoint} title="AI reading failed">
                    {aiError}
                  </Notice>
                </div>
              )}
              {aiResult && !capture.busy && (
                <div className="mt-4 rounded-[var(--radius)] bg-subtle p-3.5 animate-fade" aria-live="polite">
                  {aiResult.text ? (
                    <>
                      <p className="font-display text-3xl font-semibold text-ink">{aiResult.text}</p>
                      <p className="mt-1 text-sm text-ink-3">
                        <span className="font-mono">{aiResult.gloss}</span> · {Math.round(aiResult.confidence * 100)}% sure
                      </p>
                      {aiResult.alternatives.length > 0 && (
                        <div className="mt-3">
                          <p className="text-sm text-ink-2">Not right? It might be:</p>
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {aiResult.alternatives.map((a) => (
                              <button key={a} type="button" onClick={() => chooseAlternative(a)} className="min-h-10 rounded-full border border-line-strong bg-surface px-3 text-sm font-semibold text-ink-2 hover:border-primary hover:text-primary">
                                {a}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="font-semibold text-warn">{aiResult.handsVisible ? "No clear sign was read." : "No hands were visible."}</p>
                  )}
                  {aiResult.notes && <p className="mt-2 text-sm text-ink-3">{aiResult.notes}</p>}
                </div>
              )}
              {transcript.length > 0 && (
                <p className="mt-3 text-sm text-ink-3">
                  <span className="font-semibold text-ink-2">So far: </span>
                  {transcript.join(" ")}
                </p>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Panel aria-labelledby="result-h" className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id="result-h" className="text-sm font-semibold text-ink-3">
                Recognition result
              </h2>
              {aiShown ? (
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${chipTone.primary}`}>
                  <Sparkles aria-hidden="true" size={14} />
                  Read by AI
                </span>
              ) : (
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${chipTone[view.tone]}`}>
                  <ViewIcon aria-hidden="true" size={14} className={view.spin ? "animate-spin motion-reduce:animate-none" : ""} />
                  {view.chip}
                </span>
              )}
            </div>

            {/* fixed height so the panel does not jump as states change */}
            <div aria-live="polite" aria-atomic="true" className="mt-4 flex min-h-[7.5rem] items-center gap-4">
              {aiShown ? (
                <div key={aiResult.text} className="animate-enter">
                  <p className="font-display text-[2.75rem] font-semibold leading-none text-ink">{aiResult.text}</p>
                  <p className="mt-2 text-sm text-ink-3">
                    <span className="font-mono">{aiResult.gloss}</span> · {Math.round(aiResult.confidence * 100)}% sure · {aiSettings.language}
                  </p>
                </div>
              ) : state.kind === "recognised" && cam === "running" ? (
                <>
                  <span className="flex size-[84px] shrink-0 items-center justify-center rounded-2xl bg-ok-soft">
                    <HandGlyph gesture={state.label} size={68} />
                  </span>
                  <div key={state.label} className="animate-enter">
                    <p className="font-display text-[2.75rem] font-semibold leading-none text-ink">{view.title}</p>
                    <p className="mt-2 text-sm text-ink-3">{view.body}</p>
                  </div>
                </>
              ) : (
                <div key={view.chip} className="animate-fade">
                  <p className={`font-display text-2xl font-semibold ${view.tone === "warn" ? "text-warn" : view.tone === "bad" ? "text-bad" : "text-ink"}`}>{view.title}</p>
                  <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-3">{view.body}</p>
                </div>
              )}
            </div>

            <div className="mt-4 min-h-[4.25rem]">
              {aiShown ? (
                <ConfidenceMeter value={aiResult.confidence} threshold={threshold} tone={aiResult.confidence >= threshold ? "ok" : "warn"} />
              ) : cam === "running" && live ? (
                <ConfidenceMeter value={live.confidence} threshold={threshold} tone={state.kind === "recognised" ? "ok" : state.kind === "not-recognised" ? "warn" : "neutral"} />
              ) : (
                <p className="text-sm text-ink-3">Confidence appears here while a hand is visible.</p>
              )}
            </div>

            {latest && latest.feedback === "pending" && (
              <div className="mt-5 rounded-[var(--radius)] bg-subtle p-3.5 animate-fade">
                <p className="text-sm text-ink-2">
                  Was <b className="text-ink">{LABEL[latest.label]}</b> right?
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <Button size="sm" icon={Check} onClick={() => feedback(latest, latest.label)} disabled={!latest.id}>
                    Yes, correct
                  </Button>
                  <label className="sr-only" htmlFor="sb-correct">
                    Choose what you actually showed
                  </label>
                  <select
                    id="sb-correct"
                    value=""
                    disabled={!latest.id}
                    onChange={(e) => e.target.value && feedback(latest, e.target.value)}
                    className="h-9 rounded-[var(--radius)] border border-line-strong bg-surface px-2.5 text-sm font-semibold text-ink"
                  >
                    <option value="" disabled>
                      No, it was…
                    </option>
                    {GESTURE_CLASSES.filter((g) => g.id !== latest.label).map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                    <option value={NONE_LABEL}>Not a supported sign</option>
                  </select>
                </div>
              </div>
            )}

            {state.kind === "not-recognised" && cam === "running" && (
              <div className="mt-5 rounded-[var(--radius)] bg-subtle p-3.5 animate-fade">
                <label htmlFor="sb-missed" className="text-sm text-ink-2">
                  Showing a supported sign that was missed? Record it for evaluation:
                </label>
                <div className="mt-2 flex gap-2">
                  <select id="sb-missed" value={missedLabel} onChange={(e) => setMissedLabel(e.target.value)} className="h-9 min-w-0 flex-1 rounded-[var(--radius)] border border-line-strong bg-surface px-2.5 text-sm text-ink">
                    <option value="">Choose sign…</option>
                    {GESTURE_CLASSES.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" onClick={reportMissed} disabled={!missedLabel}>
                    Save
                  </Button>
                </div>
              </div>
            )}

            <div className="mt-6 border-t border-line pt-5">
              <h3 className="text-sm font-semibold text-ink-3" id="transcript-h">
                Recognised text
              </h3>
              <p aria-labelledby="transcript-h" className="mt-2 min-h-[3.25rem] rounded-[var(--radius)] border border-line bg-canvas px-4 py-3 font-display text-xl font-semibold text-ink">
                {transcript.length ? transcript.join(" · ") : <span className="font-sans text-base font-normal text-ink-3">Recognised signs build up here, in order.</span>}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" icon={Volume2} disabled={!speechOk || transcript.length === 0} onClick={() => speak(transcript.join(", "))}>
                  Speak
                </Button>
                <Button size="sm" icon={Copy} disabled={transcript.length === 0} onClick={copy}>
                  Copy
                </Button>
                <Button size="sm" variant="ghost" icon={Eraser} disabled={transcript.length === 0} onClick={clearAll}>
                  Clear
                </Button>
              </div>
              {!speechOk && <p className="mt-2 text-xs text-ink-3">Speech output is not available in this browser.</p>}
            </div>
          </Panel>

          <details className="group rounded-[14px] border border-line bg-surface">
            <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-5 text-sm font-semibold text-ink">
              Recognition settings
              <span className="text-xs font-normal text-ink-3">
                {mode === "rules" ? "Handshape rules" : "Trained kNN"} · {Math.round(threshold * 100)}%
              </span>
            </summary>
            <div className="space-y-5 border-t border-line px-5 py-5">
              <div>
                <p className="mb-2 text-sm font-semibold text-ink">Classifier</p>
                <SegmentedControl
                  label="Classifier"
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    stabiliser.current.reset();
                  }}
                  options={[
                    { value: "rules", label: "Handshape rules" },
                    { value: "knn", label: "Trained (kNN)", disabled: !knnReady },
                  ]}
                />
                <p className="mt-1.5 text-xs leading-relaxed text-ink-3">
                  {knnReady ? (
                    `kNN has ${knnSet.length} recorded frames. A class is enabled after at least ${MIN_SAMPLES_PER_CLASS} frames across ${MIN_SESSIONS_PER_CLASS} separate sessions; currently ${trainedClasses} classes qualify.`
                  ) : (
                    <>
                      Record at least {MIN_SAMPLES_PER_CLASS} frames per sign across {MIN_SESSIONS_PER_CLASS} separate sessions for two or more signs on the{" "}
                      <Link href="/evaluation" className="font-semibold text-primary underline-offset-2 hover:underline">
                        Evaluation page
                      </Link>{" "}
                      to enable it.
                    </>
                  )}
                </p>
              </div>
              <div>
                <label htmlFor="sb-threshold" className="flex justify-between text-sm font-semibold text-ink">
                  Acceptance threshold <span className="font-mono">{Math.round(threshold * 100)}%</span>
                </label>
                <input id="sb-threshold" type="range" min={0.5} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="mt-2 w-full" />
                <p className="text-xs text-ink-3">Below this, or when two signs score too closely, the result is “Not recognised”.</p>
              </div>
              <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                <input type="checkbox" checked={autoSpeak} disabled={!speechOk} onChange={(e) => setAutoSpeak(e.target.checked)} className="size-4 accent-[var(--primary)]" />
                Speak each recognised sign aloud
              </label>
            </div>
          </details>
        </div>
      </div>

      <div className="grid gap-10 lg:grid-cols-12">
        <section aria-labelledby="recent-h" className="lg:col-span-7">
          <div className="flex items-baseline justify-between">
            <h2 id="recent-h" className="text-xl font-semibold text-ink">
              Recent results
            </h2>
            <Link href="/history" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
              Full history
            </Link>
          </div>
          {recent.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">Nothing recognised in this session yet.</p>
          ) : (
            <ol className="mt-3 divide-y divide-line rounded-[14px] border border-line bg-surface">
              {recent.map((e) => (
                <li key={e.key} className="flex items-center gap-3 px-4 py-3 animate-fade">
                  <HandGlyph gesture={e.label} size={32} />
                  <span className="font-semibold text-ink">{LABEL[e.label]}</span>
                  <span className="font-mono text-sm text-ink-3">{Math.round(e.confidence * 100)}%</span>
                  <span className="ml-auto flex items-center gap-3">
                    {e.feedback === "confirmed" && <Badge tone="ok" icon={Check}>Confirmed</Badge>}
                    {e.feedback === "corrected" && <Badge tone="bad">Corrected → {LABEL[e.correctedTo!]}</Badge>}
                    {e.feedback === "pending" && <Badge icon={CircleDot}>No feedback</Badge>}
                    <time className="text-xs tabular-nums text-ink-3" dateTime={e.at.toISOString()}>
                      {e.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </time>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="supported-h" className="lg:col-span-5">
          <h2 id="supported-h" className="text-xl font-semibold text-ink">
            Supported handshapes
          </h2>
          <p className="mt-1 text-sm text-ink-3">Only these six static handshapes can be recognised.</p>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {GESTURE_CLASSES.map((g) => {
              const on = cam === "running" && state.kind === "recognised" && state.label === g.id;
              return (
                <li key={g.id} title={g.description} className={`flex items-center gap-2.5 rounded-[var(--radius)] border px-3 py-2 transition-colors ${on ? "border-ok bg-ok-soft" : "border-line bg-surface"}`}>
                  <HandGlyph gesture={g.id} size={34} />
                  <span className="text-sm font-semibold text-ink">{g.label}</span>
                  {on && <Check aria-label="currently recognised" size={16} className="ml-auto text-ok" />}
                </li>
              );
            })}
          </ul>
          <div className="mt-5">
            <Notice title="Isolated handshapes, not ISL sentences">
              The recogniser matches single static handshapes under tested conditions. It does not understand movement, facial grammar or continuous signing.
            </Notice>
          </div>
        </section>
      </div>
    </div>
  );
}
