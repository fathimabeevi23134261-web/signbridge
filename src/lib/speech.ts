"use client";

import { useSyncExternalStore } from "react";

// Optional speech output via the browser's built-in speechSynthesis.
// Voices come from the operating system; some browsers may use network
// voices — the README explains how to verify this on the demo machine.

const noop = () => () => {};

export function useSpeechSupported() {
  return useSyncExternalStore(
    noop,
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false,
  );
}

export function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  // Prefer a local (on-device) voice when the browser tells us which ones are local.
  const local = window.speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith("en"));
  if (local) u.voice = local;
  u.rate = 0.95;
  window.speechSynthesis.speak(u);
}
