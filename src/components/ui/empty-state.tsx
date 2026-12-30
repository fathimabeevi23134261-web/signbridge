import type { ReactNode } from "react";
import { HandShapeDrawing } from "@/animation/avatar/Hand";
import { getShape } from "@/animation/hand-poses/shapes";

/** Shown where a list has nothing yet: what will appear, and how to make it happen. */
export function EmptyState({ hand = "open", title, children, actions, className = "" }: { hand?: string; title: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-center rounded-[20px] border border-dashed border-line-strong bg-surface/60 px-6 py-10 text-center animate-enter ${className}`}>
      <svg viewBox="0 0 220 150" className="h-32 w-auto" aria-hidden="true">
        <ellipse cx="110" cy="82" rx="96" ry="60" fill="var(--subtle)" />
        <rect x="22" y="38" width="56" height="34" rx="10" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="2" transform="rotate(-8 50 55)" />
        <path d="M34 53h30M34 62h18" stroke="var(--line-strong)" strokeWidth="4" strokeLinecap="round" transform="rotate(-8 50 55)" />
        <rect x="146" y="52" width="54" height="32" rx="10" fill="var(--primary-soft)" stroke="var(--accent)" strokeWidth="2" transform="rotate(9 173 68)" />
        <path d="M157 66h31M157 74h20" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" transform="rotate(9 173 68)" />
        <g transform="translate(110 132)" className="ambient">
          <HandShapeDrawing shape={getShape(hand)} facing="palm" />
        </g>
      </svg>
      <p className="mt-3 font-display text-lg font-semibold text-ink">{title}</p>
      <div className="mt-1 max-w-sm text-[0.95rem] leading-relaxed text-ink-3">{children}</div>
      {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
