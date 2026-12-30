import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Archive, Camera, CameraOff, CircleCheck, CircleSlash, Film, Hourglass, Info, type LucideIcon } from "lucide-react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variantClass: Record<Variant, string> = {
  primary: "brand-fill shadow-[0_10px_20px_-12px_#3a2bb8] hover:shadow-[0_14px_26px_-12px_#3a2bb8]",
  secondary: "bg-surface text-ink border border-line-strong hover:border-ink-3 hover:bg-subtle",
  ghost: "bg-transparent text-ink-2 hover:bg-subtle hover:text-ink",
  danger: "bg-surface text-bad border border-bad/35 hover:bg-bad-soft",
};

export function Button({
  variant = "secondary",
  icon: IconCmp,
  size = "md",
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  icon?: LucideIcon;
  size?: "sm" | "md" | "lg";
}) {
  const sizing = {
    sm: "h-10 px-3 text-sm gap-1.5 sm:h-9",
    md: "h-11 px-4 text-[0.95rem] gap-2",
    lg: "h-12 px-5 text-base gap-2",
  }[size];
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-[var(--radius)] font-medium transition-[background-color,background-position,border-color,color,transform,box-shadow] duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 ${sizing} ${variantClass[variant]} ${className}`}
      {...rest}
    >
      {IconCmp && <IconCmp aria-hidden="true" size={size === "sm" ? 16 : 18} strokeWidth={1.75} />}
      {children}
    </button>
  );
}

/** Square icon-only button; `label` is required and becomes the accessible name + tooltip. */
export function IconButton({
  icon: IconCmp,
  label,
  variant = "ghost",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; variant?: Variant }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-[var(--radius)] transition-[background-color,color,transform] duration-150 active:scale-[0.94] disabled:pointer-events-none disabled:opacity-40 ${variantClass[variant]} ${className}`}
      {...rest}
    >
      <IconCmp aria-hidden="true" size={20} strokeWidth={1.75} />
    </button>
  );
}

export type Tone = "neutral" | "primary" | "ok" | "warn" | "bad";

const toneClass: Record<Tone, string> = {
  neutral: "bg-subtle text-ink-2",
  primary: "bg-primary-soft text-primary",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};

export function Badge({ tone = "neutral", icon: IconCmp, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${toneClass[tone]}`}>
      {IconCmp && <IconCmp aria-hidden="true" size={13} strokeWidth={2.25} />}
      {children}
    </span>
  );
}

export function ValidationBadge({ status }: { status: string }) {
  return status === "verified" ? (
    <Badge tone="ok" icon={CircleCheck}>
      Reviewed
    </Badge>
  ) : (
    <Badge tone="warn" icon={Info}>
      Unverified prototype
    </Badge>
  );
}

/**
 * Animation and camera recognition are separate capabilities, shown
 * separately. Neither implies the other, and neither implies review.
 */
export function CapabilityBadges({ animation, recognition }: { animation: boolean; recognition: boolean }) {
  return (
    <>
      {animation ? (
        <Badge tone="primary" icon={Film}>
          Animation
        </Badge>
      ) : (
        <Badge tone="neutral" icon={CircleSlash}>
          No animation
        </Badge>
      )}
      {recognition ? (
        <Badge tone="primary" icon={Camera}>
          Camera
        </Badge>
      ) : (
        <Badge tone="neutral" icon={CameraOff}>
          No camera
        </Badge>
      )}
    </>
  );
}

/** Shown instead of a review badge when an entry has no animation at all. */
export function UnsupportedBadge({ reason }: { reason: string }) {
  return reason === "retired" ? (
    <span title="Retired: this entry's earlier animation was withdrawn">
      <Badge tone="neutral" icon={Archive}>
        Retired
      </Badge>
    </span>
  ) : (
    <span title="Unsupported: awaiting a credible ISL reference">
      <Badge tone="neutral" icon={Hourglass}>
        Awaiting reference
      </Badge>
    </span>
  );
}

export { SegmentedControl } from "./segmented";

export function PageHeader({ title, icon: IconCmp, children, actions }: { title: string; icon?: LucideIcon; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 sm:mb-9">
      <div className="flex max-w-3xl items-start gap-4 sm:gap-5">
        {IconCmp && (
          <span className="brand-fill mt-0.5 hidden size-14 shrink-0 items-center justify-center rounded-[18px] shadow-raised sm:flex">
            <IconCmp aria-hidden="true" size={26} strokeWidth={1.75} />
          </span>
        )}
        <div>
          <h1 className="text-[1.75rem] font-semibold leading-[1.15] text-ink sm:text-[2.25rem]">{title}</h1>
          {children && <div className="mt-2 max-w-[68ch] text-[0.95rem] leading-relaxed text-ink-3 sm:text-base">{children}</div>}
        </div>
      </div>
      {actions}
    </header>
  );
}

export function Notice({ tone = "neutral", icon: IconCmp = Info, title, children }: { tone?: Tone; icon?: LucideIcon; title?: string; children: ReactNode }) {
  return (
    <div className={`flex gap-3 rounded-[var(--radius)] px-4 py-3.5 ${toneClass[tone]}`}>
      <IconCmp aria-hidden="true" size={20} className="mt-0.5 shrink-0" />
      <div className="text-sm leading-relaxed">
        {title && <p className="mb-0.5 font-semibold text-ink">{title}</p>}
        <div className="text-ink-2">{children}</div>
      </div>
    </div>
  );
}

export function Panel({ className = "", children, as: Tag = "section", ...rest }: { className?: string; children: ReactNode; as?: "section" | "div" | "aside" } & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={`card ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** Placeholder for a page of cards. */
export function CardsSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="card p-3">
          <Skeleton className="aspect-[480/420] w-full" />
          <Skeleton className="mt-4 h-5 w-2/3" />
          <Skeleton className="mb-2 mt-2 h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}
