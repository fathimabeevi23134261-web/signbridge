"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { setTheme, useTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light theme", icon: Sun },
  { value: "dark", label: "Dark theme", icon: Moon },
  { value: "system", label: "Match my device", icon: Monitor },
];

/** `rail`: stands upright when the side rail is folded. */
export function ThemeToggle({ rail = false }: { rail?: boolean }) {
  const theme = useTheme();
  return (
    <div role="group" aria-label="Theme" className={`inline-flex rounded-full bg-subtle p-1 ${rail ? "mini:flex-col" : ""}`}>
      {OPTIONS.map(({ value, label, icon: I }) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          aria-label={label}
          title={label}
          onClick={() => setTheme(value)}
          className={`inline-flex size-9 items-center justify-center rounded-full transition-colors ${theme === value ? "bg-surface text-primary shadow-sm" : "text-ink-3 hover:text-ink"}`}
        >
          <I aria-hidden="true" size={17} />
        </button>
      ))}
    </div>
  );
}
