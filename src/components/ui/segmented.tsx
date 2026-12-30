"use client";

import { useId } from "react";
import * as m from "motion/react-m";

/** A row of choices. The white marker slides to the chosen one. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "md",
}: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
}) {
  const group = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-[var(--radius)] bg-subtle p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={`relative shrink-0 whitespace-nowrap rounded-[8px] px-3 font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
              size === "sm" ? "h-8 text-sm" : "h-9 text-sm"
            } ${active ? "text-ink" : "text-ink-3 hover:text-ink"}`}
          >
            {active && <m.span layoutId={group} transition={{ type: "spring", stiffness: 500, damping: 40 }} className="absolute inset-0 rounded-[8px] bg-surface shadow-[0_1px_3px_rgb(24_28_110/0.18)]" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
