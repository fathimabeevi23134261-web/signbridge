"use client";

import { useSyncExternalStore } from "react";

// Whether the side rail is collapsed to icons. The attribute on <html> is the
// truth; theme-script.ts restores it before first paint.

const KEY = "signbridge.rail";
const EVENT = "signbridge-rail";

const read = () => document.documentElement.dataset.rail === "mini";
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export const useRailCollapsed = () => useSyncExternalStore(subscribe, read, () => false);

export function toggleRail() {
  const mini = !read();
  if (mini) document.documentElement.dataset.rail = "mini";
  else delete document.documentElement.dataset.rail;
  try {
    localStorage.setItem(KEY, mini ? "mini" : "full");
  } catch {} // storage blocked: lasts until the page is reloaded
  window.dispatchEvent(new Event(EVENT));
}
