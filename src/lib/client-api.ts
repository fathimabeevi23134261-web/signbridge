"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { recordActivity } from "./activity";
import type { HistoryRow, SampleRow, VocabularyResponse } from "./api-types";

// Thin fetch helpers for the localhost API. All requests stay on this origin.

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers }, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  vocabulary: () => req<VocabularyResponse>("/api/vocabulary"),
  updateSign: (id: string, review: { validation_status: string; reference_note: string; reference_source: string; reviewed_by: string }) =>
    req<{ ok: true }>(`/api/vocabulary/signs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(review) }),
  history: (limit = 200) => req<{ rows: HistoryRow[] }>(`/api/history?limit=${limit}`),
  logEvent: (e: Partial<HistoryRow>) => {
    recordActivity(); // a day with a translation keeps the daily streak
    return req<{ id: number }>("/api/history", { method: "POST", body: JSON.stringify(e) });
  },
  correct: (id: number, corrected_label: string) => req<{ ok: true }>(`/api/history/${id}`, { method: "PATCH", body: JSON.stringify({ corrected_label }) }),
  deleteEvent: (id: number) => req<{ ok: true }>(`/api/history/${id}`, { method: "DELETE" }),
  clearHistory: () => req<{ ok: true }>("/api/history", { method: "DELETE" }),
  samples: () => req<{ rows: SampleRow[] }>("/api/samples"),
  addSamples: (class_id: string, session_id: string, source: string, samples: number[][]) =>
    req<{ inserted: number }>("/api/samples", { method: "POST", body: JSON.stringify({ class_id, session_id, source, samples }) }),
  deleteSamples: (session?: string) => req<{ ok: true }>(`/api/samples${session ? `?session=${encodeURIComponent(session)}` : ""}`, { method: "DELETE" }),
};

/** Load-once resource hook with explicit loading / error state. */
export function useResource<T>(load: () => Promise<T>) {
  const loadRef = useRef(load);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadRef
      .current()
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => {
    setLoading(true);
    setVersion((v) => v + 1);
  }, []);
  return { data, error, loading, reload, setData };
}
