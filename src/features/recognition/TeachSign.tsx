"use client";

import { useState } from "react";
import { GraduationCap, Trash2, Undo2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button, Panel } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/motion";
import { createLocalStore } from "@/lib/local-store";
import { MAX_TAUGHT, TAKES_MIN, TAKES_WANTED, type TaughtSign } from "./taught-signs";

/** Taught signs, kept in this browser only. */
export const taughtStore = createLocalStore<TaughtSign[]>("signbridge.taught", []);

/** Records a new sign a few times, so that it can be recognised on this device. */
export function TeachSign({
  signs,
  teaching,
  cameraOn,
  onStart,
  onUndo,
  onSave,
  onCancel,
  onRemove,
}: {
  signs: TaughtSign[];
  /** The sign being recorded, or null. */
  teaching: { word: string; count: number } | null;
  cameraOn: boolean;
  onStart: (word: string) => void;
  onUndo: () => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove: (word: string) => void;
}) {
  const [word, setWord] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const name = word.trim().replace(/\s+/g, " ");
  const full = signs.length >= MAX_TAUGHT;
  return (
    <Panel aria-labelledby="teach-h" className="p-4 sm:p-5">
      <h2 id="teach-h" className="flex items-center gap-2 font-semibold text-ink">
        <GraduationCap aria-hidden="true" size={18} className="text-primary" />
        Teach a sign
      </h2>
      {teaching ? (
        <div className="mt-2">
          <p className="text-ink-2">
            Sign <b className="text-ink">{teaching.word}</b>, then drop your hands. Repeat it {TAKES_WANTED} times, the way you normally sign it.
          </p>
          <p role="status" className="mt-2 font-display text-2xl font-semibold text-ink">
            {teaching.count} of {TAKES_WANTED} recorded
          </p>
          <ProgressBar value={teaching.count} max={TAKES_WANTED} label="Recordings" className="mt-2" />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={teaching.count < TAKES_MIN} onClick={onSave}>
              Save now
            </Button>
            <Button size="sm" icon={Undo2} disabled={!teaching.count} onClick={onUndo}>
              Remove last
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name || !cameraOn || full) return;
            onStart(name);
            setWord("");
          }}
        >
          <label htmlFor="teach-word" className="text-sm text-ink-3">
            Record a sign with movement {TAKES_WANTED} times and this device will read it. The recordings are hand positions, not video, and stay in this browser.
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="teach-word"
              value={word}
              onChange={(e) => setWord(e.target.value)}
              maxLength={40}
              autoComplete="off"
              placeholder="Word, for example Sorry"
              className="h-11 min-w-0 flex-1 rounded-[var(--radius)] border border-line-strong bg-surface px-3 text-base text-ink"
            />
            <Button type="submit" variant="primary" size="lg" disabled={!name || !cameraOn || full}>
              Record
            </Button>
          </div>
          {(!cameraOn || full) && <p className="mt-1.5 text-sm text-ink-3">{full ? "The list is full. Remove a sign first." : "Start the camera first."}</p>}
        </form>
      )}
      {signs.length > 0 && !teaching && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Signs you taught">
          {signs.map((s) => (
            <li key={s.word} className="flex items-center gap-1 rounded-full border border-line bg-surface pl-3 text-sm font-semibold text-ink">
              {s.word}
              <button type="button" aria-label={`Remove ${s.word}`} onClick={() => setRemoving(s.word)} className="flex size-10 items-center justify-center rounded-full text-ink-3 hover:text-bad">
                <Trash2 aria-hidden="true" size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        icon={Trash2}
        title={`Remove “${removing ?? ""}”?`}
        confirm="Remove sign"
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) onRemove(removing);
          setRemoving(null);
        }}
      >
        Your recordings of this sign are deleted from this browser. To use it again you would have to teach it again.
      </ConfirmDialog>
    </Panel>
  );
}
