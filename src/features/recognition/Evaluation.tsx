"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CameraPanel, type FrameResult } from "@/components/CameraPanel/CameraPanel";
import { CircleDot, Trash } from "lucide-react";
import { Button, Notice, SegmentedControl } from "@/components/ui/primitives";
import { api, useResource } from "@/lib/client-api";
import { GESTURE_CLASSES } from "@/features/vocabulary/data";
import type { LabelledVector } from "./classifiers";
import { analyseHand } from "./features";
import { buildReport, evaluateKnnBySession, evaluateRules, type Report } from "./metrics";

const LABEL: Record<string, string> = { ...Object.fromEntries(GESTURE_CLASSES.map((g) => [g.id, g.label])), unknown: "Not recognised", none: "Not a supported sign" };
const CLASSES = GESTURE_CLASSES.map((g) => g.id);
const RECORD_MS = 3000;
const COUNTDOWN_MS = 1500;
const SAMPLE_EVERY_MS = 100;

type Phase = { kind: "idle" } | { kind: "countdown"; until: number } | { kind: "recording"; until: number; got: number } | { kind: "saving" };

export function Evaluation() {
  const samplesRes = useResource(api.samples);
  const historyRes = useResource(() => api.history(2000));
  const [cls, setCls] = useState(CLASSES[0]);
  const [condition, setCondition] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [cameraOn, setCameraOn] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [threshold, setThreshold] = useState(0.7);
  const [source, setSource] = useState<"rules" | "knn" | "live">("rules");

  const buffer = useRef<number[][]>([]);
  const lastSample = useRef(0);
  const phaseRef = useRef<Phase>(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const finish = useCallback(async () => {
    const samples = buffer.current;
    buffer.current = [];
    if (samples.length < 5) {
      setPhase({ kind: "idle" });
      setMessage({ ok: false, text: "Too few frames with a visible hand. Nothing was saved — try again with your hand fully in view." });
      return;
    }
    setPhase({ kind: "saving" });
    const session = `${cls}-${Date.now().toString(36)}`;
    try {
      await api.addSamples(cls, session, condition.trim() || "unspecified conditions", samples);
      setMessage({ ok: true, text: `Saved ${samples.length} landmark samples for “${LABEL[cls]}”.` });
      samplesRes.reload();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
    setPhase({ kind: "idle" });
  }, [cls, condition, samplesRes]);

  // drive the countdown / recording clock
  useEffect(() => {
    if (phase.kind !== "countdown" && phase.kind !== "recording") return;
    const id = window.setTimeout(
      () => {
        if (phase.kind === "countdown") {
          buffer.current = [];
          setPhase({ kind: "recording", until: performance.now() + RECORD_MS, got: 0 });
        } else {
          finish();
        }
      },
      Math.max(0, phase.until - performance.now()),
    );
    return () => window.clearTimeout(id);
  }, [phase, finish]);

  const onFrame = useCallback((r: FrameResult | null) => {
    setCameraOn(!!r);
    const ph = phaseRef.current;
    if (!r || ph.kind !== "recording") return;
    const now = performance.now();
    const hand = r.hands[0];
    if (!hand || now - lastSample.current < SAMPLE_EVERY_MS) return;
    lastSample.current = now;
    buffer.current.push(analyseHand(hand.landmarks, r.aspect, hand.handedness === "Left", hand.world).vector);
    setPhase((p) => (p.kind === "recording" ? { ...p, got: buffer.current.length } : p));
  }, []);

  const samples: LabelledVector[] = useMemo(() => (samplesRes.data?.rows ?? []).map((r) => ({ label: r.class_id, vector: r.features, session: r.session_id })), [samplesRes.data]);

  const sessions = useMemo(() => {
    const m = new Map<string, { id: string; cls: string; n: number; source: string; at: string }>();
    for (const r of samplesRes.data?.rows ?? []) {
      const s = m.get(r.session_id) ?? { id: r.session_id, cls: r.class_id, n: 0, source: r.source, at: r.created_at };
      s.n += 1;
      m.set(r.session_id, s);
    }
    return [...m.values()].reverse();
  }, [samplesRes.data]);

  const report: Report | null = useMemo(() => {
    if (source === "live") {
      const pairs = (historyRes.data?.rows ?? [])
        .filter((h) => h.event_type === "recognition" && h.corrected_label)
        .map((h) => ({ actual: h.corrected_label!, predicted: h.predicted_label ?? "unknown" }));
      return buildReport(pairs, CLASSES);
    }
    if (samples.length === 0) return null;
    return buildReport(source === "rules" ? evaluateRules(samples, CLASSES, threshold) : evaluateKnnBySession(samples, threshold), CLASSES);
  }, [source, samples, threshold, historyRes.data]);

  const sessionCount = new Set(samples.map((s) => s.session)).size;

  const deleteSession = async (id?: string) => {
    if (!id && !window.confirm("Delete all recorded samples? This cannot be undone.")) return;
    await api.deleteSamples(id).catch(() => {});
    samplesRes.reload();
  };

  const recording = phase.kind === "countdown" || phase.kind === "recording" || phase.kind === "saving";

  return (
    <div className="space-y-14">
      <section aria-labelledby="rec-h" className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CameraPanel onFrame={onFrame} highlight={phase.kind === "recording" ? "warn" : null} />
        </div>
        <div className="lg:col-span-5">
          <h2 id="rec-h" className="text-xl font-semibold text-ink">
            Record samples
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Each recording captures about 30 landmark frames over three seconds and is saved as one session. Only numbers describing the hand are stored — no images. Record each sign in several sessions with different distance, lighting and hand position.
          </p>
          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="sb-cls" className="text-sm font-semibold text-ink">
                Sign to record
              </label>
              <select id="sb-cls" value={cls} onChange={(e) => setCls(e.target.value)} disabled={recording} className="mt-1.5 h-10 w-full rounded-[var(--radius)] border border-line-strong bg-surface px-3 text-ink">
                {GESTURE_CLASSES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label} — {g.description}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sb-cond" className="text-sm font-semibold text-ink">
                Test conditions <span className="font-normal text-ink-3">(optional)</span>
              </label>
              <input
                id="sb-cond"
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                disabled={recording}
                placeholder="e.g. daylight, ~60 cm, right hand, person A"
                className="mt-1.5 h-10 w-full rounded-[var(--radius)] border border-line-strong bg-surface px-3 text-ink placeholder:text-ink-3"
              />
            </div>
            <div className="flex items-center gap-3">
              <Button
                variant="primary"
                icon={CircleDot}
                disabled={!cameraOn || recording}
                onClick={() => {
                  setMessage(null);
                  setPhase({ kind: "countdown", until: performance.now() + COUNTDOWN_MS });
                }}
              >
                Record 3 seconds
              </Button>
              <p className="text-sm text-ink-2" role="status" aria-live="polite">
                {!cameraOn && "Start the camera first."}
                {phase.kind === "countdown" && "Get ready — hold the handshape…"}
                {phase.kind === "recording" && `Recording… ${phase.got} frames`}
                {phase.kind === "saving" && "Saving…"}
              </p>
            </div>
            {message && (
              <p role="status" className={`text-sm ${message.ok ? "text-ok" : "text-bad"}`}>
                {message.text}
              </p>
            )}
          </div>

          <div className="mt-8">
            <div className="flex items-baseline justify-between">
              <h3 className="font-semibold text-ink">Recorded sessions</h3>
              {sessions.length > 0 && (
                <Button size="sm" variant="danger" icon={Trash} onClick={() => deleteSession()}>
                  Delete all
                </Button>
              )}
            </div>
            {sessions.length === 0 ? (
              <p className="mt-2 text-sm text-ink-3">No samples yet.</p>
            ) : (
              <ul className="mt-2 max-h-64 divide-y divide-line overflow-y-auto border-y border-line">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="w-14 font-semibold text-ink">{LABEL[s.cls]}</span>
                    <span className="font-mono text-ink-2">{s.n}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-3">{s.source}</span>
                    <Button size="sm" variant="ghost" onClick={() => deleteSession(s.id)} aria-label={`Delete session ${s.id}`}>
                      Delete
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="res-h" className="border-t border-line pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="res-h" className="text-xl font-semibold text-ink">
              Results
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-2">
              {source === "rules" && "Handshape rules applied to every recorded sample. The rules were not fitted to this data."}
              {source === "knn" && `kNN tested leave-one-session-out across ${sessionCount} sessions: each recording is classified using only the other recordings.`}
              {source === "live" && "Live results confirmed or corrected by the user on the Sign to Text page."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <SegmentedControl
              label="Evaluation source"
              value={source}
              onChange={setSource}
              options={[
                { value: "rules", label: "Rules on samples" },
                { value: "knn", label: "kNN by session", disabled: sessionCount < 2 },
                { value: "live", label: "Live feedback" },
              ]}
            />
            {source !== "live" && (
              <label className="flex items-center gap-2 text-sm font-semibold text-ink">
                Threshold
                <input type="range" min={0.5} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-28 accent-[var(--primary)]" />
                <span className="w-10 font-mono">{Math.round(threshold * 100)}%</span>
              </label>
            )}
          </div>
        </div>

        {!report || report.n === 0 ? (
          <p className="mt-6 text-ink-3">
            {source === "live" ? "No confirmed or corrected live results yet." : "Record samples above to see results."}
          </p>
        ) : (
          <ReportView report={report} />
        )}

        <div className="mt-8 max-w-3xl">
          <Notice title="Report these numbers with their conditions">
            Results describe this vocabulary, these recordings and these conditions only. Frames within one recording are highly similar, so compare across sessions and people rather than quoting a single accuracy figure.
          </Notice>
        </div>
      </section>
    </div>
  );
}

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

function ReportView({ report }: { report: Report }) {
  const max = Math.max(1, ...report.matrix.flat());
  return (
    <div className="mt-6 grid gap-10 xl:grid-cols-2">
      <div>
        <dl className="flex gap-10">
          <div>
            <dt className="text-sm text-ink-3">Samples</dt>
            <dd className="text-3xl font-semibold text-ink">{report.n}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">Accuracy</dt>
            <dd className="text-3xl font-semibold text-ink">{pct(report.accuracy)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-3">Macro F1</dt>
            <dd className="text-3xl font-semibold text-ink">{pct(report.macroF1)}</dd>
          </div>
        </dl>
        <table className="mt-6 w-full text-left text-sm">
          <caption className="sr-only">Per-class precision, recall and F1</caption>
          <thead>
            <tr className="border-b border-line-strong text-xs font-medium text-ink-3">
              <th className="py-2 font-semibold">Class</th>
              <th className="py-2 text-right font-semibold">Precision</th>
              <th className="py-2 text-right font-semibold">Recall</th>
              <th className="py-2 text-right font-semibold">F1</th>
              <th className="py-2 text-right font-semibold">Support</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {report.perClass.map((c) => (
              <tr key={c.label} className="border-b border-line">
                <td className="py-2 font-sans font-semibold text-ink">{LABEL[c.label]}</td>
                <td className="py-2 text-right">{pct(c.precision)}</td>
                <td className="py-2 text-right">{pct(c.recall)}</td>
                <td className="py-2 text-right">{pct(c.f1)}</td>
                <td className="py-2 text-right text-ink-3">{c.support}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm">
          <caption className="mb-2 text-left text-sm font-semibold text-ink">Confusion matrix · rows = actual, columns = predicted</caption>
          <thead>
            <tr>
              <th />
              {report.cols.map((c) => (
                <th key={c} scope="col" className="px-1 pb-1 text-center text-xs font-semibold text-ink-3">
                  {c === "unknown" ? "Not rec." : LABEL[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r, i) => (
              <tr key={r}>
                <th scope="row" className="pr-2 text-right text-xs font-semibold text-ink-3">
                  {r === "none" ? "Unsupported" : LABEL[r]}
                </th>
                {report.matrix[i].map((v, j) => {
                  const diag = report.rows[i] === report.cols[j] || (r === "none" && report.cols[j] === "unknown");
                  const a = v / max;
                  return (
                    <td key={j} className="p-0.5">
                      <div
                        className="flex size-12 items-center justify-center rounded font-mono text-sm font-semibold"
                        style={{
                          background: v === 0 ? "var(--subtle)" : diag ? `rgba(15,118,110,${0.15 + a * 0.75})` : `rgba(185,28,28,${0.12 + a * 0.6})`,
                          color: v === 0 ? "var(--ink-3)" : a > 0.5 ? "#fff" : "var(--ink)",
                        }}
                      >
                        {v}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
