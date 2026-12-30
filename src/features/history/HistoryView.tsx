"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Check, CircleDot, Hand, RotateCcw, Trash, TriangleExclamationPoint, Type, Undo2 } from "lucide-react";
import { Badge, Button, Notice, SegmentedControl, Skeleton } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import type { HistoryRow } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";

const LABEL: Record<string, string> = { ...Object.fromEntries(GESTURE_CLASSES.map((g) => [g.id, g.label])), unknown: "Not recognised", none: "Not a supported sign", I_me: "I" };
/** Moving signs are stored by class id, e.g. "What_is_your_name". */
const labelOf = (id: string) => LABEL[id] ?? id.replace(/_/g, " ");

const PAGE = 40;
type Filter = "all" | "recognition" | "text_to_sign";

function parseUtc(sqlUtc: string) {
  const d = new Date(sqlUtc.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayLabel(d: Date) {
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export function HistoryView() {
  const res = useResource(() => api.history(500));
  const [filter, setFilter] = useState<Filter>("all");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const rows = useMemo(() => res.data?.rows ?? [], [res.data]);

  const stats = useMemo(() => {
    const rec = rows.filter((r) => r.event_type === "recognition");
    return {
      recognitions: rec.length,
      confirmed: rec.filter((r) => r.corrected_label !== null && r.corrected_label === r.predicted_label).length,
      corrected: rec.filter((r) => r.corrected_label !== null && r.corrected_label !== r.predicted_label).length,
      lookups: rows.length - rec.length,
    };
  }, [rows]);

  const [shown, setShown] = useState(PAGE);
  const total = rows.filter((r) => filter === "all" || r.event_type === filter).length;
  const groups = useMemo(() => {
    const out: { label: string; rows: HistoryRow[] }[] = [];
    let left = shown;
    for (const r of rows) {
      if (filter !== "all" && r.event_type !== filter) continue;
      if (left-- <= 0) break;
      const d = parseUtc(r.created_at);
      const label = d ? dayLabel(d) : "Unknown date";
      const last = out.at(-1);
      if (last && last.label === label) last.rows.push(r);
      else out.push({ label, rows: [r] });
    }
    return out;
  }, [rows, filter, shown]);

  const clear = async () => {
    try {
      await api.clearHistory();
      dialogRef.current?.close();
      toast("History cleared");
      res.reload();
    } catch (e) {
      toast(`Could not clear history: ${e instanceof Error ? e.message : String(e)}`, "bad");
    }
  };

  const correct = async (row: HistoryRow, label: string) => {
    try {
      await api.correct(row.id, label);
      res.setData((d) => (d ? { rows: d.rows.map((r) => (r.id === row.id ? { ...r, corrected_label: label } : r)) } : d));
      toast(label === row.predicted_label ? "Marked correct" : `Corrected to “${labelOf(label)}”`);
    } catch (e) {
      toast(`Correction not saved: ${e instanceof Error ? e.message : String(e)}`, "bad");
    }
  };

  if (res.error)
    return (
      <Notice tone="bad" icon={TriangleExclamationPoint} title="Could not load history">
        {res.error}.{" "}
        <button className="font-semibold text-primary underline" onClick={res.reload}>
          Retry
        </button>
      </Notice>
    );

  const loading = res.loading && !res.data;

  return (
    <div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ["Recognitions", stats.recognitions],
            ["Confirmed correct", stats.confirmed],
            ["Corrected", stats.corrected],
            ["Text lookups", stats.lookups],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="card px-4 py-3">
            <dt className="text-xs font-semibold text-ink-3">{k}</dt>
            <dd className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-ink">{loading ? <Skeleton className="mt-1 h-7 w-10" /> : v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-ink-3">
        Counts cover the {rows.length} most recent events. For per-sign precision and recall, see{" "}
        <Link href="/evaluation" className="font-semibold text-primary underline-offset-2 hover:underline">
          Evaluation
        </Link>
        .
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          size="sm"
          label="Event type"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All events" },
            { value: "recognition", label: "Sign to text" },
            { value: "text_to_sign", label: "Text to sign" },
          ]}
        />
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" icon={RotateCcw} onClick={res.reload}>
            Refresh
          </Button>
          <Button size="sm" variant="danger" icon={Trash} disabled={rows.length === 0} onClick={() => dialogRef.current?.showModal()}>
            Clear history
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="mt-6 space-y-2" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-[20px]" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="mt-6 rounded-[20px] border border-dashed border-line-strong px-6 py-14 text-center animate-fade">
          <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-subtle text-ink-3">
            <CircleDot aria-hidden="true" size={22} />
          </span>
          <p className="font-display text-lg font-semibold text-ink">{rows.length === 0 ? "No history yet" : "No events of this type"}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-3">Recognised signs, your corrections and text-to-sign lookups will appear here. Only labels are stored, never video or images.</p>
          {rows.length === 0 && (
            <div className="mt-5 flex justify-center gap-2">
              <Link href="/sign-to-text" className="inline-flex h-10 items-center rounded-[var(--radius)] bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-strong">
                Start sign recognition
              </Link>
              <Link href="/text-to-sign" className="inline-flex h-10 items-center rounded-[var(--radius)] border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-subtle">
                Convert text to sign
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-8">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h2 className="mb-2 text-sm font-semibold text-ink-3">{g.label}</h2>
              <ol className="divide-y divide-line card">
                {g.rows.map((r) => (
                  <HistoryItem key={r.id} row={r} onCorrect={correct} />
                ))}
              </ol>
            </section>
          ))}
          {total > shown && (
            <div className="text-center">
              <Button onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, total - shown)} more</Button>
              <p className="mt-2 text-sm text-ink-3">
                Showing {shown} of {total}
              </p>
            </div>
          )}
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="clear-h"
        className="m-auto w-[min(92vw,26rem)] card p-0 text-ink shadow-[0_20px_50px_rgb(45_24_120/0.25)] backdrop:bg-black/60"
      >
        <div className="p-6">
          <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-bad-soft text-bad">
            <Trash aria-hidden="true" size={20} />
          </span>
          <h2 id="clear-h" className="font-display text-lg font-semibold">
            Clear all history?
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-2">This permanently deletes all {rows.length} events and corrections from the local database. Recorded training samples are not affected.</p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => dialogRef.current?.close()} autoFocus>
              Cancel
            </Button>
            <Button variant="danger" icon={Trash} onClick={clear} className="!bg-bad !text-on-primary hover:!bg-bad/85">
              Delete history
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

function HistoryItem({ row: r, onCorrect }: { row: HistoryRow; onCorrect: (r: HistoryRow, label: string) => void }) {
  const d = parseUtc(r.created_at);
  const isRec = r.event_type === "recognition";
  const Icon = isRec ? Hand : Type;
  const canFeedback = isRec && r.predicted_label !== "unknown";
  const confPct = r.confidence !== null ? Math.round(r.confidence * 100) : null;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${isRec ? "bg-primary-soft text-primary" : "bg-subtle text-ink-2"}`} title={isRec ? "Sign to text" : "Text to sign"}>
        <Icon aria-hidden="true" size={17} />
        <span className="sr-only">{isRec ? "Sign to text" : "Text to sign"}</span>
      </span>

      <div className="min-w-0 flex-1">
        {isRec ? (
          <p className="font-semibold text-ink">{labelOf(r.predicted_label ?? "unknown")}</p>
        ) : (
          <p className="truncate font-semibold text-ink">“{r.input_text}”</p>
        )}
        <p className="text-xs text-ink-3">
          {isRec ? (
            <>
              {confPct !== null ? `Confidence ${confPct}%` : "No confidence recorded"}
              {r.classifier && ` · ${r.classifier === "knn" ? "kNN" : "rules"}`}
            </>
          ) : (
            <span className="font-mono">{r.predicted_label ?? "no signs shown"}</span>
          )}
        </p>
      </div>

      {confPct !== null && isRec && (
        <span className="hidden w-24 sm:block" aria-hidden="true">
          <span className="block h-1.5 rounded-full bg-subtle">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${confPct}%` }} />
          </span>
        </span>
      )}

      <time className="w-14 text-right text-xs tabular-nums text-ink-3 sm:order-last" dateTime={d?.toISOString()}>
        {d ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : r.created_at}
      </time>

      <span className="flex w-full flex-wrap items-center gap-2 pl-[3.25rem] sm:w-auto sm:pl-0">
        {!isRec ? (
          r.corrected_label ? (
            <Badge tone="warn" icon={TriangleExclamationPoint}>
              Unsupported: {r.corrected_label}
            </Badge>
          ) : (
            <Badge tone="ok" icon={Check}>
              All words supported
            </Badge>
          )
        ) : r.corrected_label === null ? (
          canFeedback ? (
            <>
              <button type="button" onClick={() => onCorrect(r, r.predicted_label!)} className="inline-flex h-8 items-center gap-1 rounded-md border border-line-strong px-2 text-xs font-semibold text-ink-2 hover:border-ok hover:text-ok">
                <Check aria-hidden="true" size={14} /> Correct
              </button>
              <label className="sr-only" htmlFor={`fix-${r.id}`}>
                Correct this result
              </label>
              <select
                id={`fix-${r.id}`}
                value=""
                onChange={(e) => e.target.value && onCorrect(r, e.target.value)}
                className="h-8 rounded-md border border-line-strong bg-surface px-1.5 text-xs font-semibold text-ink-2"
              >
                <option value="" disabled>
                  Wrong, it was…
                </option>
                {GESTURE_CLASSES.filter((g) => g.id !== r.predicted_label).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
                <option value="none">Not a supported sign</option>
              </select>
            </>
          ) : (
            <Badge icon={CircleDot}>No feedback</Badge>
          )
        ) : r.corrected_label === r.predicted_label ? (
          <Badge tone="ok" icon={Check}>
            Confirmed correct
          </Badge>
        ) : (
          <Badge tone="bad" icon={Undo2}>
            Corrected to {labelOf(r.corrected_label)}
          </Badge>
        )}
      </span>
    </li>
  );
}
