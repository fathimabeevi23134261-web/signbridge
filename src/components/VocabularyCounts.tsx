import { readFileSync } from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { SIGNS } from "@/features/recognition/sign-loader";
import { getDb, vocabularySummary } from "@/lib/db";

// Vocabulary counts for the home and About pages, read from the local SQLite
// database on each request (never hard-coded). Render inside <Suspense>.

/** What the shipped camera models can read, from the model files themselves. */
function modelLabels(file: string): string[] {
  const m = JSON.parse(readFileSync(path.join(process.cwd(), "public", "models", file), "utf8")) as { classes: string[] };
  return m.classes.filter((l) => l !== "__none__");
}

function readCounts() {
  const db = getDb();
  const summary = vocabularySummary(db);
  const gestures = db.prepare("SELECT label FROM gesture_classes WHERE enabled = 1 ORDER BY rowid").all() as unknown as { label: string }[];
  const phrases = (db.prepare("SELECT COUNT(*) AS n FROM phrase_mappings").get() as unknown as { n: number }).n;
  return { summary, gestures, phrases };
}

export async function HomeVocabularyLine() {
  await connection();
  const { summary } = readCounts();
  const still = modelLabels("isl-mlp.json").length;
  return (
    <>
      A limited, curated vocabulary: the camera reads {SIGNS.words.length} words, {SIGNS.sentences.length} sentences and {still} letters and numbers, and the signer plays {summary.animated} animated signs, each labelled with its review status. Not a
      replacement for a qualified interpreter.
    </>
  );
}

export async function AboutVocabularyStats() {
  await connection();
  const { summary: s, gestures, phrases } = readCounts();
  const numbers = s.byCategory.number?.animated ?? 0;
  const rows: [number, string, string][] = [
    [gestures.length, "basic handshapes", gestures.map((g) => g.label).join(", ")],
    [s.animated, "animated signs", `${numbers} numbers and ${s.animated - numbers} words; ${s.verified} reviewed, the rest unverified prototypes`],
    [s.unsupported, "listed without animation", "letters A–Z, numbers 0 and 6–9, and words awaiting an ISL reference"],
    [phrases, "curated phrases", "short fixed sign sequences"],
  ];
  return (
    <>
      {rows.map(([n, k, d]) => (
        <div key={k} className="rounded-[var(--radius)] bg-canvas p-4">
          <dt className="text-sm text-ink-3">{k}</dt>
          <dd className="font-display text-3xl font-semibold text-ink">{n}</dd>
          <dd className="mt-1 text-xs text-ink-3">{d}</dd>
        </div>
      ))}
    </>
  );
}
