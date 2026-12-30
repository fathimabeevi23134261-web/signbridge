"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import { Button } from "./primitives";

/** Asks before something that cannot be undone. Escape, Cancel or a click outside closes it. */
export function ConfirmDialog({
  open,
  icon: IconCmp,
  title,
  children,
  confirm,
  onConfirm,
  onClose,
}: {
  open: boolean;
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  /** Text of the confirming button: name the action. */
  confirm: string;
  /** The dialog stays open, with a busy button, until this settles. */
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-b`}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="modal card m-auto w-[min(92vw,27rem)] p-0 text-ink shadow-raised"
    >
      <div className="p-6 sm:p-7">
        <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-bad-soft text-bad">
          <IconCmp aria-hidden="true" size={22} />
        </span>
        <h2 id={`${id}-t`} className="text-xl font-semibold">
          {title}
        </h2>
        <div id={`${id}-b`} className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">
          {children}
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy} autoFocus>
            Cancel
          </Button>
          <Button variant="danger" icon={busy ? LoaderCircle : IconCmp} onClick={run} disabled={busy} className="!border-transparent !bg-bad !text-on-primary hover:!bg-bad/85">
            {confirm}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
