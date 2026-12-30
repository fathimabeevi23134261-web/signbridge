"use client";

import { Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Camera, Check, CircleCheck, CircleDot, Copy, Ear, Eraser, Hand, LoaderCircle, ScanLine, Sparkles, TriangleExclamationPoint, CircleExclamationPoint, Volume2, VolumeX, type LucideIcon, Lightbulb, Ruler } from "lucide-react";
import { CameraPanel, type CameraStatus, type FrameResult } from "@/components/CameraPanel/CameraPanel";
import { ConfidenceMeter } from "@/components/RecognitionResult/ConfidenceMeter";
import { HandGlyph } from "@/components/RecognitionResult/HandGlyph";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge, Button, Notice, Panel, SegmentedControl } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import { NONE_LABEL, UNKNOWN_LABEL } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { cue, setAudioSettings, speak, stopSpeaking, useAudioSettings, useSpeechSupported } from "@/lib/speech";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";
import { classifyKnn, classifyRules, type LabelledVector, type Prediction } from "./classifiers";
import { analyseHand, LandmarkSmoother } from "./features";
import { Stabiliser, type StableState } from "./stabiliser";
import { stageOf } from "./stage";
import { StageStatus } from "./StageStatus";
import { classifyIsl, HandSpeed, ISL_DIGITS, ISL_LETTERS, islLabel, loadIslModel, type IslModel } from "./isl-model";
import { classifyDynamic, DYN_NONE, dynamicFeatures, DynamicSegmenter, loadDynamicModel, type DynamicModel } from "./dynamic-model";
import { matchTaught, TAKES_WANTED, taughtId, withSign } from "./taught-signs";
import { taughtStore, TeachSign } from "./TeachSign";
import { AiBar } from "@/features/ai/components";
import { ai, useAiReady } from "@/features/ai/client";
import { CaptureOverlay, useFrameCapture } from "@/features/ai/capture";
import { useAutoSignReader } from "@/features/ai/auto-reader";
import { growBox, type Box } from "@/features/ai/framing";
import type { AiRecognition } from "@/features/ai/types";

const ISL_CLASSES = [...ISL_LETTERS, ...ISL_DIGITS];
const LABEL: Record<string, string> = {
  ...Object.fromEntries(GESTURE_CLASSES.map((g) => [g.id, g.label])),
  ...Object.fromEntries(ISL_CLASSES.map((c) => [c, islLabel(c)])),
  [NONE_LABEL]: "Not a supported sign",
};
/** A fingerspelled word ends when no hand is seen for this long. */
const WORD_GAP_MS = 1200;
/** The letter model is very sure of itself even on non-letters, so it needs at least this much. */
const ISL_MIN_CONFIDENCE = 0.85;
/** Hand movement per second (in hand sizes) above which a sign is not a held letter. */
const ISL_MAX_MOTION = 1.05;
const MOVING = "__moving__";
/** Letters are not read until the hands have been still this long after moving. */
const SETTLE_AFTER_MOTION_MS = 200;
/** The moving-sign model must be at least this sure to write a word. */
const DYN_MIN_CONFIDENCE = 0.5;
/** To write a word at the first short pause, before the sign is certainly over, it must be surer. */
const DYN_EARLY_CONFIDENCE = 0.8;
const MIN_SAMPLES_PER_CLASS = 20;
const MIN_SESSIONS_PER_CLASS = 2;
/** Below this, a declined prediction is described as an unsupported handshape rather than a low-confidence match. */
const LOW_CONFIDENCE_FLOOR = 0.45;
type Mode = "isl" | "rules" | "knn";
/** What the signer is doing. Kept apart, because hands making a word pass through shapes that look like letters. */
type Reading = "words" | "letters";
interface Logged {
  key: number;
  id: number | null;
  label: string;
  confidence: number;
  at: Date;
  feedback: "pending" | "confirmed" | "corrected";
  correctedTo?: string;
  /** Read by the on-device moving-sign model. */
  dynamic?: boolean;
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
      return { icon: ScanLine, tone: "primary", chip: "Detecting gesture", title: "Hold it steady…", body: "A result appears as soon as a few frames in a row agree on one sign." };
    case "recognised":
      return { icon: CircleCheck, tone: "ok", chip: "Recognised", title: LABEL[s.label] ?? s.label, body: "Several frames in a row agree on this sign." };
    case "not-recognised":
      if (s.closest === MOVING) return { icon: ScanLine, tone: "primary", chip: "Hand moving", title: "Hold it still…", body: "Letters and numbers are read when the hand stays still. To sign words, switch to Words." };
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

/** ISL letters and digits are shown as the character; the six handshapes as a drawn hand. */
function SignGlyph({ id, size }: { id: string; size: number }) {
  if (!ISL_CLASSES.includes(id)) return <HandGlyph gesture={id} size={size} />;
  return (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.6 }} className="flex shrink-0 items-center justify-center font-display font-semibold leading-none text-ink">
      {id}
    </span>
  );
}

const chipTone: Record<ViewState["tone"], string> = {
  neutral: "bg-subtle text-ink-2",
  primary: "bg-primary-soft text-primary",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};

/** /sign-to-text?reading=letters opens the page ready for letters, e.g. from the alphabet lesson. */
function ReadingFromLink({ onLetters }: { onLetters: () => void }) {
  const letters = useSearchParams().get("reading") === "letters";
  const open = useEffectEvent(onLetters);
  useEffect(() => {
    if (letters) open();
  }, [letters]);
  return null;
}

/** How long the outcome of a moving sign stays in the status line. */
const OUTCOME_MS = 3000;
const HANDS_MISSING_MS = 2500;

export function SignToText() {
  const [reading, setReading] = useState<Reading>("words");
  const [mode, setMode] = useState<Mode>("isl");
  const [islModel, setIslModel] = useState<IslModel | null>(null);
  const [islError, setIslError] = useState("");
  const islRef = useRef<IslModel | null>(null);
  useEffect(() => {
    loadIslModel().then(
      (m) => {
        islRef.current = m;
        setIslModel(m);
      },
      (e: Error) => {
        setIslError(e.message);
        setMode((cur) => (cur === "isl" ? "rules" : cur));
      },
    );
  }, []);
  // on-device moving-sign model (IDSLD and INCLUDE, 13 signs)
  const [dynModel, setDynModel] = useState<DynamicModel | null>(null);
  const [dynError, setDynError] = useState("");
  const dynRef = useRef<DynamicModel | null>(null);
  const segmenter = useRef(new DynamicSegmenter());
  const [segmenting, setSegmenting] = useState(false);
  /** Last segment the moving-sign model read, accepted or not. */
  const [dynLast, setDynLast] = useState<{ label: string | null; best: string; confidence: number; key: number } | null>(null);
  useEffect(() => {
    loadDynamicModel().then(
      (m) => {
        Object.assign(LABEL, m.labels);
        dynRef.current = m;
        setDynModel(m);
      },
      (e: Error) => setDynError(e.message),
    );
  }, []);
  // signs the user taught on this device
  const taught = taughtStore.use();
  const taughtRef = useRef(taught);
  useEffect(() => {
    taughtRef.current = taught;
    for (const t of taught) LABEL[taughtId(t.word)] = t.word;
  }, [taught]);
  const teachRef = useRef<{ word: string; takes: Float32Array[] } | null>(null);
  const [teaching, setTeaching] = useState<{ word: string; count: number } | null>(null);
  const showTeaching = useCallback(() => {
    const t = teachRef.current;
    setTeaching(t && { word: t.word, count: t.takes.length });
  }, []);
  const saveTaught = useCallback(() => {
    const t = teachRef.current;
    if (!t) return;
    LABEL[taughtId(t.word)] = t.word;
    taughtStore.set(withSign(taughtStore.get(), t.word, t.takes));
    teachRef.current = null;
    showTeaching();
    toast(`“${t.word}” is saved. Sign it to try it.`);
  }, [showTeaching]);

  // fingerspelling: letters join into one word until the hand is away for WORD_GAP_MS
  const spell = useRef<{ word: string; kind: "letter" | "digit" | null; noHandSince: number | null }>({ word: "", kind: null, noHandSince: null });
  const motion = useRef({ speed: new HandSpeed(), at: 0, movingAt: 0 });
  const [threshold, setThreshold] = useState(0.65);
  const audio = useAudioSettings();
  const autoSpeak = audio.enabled;
  const [state, setState] = useState<StableState>({ kind: "no-hand" });
  const [live, setLive] = useState<Prediction | null>(null);
  const [cam, setCam] = useState<CameraStatus>("idle");
  const [hands, setHands] = useState(0);
  const [handsMissing, setHandsMissing] = useState(false);
  const [oldOutcome, setOldOutcome] = useState(0);
  useEffect(() => {
    const missing = cam === "running" && hands === 0;
    const id = window.setTimeout(() => setHandsMissing(missing), missing ? HANDS_MISSING_MS : 0);
    return () => window.clearTimeout(id);
  }, [cam, hands]);
  useEffect(() => {
    if (!dynLast) return;
    const id = window.setTimeout(() => setOldOutcome(dynLast.key), OUTCOME_MS);
    return () => window.clearTimeout(id);
  }, [dynLast]);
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

  // at ~25 fps a clear sign is accepted after 4 frames (about 0.15 s), an unsteady one after 8 (about 0.3 s)
  const stabiliser = useRef(new Stabiliser(8, 6, 0.65));
  const smoothers = useRef({ image: new LandmarkSmoother(), world: new LandmarkSmoother(), handedness: "" });
  // hand presence, debounced so a single dropped frame does not beep
  const handPresent = useRef({ on: false, streak: 0 });
  const [aiUnsure, setAiUnsure] = useState<AiRecognition | null>(null);
  const lastShown = useRef<string | null>(null);
  const keyRef = useRef(1);
  const settings = useRef({ reading, mode, threshold, autoSpeak });
  useEffect(() => {
    settings.current = { reading, mode, threshold, autoSpeak };
    stabiliser.current.setThreshold(threshold);
  }, [reading, mode, threshold, autoSpeak]);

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

  // Hands-free AI guesses, for movements the on-device model could not read.
  const [autoAi, setAutoAi] = useState(true);
  const autoActive = aiReady && autoAi && cam === "running" && reading === "words";
  const transcriptRef = useRef<string[]>([]);
  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  /** Writes letters/digits into the transcript, joining a run into one word. */
  const writeSpelled = useCallback(
    (chars: string) => {
      const sp = spell.current;
      const kind = /^\d+$/.test(chars) ? "digit" : "letter";
      const len = transcriptRef.current.length;
      const continues = sp.word !== "" && sp.kind === kind && len > 0;
      sp.word = continues ? sp.word + chars : chars;
      sp.kind = kind;
      const word = sp.word;
      setTranscript((t) => (continues && t.length ? [...t.slice(0, -1), word] : [...t, word]));
    },
    [],
  );

  // An AI reading is only ever a guess to tap. On labelled ISL clips Gemini was
  // usually wrong while claiming to be 85-95% sure, so it never writes by itself.
  const applyAiResult = useCallback((r: AiRecognition) => {
    setAiError("");
    if (!r.text) return;
    setAiUnsure(r);
    if (settings.current.autoSpeak) cue("unsure");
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
    if (settings.current.mode === "isl") {
      // letters and digits build up a word (fingerspelling) or number
      writeSpelled(label);
      if (settings.current.autoSpeak) {
        cue("recognised");
        speak(label, { queue: true });
      }
    } else {
      const word = LABEL[label] ?? label;
      setTranscript((t) => [...t, word]);
      if (settings.current.autoSpeak) {
        cue("recognised");
        speak(word, { queue: true });
      }
    }
    const key = keyRef.current++;
    setRecent((r) => [{ key, id: null, label, confidence, at: new Date(), feedback: "pending" as const }, ...r].slice(0, 8));
    api
      .logEvent({ event_type: "recognition", predicted_label: label, confidence, classifier: settings.current.mode })
      .then(({ id }) => setRecent((r) => r.map((e) => (e.key === key ? { ...e, id } : e))))
      .catch((e: Error) => toast(`History not saved: ${e.message}`, "bad"));
  }, [writeSpelled]);

  /** A moving sign was read on the device: write it as a whole word. */
  const onDynamic = useCallback(
    (label: string, confidence: number) => {
      const word = LABEL[label] ?? label;
      spell.current = { word: "", kind: null, noHandSince: spell.current.noHandSince };
      setAiUnsure(null); // guesses about an earlier movement
      setTranscript((t) => [...t, word]);
      if (settings.current.autoSpeak) {
        cue("recognised");
        speak(word, { queue: true });
      }
      const key = keyRef.current++;
      setRecent((r) => [{ key, id: null, label, confidence, at: new Date(), feedback: "pending" as const, dynamic: true }, ...r].slice(0, 8));
      api
        .logEvent({ event_type: "recognition", predicted_label: label.startsWith("taught:") ? word : label, confidence, classifier: label.startsWith("taught:") ? "taught" : "dynamic" })
        .then(({ id }) => setRecent((r) => r.map((e) => (e.key === key ? { ...e, id } : e))))
        .catch((e: Error) => toast(`History not saved: ${e.message}`, "bad"));
    },
    [],
  );

  const onFrame = useCallback(
    (r: FrameResult | null) => {
      if (!r) {
        auto.reader.feed(null);
        segmenter.current.reset();
        motion.current.speed.reset();
        setSegmenting(false);
        stabiliser.current.reset();
        smoothers.current.image.reset();
        smoothers.current.world.reset();
        handPresent.current = { on: false, streak: 0 };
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
      const { reading: what, mode: m, threshold: th } = settings.current;
      const classify = (landmarks: typeof r.hands[number]["landmarks"], world: typeof r.hands[number]["world"], left: boolean) => {
        const a = analyseHand(landmarks, r.aspect, left, world);
        return m === "knn" ? classifyKnn(a.vector, knnRef.current, th) : classifyRules(a, th, GESTURE_CLASSES.map((g) => g.id));
      };
      // with two hands in view, use whichever one shows a supported sign most clearly
      let hand = r.hands[0];
      if (what === "letters" && m !== "isl" && r.hands.length > 1) {
        hand = r.hands
          .map((h) => ({ h, c: classify(h.landmarks, h.world, h.handedness === "Left").confidence * (0.5 + 0.5 * h.score) }))
          .sort((a, b) => b.c - a.c)[0].h;
      }
      let pred: Prediction | null = null;
      // hand speed in hand sizes per second, the same at any camera frame rate
      const mo = motion.current;
      const now = performance.now();
      const dt = Math.min(0.25, Math.max(0.016, (now - mo.at) / 1000));
      mo.at = now;
      const speed = mo.speed.push(now, r.hands, r.aspect);
      if (speed > ISL_MAX_MOTION) mo.movingAt = now;
      // words: cut the stream into movements and read each one on the device
      if (what === "words") {
        const dyn = dynRef.current;
        const seg = segmenter.current.push({ t: now, hands: r.hands, aspect: r.aspect }, speed, dt);
        // a clear sign is written at the first short pause; otherwise wait for the segment to end
        const teach = teachRef.current;
        const early = seg || teach ? null : segmenter.current.early(now);
        const read = seg ?? early;
        if (teach) {
          // teaching: a finished movement is a recording, not something to read
          if (seg) {
            teach.takes.push(dynamicFeatures(seg));
            auto.reader.discard();
            if (settings.current.autoSpeak) cue("recognised");
            if (teach.takes.length >= TAKES_WANTED) saveTaught();
            else showTeaching();
          }
        } else if (read) {
          const mine = dyn && taughtRef.current.length ? matchTaught(dyn, dynamicFeatures(read), taughtRef.current) : null;
          const p = mine?.word
            ? { label: taughtId(mine.word), best: taughtId(mine.word), confidence: mine.confidence }
            : dyn
              ? classifyDynamic(dyn, read, early ? DYN_EARLY_CONFIDENCE : DYN_MIN_CONFIDENCE)
              : null;
          if (p && (seg || p.label)) setDynLast({ label: p.label, best: p.best, confidence: p.confidence, key: now });
          if (p?.label) {
            if (early) segmenter.current.reset();
            auto.reader.discard();
            onDynamic(p.label, p.confidence);
          } else if (seg) {
            // nothing was read on the device: ask the AI for a guess about this movement
            auto.reader.flush();
          }
        }
        setSegmenting(segmenter.current.active);
      }
      const isl = m === "isl" ? islRef.current : null;
      if (what === "words") {
        // handshapes passed through while signing a word are not letters
      } else if (isl) {
        // held letters only: a moving hand is a transition, not a letter
        const floor = Math.max(th, ISL_MIN_CONFIDENCE);
        stabiliser.current.setThreshold(floor);
        if (r.hands.length) {
          const moving = speed > ISL_MAX_MOTION || now - mo.movingAt < SETTLE_AFTER_MOTION_MS;
          pred = moving ? { label: null, best: MOVING, confidence: 0, ranking: [] } : classifyIsl(isl, r.hands, r.aspect, floor);
        }
      } else if (hand) {
        stabiliser.current.setThreshold(th);
        // smooth landmark jitter; restart the filter when the tracked hand changes
        const sm = smoothers.current;
        if (sm.handedness !== hand.handedness) {
          sm.image.reset();
          sm.world.reset();
          sm.handedness = hand.handedness;
        }
        const t = performance.now();
        const landmarks = sm.image.filter(hand.landmarks, t);
        const world = hand.world ? sm.world.filter(hand.world, t) : undefined;
        pred = classify(landmarks, world, hand.handedness === "Left");
      }
      const hp = handPresent.current;
      hp.streak = Boolean(hand) === hp.on ? 0 : hp.streak + 1;
      if (hp.streak >= 4) {
        hp.on = !hp.on;
        hp.streak = 0;
        if (settings.current.autoSpeak) cue(hp.on ? "hand-on" : "hand-off");
      }
      setLive(pred);
      const s: StableState = what === "words" ? { kind: hand ? "settling" : "no-hand" } : stabiliser.current.push(pred);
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
      // end the fingerspelled word after a pause with no hand, and say it whole
      const sp = spell.current;
      if (r.hands.length) sp.noHandSince = null;
      else {
        const now = performance.now();
        sp.noHandSince ??= now;
        if (sp.word && now - sp.noHandSince > WORD_GAP_MS) {
          if (settings.current.autoSpeak && sp.word.length > 1) speak(sp.word, { queue: true });
          sp.word = "";
          sp.kind = null;
        }
      }
    },
    [onRecognised, onDynamic, auto.reader, saveTaught, showTeaching],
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
        setAiResult(r.text ? null : r);
        applyAiResult(r);
      })
      .catch((e: Error) => setAiError(e.message));
  };

  /** The user picked one of the AI's alternative readings: replace the last AI entry. */
  const chooseAlternative = (alt: string) => {
    if (!aiResult) return;
    setTranscript((t) => (aiResult.text && t.at(-1) === aiResult.text ? [...t.slice(0, -1), alt] : [...t, alt]));
    setAiResult({ ...aiResult, text: alt, alternatives: aiResult.alternatives.filter((a) => a !== alt) });
    api.logEvent({ event_type: "recognition", predicted_label: aiResult.gloss || aiResult.text, confidence: aiResult.confidence, corrected_label: alt, classifier: "gemini" }).catch(() => {});
    toast(`Changed to “${alt}”`);
  };

  /** The user confirmed one reading of a low-confidence AI result: write it down. */
  const acceptUnsure = useCallback(
    (text: string) => {
      if (!aiUnsure) return;
      setTranscript((t) => [...t, text]);
      setAiResult({ ...aiUnsure, text });
      setAiUnsure(null);
      if (settings.current.autoSpeak) speak(text, { queue: true });
      api.logEvent({ event_type: "recognition", predicted_label: aiUnsure.gloss || aiUnsure.text, confidence: aiUnsure.confidence, corrected_label: text, classifier: "gemini" }).catch(() => {});
    },
    [aiUnsure],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcript.join(" "));
      toast("Recognised text copied");
    } catch {
      toast("Copy is not available in this browser", "bad");
    }
  };

  const toggleAudio = useCallback(() => {
    const on = !settings.current.autoSpeak;
    setAudioSettings({ enabled: on });
    if (on) speak("Audio mode on. Each recognised sign will be read aloud. Press T to hear all text, R to repeat the last sign, A to turn audio off.");
    else {
      stopSpeaking();
      speak("Audio mode off.");
    }
  }, []);

  // Announce camera state changes in audio mode, so the page can be used without seeing it.
  const lastCam = useRef<CameraStatus>("idle");
  useEffect(() => {
    if (cam === lastCam.current) return;
    lastCam.current = cam;
    if (!audio.enabled) return;
    if (cam === "loading-model") speak("Loading the hand model.");
    else if (cam === "running") speak("Camera on. Show your hand to the camera.");
    else if (cam === "denied") {
      cue("error");
      speak("Camera permission was denied.");
    } else if (cam === "no-camera" || cam === "in-use" || cam === "unsupported" || cam === "error") {
      cue("error");
      speak("The camera is not available.");
    }
  }, [cam, audio.enabled]);

  // Keyboard shortcuts (ignored while typing in a field): A audio, T read all, R repeat last, C clear.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const k = e.key.toLowerCase();
      const words = transcriptRef.current;
      if (k === "a") toggleAudio();
      else if (k === "t") speak(words.length ? words.join(", ") : "No signs recognised yet.");
      else if (k === "r") speak(words.at(-1) ?? "No signs recognised yet.");
      else if (k === "c" && words.length) {
        setTranscript([]);
        spell.current = { word: "", kind: null, noHandSince: null };
        speak("Text cleared.");
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleAudio]);

  const clearAll = () => {
    setTranscript([]);
    spell.current = { word: "", kind: null, noHandSince: null };
    setAiUnsure(null);
    stabiliser.current.reset();
    segmenter.current.reset();
    setDynLast(null);
    lastShown.current = null;
    toast("Result cleared", "info");
  };

  const classOptions = mode === "isl" ? ISL_CLASSES.map((c) => ({ id: c, label: islLabel(c) })) : GESTURE_CLASSES;
  const dynOptions = (dynModel?.classes ?? []).filter((c) => c !== DYN_NONE).map((c) => ({ id: c, label: dynModel?.labels[c] ?? c }));
  const wordOptions = [...taught.map((t) => ({ id: taughtId(t.word), label: t.word })), ...dynOptions];
  const changeReading = (next: Reading) => {
    teachRef.current = null;
    showTeaching();
    setReading(next);
    stabiliser.current.reset();
    segmenter.current.reset();
    auto.reader.discard();
    setSegmenting(false);
    setAiUnsure(null);
    setLive(null);
    setState({ kind: "no-hand" });
    lastShown.current = null;
    spell.current = { word: "", kind: null, noHandSince: null };
  };
  const correctionOptions = recent[0]?.dynamic ? wordOptions : classOptions;
  const view = describe(cam, state, threshold);
  const ViewIcon = view.icon;
  const stage = stageOf({
    cam,
    reading,
    model: reading === "words" ? (dynModel ? true : dynError ? false : null) : mode !== "isl" || islModel ? true : null,
    hands,
    handsMissing,
    state: state.kind,
    moving: state.kind === "not-recognised" && state.closest === MOVING,
    segmenting,
    outcome: dynLast && dynLast.key !== oldOutcome ? (dynLast.label ? "read" : "not-read") : null,
    aiReading: auto.state === "reading" || capture.phase === "thinking",
  });
  const highlight = stage === "recognised" ? "ok" : stage === "unsure" ? "warn" : stage === "ready" || stage === "recognising" ? "active" : null;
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
          <span className="rounded-full bg-black/60 px-3 py-1 text-sm font-semibold text-white">Bring your hands into the frame</span>
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-12">
      <Suspense fallback={null}>
        <ReadingFromLink onLetters={() => changeReading("letters")} />
      </Suspense>
      <div className="grid gap-6 xl:grid-cols-12 xl:grid-rows-[auto_1fr] xl:gap-y-4">
        <div className="min-w-0 space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              label="What are you signing?"
              value={reading}
              onChange={changeReading}
              options={[
                { value: "words", label: "Words" },
                { value: "letters", label: "Letters and numbers" },
              ]}
            />
            <p className="text-sm text-ink-3">{reading === "words" ? "Make one sign, then pause or drop your hands." : "Hold each letter or number still."}</p>
          </div>
          <CameraPanel
            onFrame={onFrame}
            onStatus={setCam}
            onHands={setHands}
            scanning={(stage === "detecting" || stage === "recognising") && capture.phase === "idle"}
            highlight={highlight}
            videoRef={videoRef}
            subtitle={subtitle}
            overlay={capture.phase !== "idle" ? <CaptureOverlay phase={capture.phase} count={capture.count} frame={capture.frame} /> : guide}
          />
          <StageStatus
            stage={stage}
            reading={reading}
            detail={stage === "recognised" ? `Read as “${reading === "words" ? (dynLast?.label ? (LABEL[dynLast.label] ?? dynLast.label) : "") : view.title}” and written to your text.` : undefined}
          />
        </div>

        <div className="min-w-0 space-y-6 xl:col-span-5 xl:col-start-8 xl:row-span-2 xl:row-start-1">
          <Panel aria-labelledby="transcript-h" className="p-5 sm:p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink" id="transcript-h">
                Recognised text
              </h2>
              <p aria-labelledby="transcript-h" className="mt-2 min-h-[7.5rem] rounded-2xl bg-primary-soft px-5 py-4 font-display text-[1.7rem] leading-snug font-semibold text-ink">
                {transcript.length ? (
                  transcript.map((w, i) => (
                    <span key={i} className="animate-fade">
                      {i > 0 && <span className="text-ink-3"> · </span>}
                      {w}
                    </span>
                  ))
                ) : (
                  <span className="font-sans text-base font-normal text-ink-3">Start the camera and sign. Your words appear here.</span>
                )}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" icon={Volume2} aria-keyshortcuts="T" disabled={!speechOk || transcript.length === 0} onClick={() => speak(transcript.join(", "))}>
                  Speak
                </Button>
                <Button size="sm" icon={Copy} disabled={transcript.length === 0} onClick={copy}>
                  Copy
                </Button>
                <Button size="sm" variant="ghost" icon={Eraser} disabled={transcript.length === 0} onClick={clearAll}>
                  Clear result
                </Button>
              </div>
              {!speechOk && <p className="mt-2 text-xs text-ink-3">Speech output is not available in this browser.</p>}
            </div>
          </Panel>

          <Panel aria-label="Latest reading" className="p-5 sm:p-6">
            {reading === "letters" && (
            <>
            <div className="flex items-center justify-between gap-3">
              <h2 id="result-h" className="text-sm font-semibold text-ink-3">
                Letters and numbers <span className="font-normal">· {mode === "isl" ? "ISL A–Z, 1–9" : mode === "rules" ? "handshapes" : "kNN"}</span>
              </h2>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${chipTone[view.tone]}`}>
                <ViewIcon aria-hidden="true" size={14} className={view.spin ? "animate-spin motion-reduce:animate-none" : ""} />
                {view.chip}
              </span>
            </div>

            {/* fixed height so the panel does not jump as states change */}
            <div aria-live="polite" aria-atomic="true" className="mt-4 flex min-h-[7.5rem] items-center gap-4">
              {state.kind === "recognised" && cam === "running" ? (
                <>
                  <span className="flex size-[84px] shrink-0 items-center justify-center rounded-2xl bg-ok-soft">
                    <SignGlyph id={state.label} size={68} />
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
              {cam === "running" && live ? (
                <ConfidenceMeter value={live.confidence} threshold={threshold} tone={state.kind === "recognised" ? "ok" : state.kind === "not-recognised" ? "warn" : "neutral"} />
              ) : (
                <p className="text-sm text-ink-3">Confidence appears here while a hand is visible.</p>
              )}
            </div>

            </>
            )}

            {reading === "words" && (
            <>
            <div aria-live="polite">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-ink-3">
                  Moving signs <span className="font-normal">· on device, {dynModel ? `${dynOptions.length} ISL signs` : "not loaded"}</span>
                </h3>
                <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${chipTone[!dynModel ? (dynError ? "bad" : "neutral") : cam !== "running" ? "neutral" : segmenting ? "primary" : "ok"]}`}>
                  {!dynModel ? (dynError ? "Unavailable" : "Loading") : cam !== "running" ? "Waiting for camera" : segmenting ? "Watching…" : "Ready"}
                </span>
              </div>
              {dynLast && cam === "running" ? (
                dynLast.label ? (
                  <div key={dynLast.key} className="mt-2 animate-enter">
                    <p className="font-display text-[2.5rem] font-semibold leading-tight text-ink">{LABEL[dynLast.label] ?? dynLast.label}</p>
                    <p className="mb-4 mt-1 text-sm text-ink-3">Read on this device when your hands rested</p>
                    <ConfidenceMeter value={dynLast.confidence} threshold={DYN_MIN_CONFIDENCE} tone="ok" />
                  </div>
                ) : (
                  <p key={dynLast.key} className="mt-2 text-sm text-ink-3 animate-fade">
                    {dynLast.best === DYN_NONE
                      ? "That movement did not look like one of the supported moving signs."
                      : `Not sure: closest was ${LABEL[dynLast.best] ?? dynLast.best} at ${Math.round(dynLast.confidence * 100)}%, so nothing was written.`}
                  </p>
                )
              ) : (
                <p className="mt-2 text-sm text-ink-3">
                  {dynError ? `Moving-sign model unavailable: ${dynError}` : "Sign one of the moving signs listed below, then rest or drop your hands. It is read on this device, without internet."}
                </p>
              )}
            </div>

            <div className="mt-5 border-t border-line pt-4" aria-live="polite">
              <div className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink-3">
                  <Sparkles aria-hidden="true" size={15} className="text-primary" />
                  Gemini AI <span className="font-normal">· guesses, {aiSettings.language}</span>
                </h3>
                <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${chipTone[!aiReady ? "neutral" : aiError ? "bad" : auto.state === "reading" || auto.state === "recording" ? "primary" : autoActive ? "ok" : "neutral"]}`}>
                  {!aiReady ? "Not configured" : aiError ? "Unavailable" : !autoActive ? (cam === "running" ? "Off" : "Waiting for camera") : auto.state === "recording" ? "Watching…" : auto.state === "reading" ? "Reading…" : "Ready"}
                </span>
              </div>
              {aiShown ? (
                <div key={aiResult.text} className="mt-2 animate-enter">
                  <p className="font-display text-3xl font-semibold leading-tight text-ink">{aiResult.text}</p>
                  <p className="mt-1 text-sm text-ink-3">
                    <span className="font-mono">{aiResult.gloss}</span> · chosen by you
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-sm text-ink-3">
                  {!aiReady
                    ? "Add a Gemini API key on the server to read signs with movement and whole words."
                    : aiError
                      ? `${aiError} On-device results are still written.`
                      : "Suggests a word when this device cannot read a sign. Tap a suggestion to write it."}
                </p>
              )}
            </div>

            </>
            )}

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
                    {correctionOptions.filter((g) => g.id !== latest.label).map((g) => (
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
                    {classOptions.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                    {dynOptions.length > 0 && (
                      <optgroup label="Moving signs">
                        {dynOptions.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <Button size="sm" onClick={reportMissed} disabled={!missedLabel}>
                    Save
                  </Button>
                </div>
              </div>
            )}

          </Panel>

          <details className="group card">
            <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-5 text-sm font-semibold text-ink">
              Recognition settings
              <span className="text-xs font-normal text-ink-3">
                {mode === "isl" ? "ISL A–Z, 1–9" : mode === "rules" ? "Handshape rules" : "Trained kNN"} · {Math.round(threshold * 100)}%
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
                    { value: "isl", label: "ISL A–Z, 1–9", disabled: !islModel },
                    { value: "rules", label: "Handshape rules" },
                    { value: "knn", label: "Trained (kNN)", disabled: !knnReady },
                  ]}
                />
                {mode === "isl" && islModel && (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-3">
                    Neural network trained on {Object.keys(islModel.perClassRecall ?? {}).length || islModel.classes.length} ISL classes from about 60,000 hand samples. Held-out accuracy {(islModel.validationAccuracy * 100).toFixed(1)}%. Runs on this device.
                  </p>
                )}
                {islError && <p className="mt-1.5 text-xs text-bad">ISL model unavailable: {islError}</p>}
                {dynModel && (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-3">
                    Moving signs: a second network trained on {dynOptions.length} ISL signs from two public datasets (IDSLD and INCLUDE).
                    {dynModel.leaveOneSignerOutAccuracy !== undefined && ` Accuracy on a signer it was not trained on: ${(dynModel.leaveOneSignerOutAccuracy * 100).toFixed(0)}%.`} Used when Words is selected.
                  </p>
                )}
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
                <p className="text-xs text-ink-3">For letters and numbers. Below this, or when two signs score too closely, the result is “Not recognised”.</p>
              </div>
              <fieldset className="space-y-3" disabled={!speechOk}>
                <legend className="mb-1 text-sm font-semibold text-ink">Audio</legend>
                <label className="flex items-center gap-2.5 text-sm text-ink">
                  <input type="checkbox" checked={audio.enabled} onChange={toggleAudio} className="size-4 accent-[var(--primary)]" />
                  Read each recognised sign aloud (audio mode)
                </label>
                <label className="flex items-center gap-2.5 text-sm text-ink">
                  <input type="checkbox" checked={audio.cues} onChange={(e) => setAudioSettings({ cues: e.target.checked })} className="size-4 accent-[var(--primary)]" />
                  Play tones when a hand appears, leaves or a sign is recognised
                </label>
                <div>
                  <label htmlFor="sb-rate" className="flex justify-between text-sm text-ink">
                    Speaking speed <span className="font-mono">{audio.rate.toFixed(1)}×</span>
                  </label>
                  <input
                    id="sb-rate"
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.1}
                    value={audio.rate}
                    onChange={(e) => setAudioSettings({ rate: Number(e.target.value) })}
                    onPointerUp={() => speak("This is the speaking speed.")}
                    onKeyUp={() => speak("This is the speaking speed.")}
                    className="mt-2 w-full"
                  />
                </div>
              </fieldset>
            </div>
          </details>
        </div>

        <div className="min-w-0 space-y-4 xl:col-span-7">
          {reading === "words" && (
            <TeachSign
              signs={taught}
              teaching={teaching}
              cameraOn={cam === "running" && Boolean(dynModel)}
              onStart={(word) => {
                teachRef.current = { word, takes: [] };
                segmenter.current.reset();
                setAiUnsure(null);
                showTeaching();
              }}
              onUndo={() => {
                teachRef.current?.takes.pop();
                showTeaching();
              }}
              onSave={saveTaught}
              onCancel={() => {
                teachRef.current = null;
                showTeaching();
              }}
              onRemove={(word) => taughtStore.set(taughtStore.get().filter((s) => s.word !== word))}
            />
          )}
          <ul className="grid gap-3 text-sm text-ink-2 sm:grid-cols-3" aria-label="Positioning tips">
            {(
              [
                [Ruler, "Sit an arm’s length away, with both hands in view"],
                [Hand, "Turn your palm to the camera, fingers up"],
                [Lightbulb, "Use even light and a plain background"],
              ] as const
            ).map(([I, tip]) => (
              <li key={tip} className="flex items-center gap-2.5 leading-snug">
                <I aria-hidden="true" size={20} className="shrink-0 text-primary" />
                {tip}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 card px-4 py-3">
            <button
              type="button"
              onClick={toggleAudio}
              disabled={!speechOk}
              aria-pressed={audio.enabled}
              aria-keyshortcuts="A"
              className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors disabled:opacity-50 ${audio.enabled ? "bg-primary text-on-primary" : "border border-line-strong bg-surface text-ink hover:border-primary hover:text-primary"}`}
            >
              {audio.enabled ? <Ear aria-hidden="true" size={18} /> : <VolumeX aria-hidden="true" size={18} />}
              Audio mode {audio.enabled ? "on" : "off"}
            </button>
            <p className="text-sm text-ink-3">
              {speechOk
                ? audio.enabled
                  ? "Every recognised sign is read aloud, with tones when a hand appears or leaves."
                  : "For blind or low-vision users: hear each recognised sign spoken aloud."
                : "Speech output is not available in this browser."}{" "}
              <span className="whitespace-nowrap">
                Keys: <kbd className="font-mono">A</kbd> audio · <kbd className="font-mono">T</kbd> read all · <kbd className="font-mono">R</kbd> repeat · <kbd className="font-mono">C</kbd> clear
              </span>
            </p>
          </div>
          <AiBar what="short bursts of still camera frames, cropped to your hands and face, each time you sign" />
          {aiReady && (
            <Panel aria-labelledby="ai-read-h" className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="ai-read-h" className="flex items-center gap-2 font-semibold text-ink">
                    <Sparkles aria-hidden="true" size={18} className="text-primary" />
                    AI guesses for other signs
                  </h2>
                  <p className="mt-0.5 text-sm text-ink-3">When this device cannot read a sign, AI suggests what it might be. It is often wrong for {aiSettings.language}, so nothing is written until you tap the right word.</p>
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
              {aiUnsure && !capture.busy && (
                <div className="mt-4 rounded-[var(--radius)] border border-warn/40 bg-warn-soft p-3.5 animate-fade" aria-live="polite">
                  <p className="text-sm font-semibold text-warn">AI guess, not written yet. Was it:</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[aiUnsure.text, ...aiUnsure.alternatives].filter((a, i, all) => a && all.indexOf(a) === i).map((a) => (
                      <button key={a} type="button" onClick={() => acceptUnsure(a)} className="min-h-10 rounded-full border border-line-strong bg-surface px-3 text-sm font-semibold text-ink-2 hover:border-primary hover:text-primary">
                        {a}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-ink-3">Or sign it again, a little slower, with your hand fully in view.</p>
                </div>
              )}
              {aiResult && !capture.busy && (
                <div className="mt-4 rounded-[var(--radius)] bg-subtle p-3.5 animate-fade" aria-live="polite">
                  {aiResult.text ? (
                    <>
                      <p className="font-display text-3xl font-semibold text-ink">{aiResult.text}</p>
                      <p className="mt-1 text-sm text-ink-3">
                        <span className="font-mono">{aiResult.gloss}</span> · chosen by you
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
      </div>

      <div className="grid gap-10 lg:grid-cols-12">
        <section aria-labelledby="recent-h" className="lg:col-span-7">
          <div className="flex items-baseline justify-between">
            <h2 id="recent-h" className="text-xl font-semibold text-ink">
              This session
            </h2>
            <Link href="/history" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
              Full history
            </Link>
          </div>
          {recent.length === 0 ? (
            <EmptyState className="mt-3" hand="two" title="Nothing read yet">
              Signs read in this session appear here, so you can confirm or correct them.
            </EmptyState>
          ) : (
            <ol className="mt-3 divide-y divide-line card">
              {recent.map((e) => (
                <li key={e.key} className="flex items-center gap-3 px-4 py-3 animate-fade">
                  <SignGlyph id={e.label} size={32} />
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
          {dynOptions.length > 0 && (
            <>
              <h2 className="text-xl font-semibold text-ink">Moving signs you can try</h2>
              <p className="mt-1 text-sm text-ink-3">Read on this device when you finish the movement and rest or drop your hands. One sign at a time.</p>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {dynOptions.map((g) => {
                  const on = cam === "running" && dynLast?.label === g.id;
                  return (
                    <li key={g.id} className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${on ? "border-ok bg-ok-soft text-ok" : "border-line bg-surface text-ink"}`}>
                      {g.label}
                    </li>
                  );
                })}
              </ul>
              <div className="mb-8" />
            </>
          )}
          <h2 id="supported-h" className="text-xl font-semibold text-ink">
            {mode === "isl" ? "Letters and numbers" : "Supported handshapes"}
          </h2>
          {mode === "isl" ? (
            <>
              <p className="mt-1 text-sm text-ink-3">The ISL alphabet A–Z and numbers 1–9. Letters you sign in a row join into a word; drop your hands for a moment to start the next word.</p>
              <ul className="mt-3 grid grid-cols-7 gap-1.5">
                {ISL_CLASSES.map((c) => {
                  const on = cam === "running" && state.kind === "recognised" && state.label === c;
                  return (
                    <li key={c} aria-label={islLabel(c)} className={`flex h-10 items-center justify-center rounded-[var(--radius)] border font-display text-lg font-semibold transition-colors ${on ? "border-ok bg-ok-soft text-ok" : "border-line bg-surface text-ink"}`}>
                      {c}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
          <>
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
          </>
          )}
          <div className="mt-5">
            <Notice title={dynOptions.length ? "A small vocabulary" : mode === "isl" ? "Static signs only" : "Isolated handshapes, not ISL sentences"}>
              {dynOptions.length
                ? `On this device: ${mode === "isl" ? "the ISL alphabet and numbers (held still) and " : ""}${dynOptions.length} moving signs, one at a time. For other signs AI can only guess. Continuous signing and facial grammar are not understood.`
                : mode === "isl"
                  ? "The on-device model reads still handshapes (letters and numbers). For signs with movement, and whole words, AI can only guess. It does not understand facial grammar."
                  : "The recogniser matches single static handshapes under tested conditions. It does not understand movement, facial grammar or continuous signing."}
            </Notice>
          </div>
        </section>
      </div>
    </div>
  );
}
