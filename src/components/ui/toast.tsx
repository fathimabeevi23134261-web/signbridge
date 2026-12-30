"use client";

import { useEffect, useSyncExternalStore } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { CircleCheck, CircleExclamationPoint, Info, X } from "lucide-react";

// Minimal toast store: short, visual, screen-reader-announced confirmations.
// Never the only place essential information appears.

type ToastTone = "ok" | "bad" | "info";
interface Toast {
  id: number;
  tone: ToastTone;
  text: string;
}

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(text: string, tone: ToastTone = "ok") {
  toasts = [...toasts.slice(-2), { id: nextId++, tone, text }];
  emit();
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: Toast[] = [];

function ToastItem({ t }: { t: Toast }) {
  useEffect(() => {
    const id = window.setTimeout(() => dismiss(t.id), t.tone === "bad" ? 7000 : 3500);
    return () => window.clearTimeout(id);
  }, [t]);
  const Icon = t.tone === "ok" ? CircleCheck : t.tone === "bad" ? CircleExclamationPoint : Info;
  const color = t.tone === "ok" ? "text-success" : t.tone === "bad" ? "text-[#ffb3be]" : "text-night-ink-2";
  return (
    <m.li
      layout
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
      className="pointer-events-auto flex min-w-64 max-w-sm items-start gap-3 rounded-2xl border border-white/15 bg-night px-4 py-3.5 text-sm text-white shadow-raised"
    >
      <Icon aria-hidden="true" size={18} className={`mt-0.5 shrink-0 ${color}`} />
      <span className="flex-1 leading-snug">{t.text}</span>
      <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification" className="-m-1 rounded p-1 text-white/70 hover:text-white">
        <X aria-hidden="true" size={16} />
      </button>
    </m.li>
  );
}

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts, () => EMPTY);
  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 lg:bottom-5 flex justify-center px-4 sm:justify-end sm:pr-6">
      <ol className="flex flex-col items-end gap-2">
        <AnimatePresence initial={false}>
          {list.map((t) => (
            <ToastItem key={t.id} t={t} />
          ))}
        </AnimatePresence>
      </ol>
    </div>
  );
}
