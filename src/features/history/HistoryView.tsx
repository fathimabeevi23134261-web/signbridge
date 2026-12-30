"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Check, CircleDot, Hand, RotateCcw, Search, Trash, Trash2, TriangleExclamationPoint, Type, Undo2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/link-button";
import { AnimatedNumber } from "@/components/ui/motion";
import { Badge, Button, Notice, SegmentedControl, Skeleton } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import type { HistoryRow } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { labelOf, readerOf, rowText } from "@/lib/labels";
import { Celebration } from "@/features/learning/Celebration";
import { BadgeList, StreakWeek } from "@/features/learning/components";
import { parseUtc } from "@/features/learning/progress";
import { useLearning } from "@/features/learning/store";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";

const PAGE = 40;
type Filter = "all" | "recognition" | "text_to_sign";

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
  const learning = useLearning();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [clearing, setClearing] = useState(false);
  const [removing, setRemoving] = useState<HistoryRow | null>(null);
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
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => (filter === "all" || r.event_type === filter) && (!q || rowText(r).toLowerCase().includes(q) || labelOf(r.predicted_label ?? "").toLowerCase().includes(q)));
  }, [rows, filter, query]);
  const total = found.length;
  const groups = useMemo(() => {
    const out: { label: string; rows: HistoryRow[] }[] = [];
    for (const r of found.slice(0, shown)) {
      const d = parseUtc(r.created_at);
      const label = d ? dayLabel(d) : "Unknown date";
      const last = out.at(-1);
      if (last && last.label === label) last.rows.push(r);
      else out.push({ label, rows: [r] });
    }
    return out;
  }, [found, shown]);

  const clear = async () => {
    try {
      await api.clearHistory();
      setClearing(false);
      toast("History cleared");
      res.reload();
    } catch (e) {
      toast(`Could not clear history: ${e instanceof Error ? e.message : String(e)}`, "bad");
    }
  };

  const remove = async (row: HistoryRow) => {
    try {
      await api.deleteEvent(row.id);
      res.setData((d) => (d ? { rows: d.rows.filter((r) => r.id !== row.id) } : d));
      toast("Entry deleted");
    } catch (e) {
      toast(`Could not delete the entry: ${e instanceof Error ? e.message : String(e)}`, "bad");
    }
    setRemoving(null);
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
      <Celebration l={learning} />
      <section aria-labelledby="ach-h" className="mb-12">
        <h2 id="ach-h" className="text-2xl font-semibold text-ink">
          Streak and achievements
        </h2>
        <div className="mt-5 grid items-start gap-4 xl:grid-cols-[21rem_1fr]">
          <div className="card p-5 sm:p-6">
            <StreakWeek l={learning} />
          </div>
          <BadgeList items={learning.badges} />
        </div>
      </section>

      <h2 className="mb-5 text-2xl font-semibold text-ink">Translations</h2>
      <dl className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ["Recognitions", stats.recognitions],
            ["Confirmed correct", stats.confirmed],
            ["Corrected", stats.corrected],
            ["Text lookups", stats.lookups],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="card px-5 py-4">
            <dt className="text-sm font-medium text-ink-2">{k}</dt>
            <dd className="mt-0.5 font-display text-3xl font-semibold text-ink">{loading ? <Skeleton className="mt-1 h-7 w-10" /> : <AnimatedNumber value={v} />}</dd>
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

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <div className="group relative min-w-[13rem] flex-1">
          <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3 transition-colors group-focus-within:text-primary" />
          <label htmlFor="sb-hsearch" className="sr-only">
            Search the history
          </label>
          <input
            id="sb-hsearch"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Search words"
            className="h-11 w-full rounded-[var(--radius)] border border-line-strong bg-surface pl-10 pr-3 text-ink transition-[border-color,box-shadow] duration-200 placeholder:text-ink-3 focus:border-primary focus:shadow-[0_12px_28px_-16px_var(--primary)] focus:outline-none"
          />
        </div>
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
          <Button size="sm" variant="danger" icon={Trash} disabled={rows.length === 0} onClick={() => setClearing(true)}>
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
        rows.length === 0 ? (
          <EmptyState
            className="mt-6"
            title="No history yet"
            actions={
              <>
                <LinkButton href="/sign-to-text">Start sign translation</LinkButton>
                <LinkButton href="/text-to-sign" variant="secondary">
                  Convert text to sign
                </LinkButton>
              </>
            }
          >
            Recognised signs, your corrections and text you convert appear here. Only labels are stored, never video or images.
          </EmptyState>
        ) : (
          <EmptyState
            className="mt-6"
            hand="flat"
            title="Nothing matches"
            actions={
              <Button
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Show everything
              </Button>
            }
          >
            Try another word, or look at both directions.
          </EmptyState>
        )
      ) : (
        <div className="mt-6 space-y-8">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h2 className="mb-2 text-sm font-semibold text-ink-3">{g.label}</h2>
              <ol className="divide-y divide-line card">
                <AnimatePresence initial={false}>
                  {g.rows.map((r) => (
                    <HistoryItem key={r.id} row={r} onCorrect={correct} onDelete={setRemoving} />
                  ))}
                </AnimatePresence>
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

      <ConfirmDialog open={clearing} icon={Trash} title="Clear all history?" confirm="Delete history" onClose={() => setClearing(false)} onConfirm={clear}>
        This permanently deletes every event and correction from the database, not only the {rows.length} shown here. Recorded training samples are not affected.
      </ConfirmDialog>
      <ConfirmDialog open={removing !== null} icon={Trash2} title="Delete this entry?" confirm="Delete entry" onClose={() => setRemoving(null)} onConfirm={() => (removing ? remove(removing) : undefined)}>
        “{removing ? rowText(removing) : ""}” is permanently removed from the database.
      </ConfirmDialog>
    </div>
  );
}

function HistoryItem({ row: r, onCorrect, onDelete }: { row: HistoryRow; onCorrect: (r: HistoryRow, label: string) => void; onDelete: (r: HistoryRow) => void }) {
  const d = parseUtc(r.created_at);
  const isRec = r.event_type === "recognition";
  const Icon = isRec ? Hand : Type;
  const canFeedback = isRec && r.predicted_label !== "unknown";
  const confPct = r.confidence !== null ? Math.round(r.confidence * 100) : null;

  return (
    <m.li exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-subtle/60 sm:px-5">
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${isRec ? "bg-primary-soft text-primary" : "bg-blue-soft text-blue"}`} title={isRec ? "Sign to text" : "Text to sign"}>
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
              {readerOf(r.classifier) && `, ${readerOf(r.classifier)}`}
            </>
          ) : (
            <span className="font-mono">{r.predicted_label ?? "no signs shown"}</span>
          )}
        </p>
      </div>

      {confPct !== null && isRec && (
        <span className="hidden w-24 sm:block" aria-hidden="true">
          <span className="block h-1.5 rounded-full bg-subtle">
            <span className="block h-full origin-left animate-fill rounded-full bg-[image:var(--brand)]" style={{ width: `${confPct}%` }} />
          </span>
        </span>
      )}

      <button type="button" onClick={() => onDelete(r)} aria-label={`Delete “${rowText(r)}” from the history`} title="Delete" className="order-last inline-flex size-10 shrink-0 items-center justify-center rounded-[var(--radius)] text-ink-3 transition-colors hover:bg-bad-soft hover:text-bad max-sm:order-none">
        <Trash2 aria-hidden="true" size={17} />
      </button>
      <time className="w-14 text-right text-xs tabular-nums text-ink-3 max-sm:-order-none sm:order-1" dateTime={d?.toISOString()}>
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
    </m.li>
  );
}
