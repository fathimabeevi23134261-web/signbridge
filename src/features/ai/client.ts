"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { cropFor, encodeCrop, type Box } from "./framing";
import type { AiCoaching, AiRecognition, AiStatus, AiTextToSign, AiTranscription, LearnedSign } from "./types";

// Browser side of the Gemini features: settings, API calls, frame capture.

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const ai = {
  transcribe: (audio: string) => post<AiTranscription>("/api/ai/transcribe", { audio }),
  textToSign: (text: string, language: string) => post<AiTextToSign>("/api/ai/text-to-sign", { text, language }),
  recognise: (frames: string[], language: string, context = "", hints = "") => post<AiRecognition>("/api/ai/recognise", { frames, language, context, hints }),
  coach: (frames: string[], language: string, target: { gloss: string; label: string; description: string }, localCheck = "") =>
    post<AiCoaching>("/api/ai/coach", { frames, language, target, localCheck }),
  learned: async (language?: string) => {
    const res = await fetch(`/api/ai/learned${language ? `?language=${encodeURIComponent(language)}` : ""}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return ((await res.json()) as { signs: LearnedSign[] }).signs;
  },
  forget: async (language: string, gloss: string) => {
    const res = await fetch(`/api/ai/learned?language=${encodeURIComponent(language)}&gloss=${encodeURIComponent(gloss)}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
  },
};

// ---- Server status -------------------------------------------------------------

let statusPromise: Promise<AiStatus> | null = null;
export function useAiStatus(): AiStatus | null {
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    statusPromise ??= fetch("/api/ai/status", { cache: "no-store" })
      .then((r) => r.json() as Promise<AiStatus>)
      .catch(() => ({ enabled: false, model: "", languages: { ISL: "Indian Sign Language (ISL)" } }));
    let live = true;
    statusPromise.then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, []);
  return status;
}

// ---- User settings (localStorage) ------------------------------------------------

export interface AiSettings {
  /** Use Gemini when the server has a key. */
  enabled: boolean;
  /** Sign language used for AI text-to-sign, recognition and coaching. */
  language: string;
}
const KEY = "signbridge.ai";
const DEFAULTS: AiSettings = { enabled: true, language: "ISL" };
const listeners = new Set<() => void>();
let cache: AiSettings | null = null;
let raw: string | null = null;

function read(): AiSettings {
  const now = localStorage.getItem(KEY);
  if (cache && now === raw) return cache;
  raw = now;
  try {
    cache = { ...DEFAULTS, ...(now ? (JSON.parse(now) as Partial<AiSettings>) : {}) };
  } catch {
    cache = DEFAULTS;
  }
  return cache;
}

export function setAiSettings(patch: Partial<AiSettings>) {
  localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAiSettings(): AiSettings {
  return useSyncExternalStore(subscribe, read, () => DEFAULTS);
}

/** True when the user wants AI and the server can provide it. */
export function useAiReady(): { ready: boolean; status: AiStatus | null; settings: AiSettings } {
  const status = useAiStatus();
  const settings = useAiSettings();
  return { ready: Boolean(status?.enabled && settings.enabled), status, settings };
}

// ---- Frame capture --------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Grabs `count` frames from a playing <video>, `intervalMs` apart, JPEG-encoded.
 * With `getBox` (recent hand position) each frame is cropped to the signer.
 * Returns base64 strings (no data: prefix).
 */
export async function captureFrames(video: HTMLVideoElement, count = 8, intervalMs = 300, width = 448, onFrame?: (i: number) => void, getBox?: () => Box | null): Promise<string[]> {
  if (!video.videoWidth) throw new Error("The camera is not running.");
  if (getBox) {
    const frames: string[] = [];
    for (let i = 0; i < count; i++) {
      frames.push(encodeCrop(video, cropFor(getBox(), video.videoWidth, video.videoHeight)));
      onFrame?.(i);
      if (i < count - 1) await sleep(intervalMs);
    }
    return frames;
  }
  const scale = Math.min(1, width / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot capture frames.");
  const frames: string[] = [];
  for (let i = 0; i < count; i++) {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push(canvas.toDataURL("image/jpeg", 0.72).split(",")[1]);
    onFrame?.(i);
    if (i < count - 1) await sleep(intervalMs);
  }
  return frames;
}
