import Link from "next/link";
import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";

const look = {
  primary: "brand-fill shadow-[0_10px_20px_-12px_#3a2bb8]",
  secondary: "border border-line-strong bg-surface text-ink transition-colors hover:border-primary hover:text-primary",
};

/** A link that looks like a button. */
export function LinkButton({ variant = "primary", icon: IconCmp, className = "", children, ...rest }: ComponentProps<typeof Link> & { variant?: keyof typeof look; icon?: LucideIcon }) {
  return (
    <Link className={`inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius)] px-4 font-medium active:scale-[0.97] ${look[variant]} ${className}`} {...rest}>
      {IconCmp && <IconCmp aria-hidden="true" size={18} strokeWidth={1.75} />}
      {children}
    </Link>
  );
}
