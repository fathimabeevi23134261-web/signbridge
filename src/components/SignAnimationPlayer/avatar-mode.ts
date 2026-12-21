"use client";

import { useSyncExternalStore } from "react";

// Which signer the player shows: the 3D avatar (default where WebGL works) or
// the 2D drawing. Remembered in this browser only.

export type AvatarMode = "3d" | "2d";
const KEY = "signbridge.avatar";
const EVENT = "signbridge-avatar-mode";
let webgl: boolean | null = null;

function hasWebgl() {
  if (webgl === null) {
    try {
      const c = document.createElement("canvas");
      webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

let memory: AvatarMode | null = null; // used when storage is unavailable

function snapshot(): AvatarMode {
  if (!hasWebgl()) return "2d";
  if (memory) return memory;
  try {
    return localStorage.getItem(KEY) === "2d" ? "2d" : "3d";
  } catch {
    return "3d";
  }
}

export function useAvatarMode(): [AvatarMode, (m: AvatarMode) => void, boolean] {
  const mode = useSyncExternalStore(subscribe, snapshot, () => "2d" as AvatarMode);
  const supported = useSyncExternalStore(subscribe, hasWebgl, () => true);
  const set = (m: AvatarMode) => {
    try {
      localStorage.setItem(KEY, m);
      memory = null;
    } catch {
      memory = m; // private mode: keep for this page only
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [mode, set, supported];
}
