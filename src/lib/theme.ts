"use client";

import { useSyncExternalStore } from "react";

// Light, dark, or follow the device. Remembered in this browser only.

export type Theme = "system" | "light" | "dark";
const KEY = "signbridge.theme";
const EVENT = "signbridge-theme";

let memory: Theme | null = null; // used when storage is unavailable

function read(): Theme {
  if (memory) return memory;
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

function apply() {
  const t = read();
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function setTheme(t: Theme) {
  try {
    localStorage.setItem(KEY, t);
    memory = null;
  } catch {
    memory = t;
  }
  apply();
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    apply();
    cb();
  };
  mq.addEventListener("change", onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, cb);
  return () => {
    mq.removeEventListener("change", onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, cb);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => "system" as Theme);
}
