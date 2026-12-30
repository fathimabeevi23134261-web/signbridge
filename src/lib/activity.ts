"use client";

import { createLocalStore } from "./local-store";

// Days on which SignBridge was used (local dates only), for the daily streak.
// Kept apart from the history so that clearing the history keeps the streak.

const days = createLocalStore<string[]>("signbridge.activity", []);
const MAX_DAYS = 400;

export const useActivityDays = days.use;

export function recordActivity() {
  const d = new Date();
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const list = days.get();
  if (!list.includes(key)) days.set([...list, key].slice(-MAX_DAYS));
}
