"use client";

import { useSyncExternalStore } from "react";

// Speech output via the browser's built-in speechSynthesis, plus short tone
// cues (Web Audio) for blind and low-vision users. Voices come from the
// operating system; some browsers may use network voices — the README
// explains how to verify this on the demo machine.

const noop = () => () => {};

export function useSpeechSupported() {
  return useSyncExternalStore(
    noop,
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false,
  );
}

// ---- Audio mode settings (persisted) --------------------------------------------

export interface AudioSettings {
  /** Read every recognised sign aloud and announce status changes. */
  enabled: boolean;
  /** Speech rate, 0.6 (slow) to 1.6 (fast). */
  rate: number;
  /** Short tones when a hand appears/disappears and when a sign is recognised. */
  cues: boolean;
}

const KEY = "signbridge.audio";
const DEFAULTS: AudioSettings = { enabled: false, rate: 1, cues: true };
let current: AudioSettings = DEFAULTS;
let loaded = false;
const listeners = new Set<() => void>();

function load(): AudioSettings {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<AudioSettings> | null;
      if (raw) current = { ...DEFAULTS, ...raw, rate: Math.min(1.6, Math.max(0.6, Number(raw.rate) || 1)) };
    } catch {
      /* ignore corrupt settings */
    }
  }
  return current;
}

export function getAudioSettings(): AudioSettings {
  return load();
}

export function setAudioSettings(patch: Partial<AudioSettings>) {
  current = { ...load(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* private mode: keep in memory */
  }
  listeners.forEach((l) => l());
}

export function useAudioSettings(): AudioSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    load,
    () => DEFAULTS,
  );
}

// ---- Speech -------------------------------------------------------------------

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  // Prefer a local (on-device) English voice when the browser tells us which ones are local.
  return voices.find((v) => v.localService && v.lang.startsWith("en")) ?? voices.find((v) => v.lang.startsWith("en"));
}

/**
 * Speaks text. By default it interrupts whatever is being said; pass
 * `{ queue: true }` to wait for it instead (so consecutive signs are all heard).
 */
export function speak(text: string, opts: { queue?: boolean; rate?: number } = {}) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
  const synth = window.speechSynthesis;
  if (!opts.queue) synth.cancel();
  // Chrome can get stuck "paused" after the tab was in the background
  if (synth.paused) synth.resume();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice();
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? "en";
  u.rate = opts.rate ?? load().rate;
  synth.speak(u);
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

// ---- Tone cues ------------------------------------------------------------------

export type Cue = "hand-on" | "hand-off" | "recognised" | "unsure" | "error";

const CUE_NOTES: Record<Cue, [number, number][]> = {
  // [frequency Hz, duration ms] played in sequence
  "hand-on": [[660, 70]],
  "hand-off": [[440, 70]],
  recognised: [
    [660, 80],
    [990, 120],
  ],
  unsure: [
    [520, 90],
    [470, 120],
  ],
  error: [
    [300, 160],
    [220, 200],
  ],
};

let audioCtx: AudioContext | null = null;

/** Plays a short, quiet tone pattern. No-op when tones are off or unsupported. */
export function cue(kind: Cue) {
  if (typeof window === "undefined" || !load().cues) return;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    audioCtx ??= new Ctx();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    let t = audioCtx.currentTime + 0.01;
    for (const [freq, ms] of CUE_NOTES[kind]) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const d = ms / 1000;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + d);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + d + 0.02);
      t += d + 0.03;
    }
  } catch {
    /* audio blocked until a user gesture: ignore */
  }
}
