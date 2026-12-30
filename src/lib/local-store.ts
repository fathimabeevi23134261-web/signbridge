"use client";

import { useSyncExternalStore } from "react";

/** A small JSON value in localStorage that components can subscribe to, across tabs. */
export function createLocalStore<T>(key: string, empty: T) {
  const listeners = new Set<() => void>();
  let raw: string | null = null;
  let value: T = empty;

  const get = (): T => {
    let now: string | null = raw;
    try {
      now = localStorage.getItem(key);
    } catch {
      return value; // storage blocked: keep the in-memory value
    }
    if (now !== raw) {
      raw = now;
      try {
        value = now ? (JSON.parse(now) as T) : empty;
      } catch {
        value = empty;
      }
    }
    return value;
  };
  const set = (v: T) => {
    value = v;
    try {
      raw = JSON.stringify(v);
      localStorage.setItem(key, raw);
    } catch {}
    listeners.forEach((l) => l());
  };
  const subscribe = (cb: () => void) => {
    listeners.add(cb);
    const onStorage = (e: StorageEvent) => e.key === key && cb();
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(cb);
      window.removeEventListener("storage", onStorage);
    };
  };
  const use = (): T => useSyncExternalStore(subscribe, get, () => empty);
  return { get, set, use };
}
