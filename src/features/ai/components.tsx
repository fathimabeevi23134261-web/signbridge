"use client";

import { useState } from "react";
import { LoaderCircle, Mic, Sparkles, Square } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { ai, setAiSettings, useAiReady } from "./client";
import { MAX_SECONDS, useVoiceRecorder } from "./recorder";

/** AI on/off switch and sign-language picker, shared by every AI feature. */
export function AiBar({ what }: { what: string }) {
  const { status, settings } = useAiReady();
  if (status && !status.enabled) {
    return (
      <p className="flex items-center gap-2 rounded-[var(--radius)] border border-line bg-surface px-3 py-2 text-sm text-ink-3">
        <Sparkles aria-hidden="true" size={16} />
        AI assist is off: the server has no Gemini key (set GEMINI_API_KEY in .env.local).
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius)] border border-line bg-surface px-3 py-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
        <span className="relative inline-flex">
          <input type="checkbox" role="switch" checked={settings.enabled} onChange={(e) => setAiSettings({ enabled: e.target.checked })} className="peer sr-only" />
          <span aria-hidden="true" className="h-6 w-10 rounded-full bg-line-strong transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/60" />
          <span aria-hidden="true" className="absolute left-0.5 top-0.5 size-5 rounded-full bg-ink transition-transform peer-checked:translate-x-4" />
        </span>
        <Sparkles aria-hidden="true" size={16} className="text-primary" />
        AI assist
      </label>
      <label className="flex min-w-0 basis-full items-center gap-2 text-sm text-ink-2 sm:basis-auto">
        <span className="sr-only sm:not-sr-only">Sign language</span>
        <select
          value={settings.language}
          disabled={!settings.enabled}
          onChange={(e) => setAiSettings({ language: e.target.value })}
          className="h-11 w-full min-w-0 rounded-[var(--radius)] sm:h-10 sm:w-auto sm:max-w-[16rem] border border-line-strong bg-canvas px-2.5 text-sm font-semibold text-ink disabled:opacity-50"
        >
          {Object.entries(status?.languages ?? { ISL: "Indian Sign Language (ISL)" }).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <p className="w-full text-xs leading-relaxed text-ink-3">
        {settings.enabled ? `When you use it, ${what} is sent to Google Gemini. AI answers can be wrong.` : "AI is off. Only the on-device features run."}
      </p>
    </div>
  );
}

/** Push to talk: records up to 30 s, then returns Gemini's transcription. */
export function MicButton({ onText, className = "" }: { onText: (text: string) => void; className?: string }) {
  const { ready } = useAiReady();
  const [busy, setBusy] = useState(false);
  const rec = useVoiceRecorder(async (wav) => {
    setBusy(true);
    try {
      const out = await ai.transcribe(wav);
      if (out.text.trim()) onText(out.text.trim());
      else toast("No speech heard. Try again closer to the microphone.", "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Transcription failed", "bad");
    } finally {
      setBusy(false);
    }
  });

  if (!ready) return null;
  const recording = rec.state === "recording";
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <button
        type="button"
        onClick={recording ? rec.stop : rec.start}
        disabled={busy}
        aria-pressed={recording}
        aria-label={recording ? "Stop recording and transcribe" : "Speak instead of typing"}
        className={`relative inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full px-4 font-semibold transition-colors disabled:opacity-60 ${
          recording ? "bg-bad text-on-primary" : "bg-primary-soft text-primary hover:bg-primary/25"
        }`}
      >
        {recording && <span aria-hidden="true" className="absolute inset-0 rounded-full ring-4 ring-bad/40 motion-safe:animate-pulse" style={{ opacity: 0.4 + rec.level }} />}
        {busy ? <LoaderCircle aria-hidden="true" size={20} className="animate-spin" /> : recording ? <Square aria-hidden="true" size={18} fill="currentColor" /> : <Mic aria-hidden="true" size={20} />}
        <span>{busy ? "Transcribing…" : recording ? `Stop · ${Math.floor(rec.seconds)}s` : "Speak"}</span>
      </button>
      <span role="status" className="text-xs text-ink-3">
        {rec.state === "denied" ? "Microphone blocked. Allow it in the browser settings." : rec.state === "unsupported" ? "Recording is not supported here." : rec.state === "error" ? "Microphone error." : recording ? `Max ${MAX_SECONDS}s` : ""}
      </span>
    </div>
  );
}
