import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Archive, Camera, CameraOff, CircleCheck, CircleSlash, Film, Hourglass, Info, type LucideIcon } from "lucide-react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variantClass: Record<Variant, string> = {
  primary: "bg-primary text-on-primary shadow-[0_8px_18px_-10px_var(--primary)] hover:bg-primary-strong",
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
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-[var(--radius)] font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 ${sizing} ${variantClass[variant]} ${className}`}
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
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[var(--radius)] bg-subtle p-1">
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
            className={`rounded-[7px] px-3 font-medium transition-[background-color,color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
              size === "sm" ? "h-8 text-sm" : "h-9 text-sm"
            } ${active ? "bg-surface text-ink shadow-[0_1px_2px_rgb(45_24_120/0.12)]" : "text-ink-3 hover:text-ink"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 animate-enter sm:mb-10">
      <div className="max-w-3xl">
        <h1 className="text-[1.75rem] font-semibold leading-[1.15] text-ink sm:text-[2.25rem]">{title}</h1>
        {children && <div className="mt-2 max-w-[68ch] text-[0.95rem] leading-relaxed text-ink-3 sm:mt-3 sm:text-base">{children}</div>}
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

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}
