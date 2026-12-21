/** Real model confidence with the acceptance threshold marked. Never simulated. */
export function ConfidenceMeter({ value, threshold, tone, label = "Model confidence" }: { value: number; threshold: number; tone: "ok" | "warn" | "neutral"; label?: string }) {
  const pct = Math.round(value * 100);
  const fill = tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : "bg-ink-3";
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-ink-3">{label}</span>
        <span className="font-mono font-semibold tabular-nums text-ink">{pct}%</span>
      </div>
      <div
        className="relative mt-1.5 h-2.5 w-full rounded-full bg-subtle"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%, threshold ${Math.round(threshold * 100)}%`}
      >
        <div className={`h-full rounded-full transition-[width,background-color] duration-200 ease-out ${fill}`} style={{ width: `${pct}%` }} />
        <div className="absolute -top-1 h-[18px] w-0.5 rounded bg-ink" style={{ left: `${threshold * 100}%` }} />
      </div>
      <p className="mt-1 text-xs text-ink-3">Black marker: {Math.round(threshold * 100)}% acceptance threshold</p>
    </div>
  );
}
