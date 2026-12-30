"use client";

import Link from "next/link";
import * as m from "motion/react-m";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleSlash, Database, ExternalLink, Eye, GraduationCap, Heart, LayoutGrid, List, Search, TriangleExclamationPoint, X } from "lucide-react";
import { SIGN_CLIP_MAP } from "@/animation/timelines/signs";
import { CATEGORY_LABELS, SIGN_CATEGORIES, type SignClip } from "@/animation/types";
import { LessonVideo } from "@/components/LessonVideo";
import { SignThumb } from "@/components/SignThumb";
import { HandGlyph } from "@/components/RecognitionResult/HandGlyph";
import { AUTHORING_BASIS, SignAnimationPlayer } from "@/components/SignAnimationPlayer/SignAnimationPlayer";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/link-button";
import { AnimatedNumber } from "@/components/ui/motion";
import { Badge, Button, CapabilityBadges, Notice, Panel, SegmentedControl, Skeleton, UnsupportedBadge, ValidationBadge } from "@/components/ui/primitives";
import { toast } from "@/components/ui/toast";
import type { SignAnimationRow, VocabularySummary } from "@/lib/api-types";
import { api, useResource } from "@/lib/client-api";
import { LEARNED_SCORE } from "@/features/learning/progress";
import { recordViewed, toggleFavourite, useFavourites, usePractice, useViewed } from "@/features/learning/store";
import { ISLRTC_DICTIONARY_SEARCH, referenceLessonFor } from "./reference";
import { filterEntries, isAnimated, letterIndex, type Availability, type BrowseFilters, type ReviewFilter, type SortOrder } from "./browse";

const CATEGORY_NAME: Record<string, string> = CATEGORY_LABELS;
const hasClip = (id: string) => !!SIGN_CLIP_MAP[id];
const FACE_NAME: Record<string, string> = {
  smile: "smile",
  "brows-up": "raised brows",
  concern: "concern",
  "brows-down": "lowered brows",
  sad: "sad",
  fear: "fear",
  anger: "anger",
  "eyes-closed": "eyes closed",
};

const PAGE = 24;
const DEFAULT_FILTERS: BrowseFilters = { query: "", category: "all", availability: "all", review: "all", letter: null, sort: "category" };

/** Placeholder for an entry without an animation: deliberately not a hand or avatar drawing. */
function NoAnimation({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`flex aspect-[480/420] w-full flex-col items-center justify-center gap-1.5 border-2 border-dashed border-line-strong/70 bg-canvas text-ink-3 ${compact ? "rounded-md" : ""}`}>
      <CircleSlash aria-hidden="true" size={compact ? 16 : 26} />
      {!compact && <span className="text-xs font-semibold">No animation</span>}
    </div>
  );
}

/** /vocabulary?sign=<id> opens that sign. Next keeps visited pages mounted, so a new link has to start the page afresh (key). */
export function VocabularyBrowser() {
  const linked = useSearchParams().get("sign");
  return <Browser key={linked} linked={linked} />;
}

function Browser({ linked }: { linked: string | null }) {
  const vocab = useResource(api.vocabulary);
  const [f, setF] = useState<BrowseFilters>(DEFAULT_FILTERS);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [selected, setSelected] = useState<string>(linked ?? "hello");
  const [mine, setMine] = useState<"all" | "favourites" | "practised">("all");
  const favourites = useFavourites();
  const viewed = useViewed();
  const practice = usePractice();
  const previewRef = useRef<HTMLDivElement>(null);
  const set = <K extends keyof BrowseFilters>(k: K, v: BrowseFilters[K]) => setF((p) => ({ ...p, [k]: v }));
  const entries = useMemo(() => vocab.data?.signs ?? [], [vocab.data]);
  const byId = useMemo(() => Object.fromEntries(entries.map((s) => [s.id, s])) as Record<string, SignAnimationRow>, [entries]);
  const visible = useMemo(
    () => filterEntries(entries, f, hasClip).filter((s) => mine === "all" || (mine === "favourites" ? favourites.includes(s.id) : !!practice[s.id])),
    [entries, f, mine, favourites, practice],
  );
  const [limit, setLimit] = useState(PAGE);
  const page = visible.slice(0, limit);
  const recentlyViewed = viewed.filter((id) => byId[id] && id !== selected).slice(0, 6);

  useEffect(() => {
    if (linked) recordViewed(linked);
  }, [linked]);
  const letters = useMemo(() => letterIndex(entries, hasClip), [entries]);
  const summary = vocab.data?.summary;
  const sel = byId[selected];
  const selClip = sel && isAnimated(sel, hasClip) ? SIGN_CLIP_MAP[selected] : undefined;
  const clips = useMemo(() => (selClip ? [selClip] : []), [selClip]);
  const filtered = mine !== "all" || JSON.stringify(f) !== JSON.stringify(DEFAULT_FILTERS);
  const reset = () => {
    setF(DEFAULT_FILTERS);
    setMine("all");
  };

  const view = (id: string) => {
    setSelected(id);
    recordViewed(id);
    if (window.matchMedia("(max-width: 1023px)").matches) previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (vocab.error)
    return (
      <Notice tone="bad" icon={TriangleExclamationPoint} title="Could not load the vocabulary">
        {vocab.error}. Make sure the app was started with <code className="font-mono">npm run dev</code> or <code className="font-mono">npm start</code>.{" "}
        <button className="font-semibold text-primary underline" onClick={vocab.reload}>
          Retry
        </button>
      </Notice>
    );

  const loading = vocab.loading && !vocab.data;

  return (
    <div className="space-y-10">
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-3">
            <div className="group relative min-w-[14rem] flex-1 transition-transform duration-300 focus-within:scale-[1.012]">
              <Search aria-hidden="true" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3 transition-[color,transform] duration-300 group-focus-within:scale-110 group-focus-within:text-primary" />
              <label htmlFor="sb-vsearch" className="sr-only">
                Search the vocabulary
              </label>
              <input
                id="sb-vsearch"
                type="search"
                value={f.query}
                onChange={(e) => set("query", e.target.value)}
                placeholder="Search signs"
                className="h-14 w-full rounded-2xl border-2 border-line-strong bg-surface pl-12 pr-4 text-lg text-ink transition-[border-color,box-shadow] duration-300 placeholder:text-ink-3 hover:border-ink-3 focus:border-primary focus:shadow-[0_18px_40px_-20px_var(--primary)] focus:outline-none"
              />
            </div>
            <div role="radiogroup" aria-label="Layout" className="hidden rounded-[var(--radius)] bg-subtle p-1 sm:inline-flex">
              {(
                [
                  ["grid", LayoutGrid, "Grid view"],
                  ["list", List, "List view"],
                ] as const
              ).map(([v, I, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={layout === v}
                  aria-label={label}
                  title={label}
                  onClick={() => setLayout(v)}
                  className={`flex size-9 items-center justify-center rounded-[7px] ${layout === v ? "bg-surface text-ink shadow-[0_1px_2px_rgb(24_28_110/0.12)]" : "text-ink-3 hover:text-ink"}`}
                >
                  <I aria-hidden="true" size={18} />
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <SegmentedControl
              label="Which signs"
              value={mine}
              onChange={setMine}
              options={[
                { value: "all", label: "All signs" },
                { value: "favourites", label: `Favourites${favourites.length ? ` (${favourites.length})` : ""}` },
                { value: "practised", label: "Practised" },
              ]}
            />
          </div>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Categories">
            {(["all", ...SIGN_CATEGORIES] as const).map((c) => {
              const n = c === "all" ? summary?.animated : summary?.byCategory[c]?.animated;
              const on = f.category === c;
              return (
                <li key={c}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("category", c)}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-[color,background-color,border-color,transform] duration-200 active:scale-95 ${on ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface text-ink-2 hover:border-primary hover:text-primary"}`}
                  >
                    {c === "all" ? "All categories" : CATEGORY_LABELS[c]}
                    {n !== undefined && (
                      <span className="tabular-nums opacity-75" title="Signs with an animation">
                        {n}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-5">
            <LetterIndex buckets={letters} value={f.letter} onChange={(l) => set("letter", l)} />
          </div>
          <details className="mt-3">
            <summary className="w-fit cursor-pointer py-1.5 text-sm font-semibold text-primary">More filters: camera, review, sort order</summary>
            <div className="card mt-2 space-y-4 p-4 sm:p-5">
              <div>
                <label className="sr-only" htmlFor="sb-vsort">
                  Sort order
                </label>
                <select id="sb-vsort" value={f.sort} onChange={(e) => set("sort", e.target.value as SortOrder)} className={selectClass}>
                  <option value="category">Sort by category</option>
                  <option value="az">Sort A–Z</option>
                </select>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <SegmentedControl<Availability>
                  size="sm"
                  label="Availability"
                  value={f.availability}
                  onChange={(v) => set("availability", v)}
                  options={[
                    { value: "all", label: "All" },
                    { value: "animated", label: "Animated" },
                    { value: "camera", label: "Camera" },
                    { value: "unsupported", label: "Unsupported" },
                  ]}
                />
                <SegmentedControl<ReviewFilter>
                  size="sm"
                  label="Review status"
                  value={f.review}
                  onChange={(v) => set("review", v)}
                  options={[
                    { value: "all", label: "Any review" },
                    { value: "verified", label: "Reviewed" },
                    { value: "unverified", label: "Unverified" },
                  ]}
                />
              </div>
            </div>
          </details>
          {recentlyViewed.length > 0 && !filtered && (
            <section className="mt-6" aria-labelledby="viewed-h">
              <h2 id="viewed-h" className="text-sm font-semibold text-ink-2">
                Recently viewed
              </h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {recentlyViewed.map((id) => (
                  <li key={id}>
                    <button type="button" onClick={() => view(id)} className="inline-flex h-10 items-center rounded-full bg-primary-soft px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary hover:text-on-primary">
                      {byId[id].label}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-4 flex min-h-6 items-center justify-between gap-3 text-sm text-ink-3" aria-live="polite">
            {loading ? (
              <span>Loading from the local database…</span>
            ) : (
              <span>
                Found <b className="text-ink">{visible.length}</b> of {summary?.total ?? entries.length} entries
                {f.letter ? ` starting with “${f.letter}”` : ""}
              </span>
            )}
            {filtered && (
              <button type="button" onClick={reset} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                <X aria-hidden="true" size={14} /> Reset filters
              </button>
            )}
          </div>

          {loading ? (
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className="card p-2">
                  <Skeleton className="aspect-[480/420] w-full" />
                  <Skeleton className="mx-2 mb-2 mt-3 h-4 w-2/3" />
                </li>
              ))}
            </ul>
          ) : visible.length === 0 ? (
            <EmptyState
              className="mt-4"
              hand={mine === "favourites" ? "open" : "flat"}
              title={mine === "favourites" && !favourites.length ? "No favourites yet" : mine === "practised" && !Object.keys(practice).length ? "Nothing practised yet" : "No signs match these filters"}
              actions={<Button onClick={reset}>Show all signs</Button>}
            >
              {mine === "favourites" && !favourites.length ? "Press the heart on a sign to keep it here." : mine === "practised" && !Object.keys(practice).length ? "Signs you check on the Learn page show up here with your best score." : "Try another word, letter or category."}
            </EmptyState>
          ) : layout === "grid" ? (
            <ul className="stagger mt-4 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
              {page.map((s) => {
                const c = SIGN_CLIP_MAP[s.id];
                const animated = isAnimated(s, hasClip);
                const active = s.id === selected;
                return (
                  <li key={s.id}>
                    <article
                      className={`sign-card card card-lift flex h-full flex-col overflow-hidden ${active ? "!border-primary ring-1 ring-primary" : ""}`}
                    >
                      <div className="relative bg-stage">
                        {animated && c ? <SignThumb clip={c} /> : <NoAnimation />}
                        <FavouriteButton sign={s} on={favourites.includes(s.id)} className="absolute right-2 top-2 bg-surface/90" />
                      </div>
                      <div className="flex flex-1 flex-col p-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className={`font-display font-semibold ${animated ? "text-ink" : "text-ink-2"}`}>{s.label}</h3>
                          <span className="font-mono text-xs text-ink-3">{s.gloss}</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {animated ? <ValidationBadge status={s.validation_status} /> : <UnsupportedBadge reason={s.unsupported_reason} />}
                          <CapabilityBadges animation={animated} recognition={!!s.recognition_supported} />
                        </div>
                        <p className="mt-2 line-clamp-2 text-sm leading-snug text-ink-2">{s.description}</p>
                        <p className="mt-1.5 text-xs text-ink-3">
                          {CATEGORY_NAME[s.category]}
                          {animated && s.hands_required === 2 ? " · two hands" : ""}
                          {practice[s.id] ? ` · best ${practice[s.id].best}%` : ""}
                        </p>
                        <div className="mt-auto pt-3">
                          <Button size="sm" variant={active ? "primary" : "secondary"} icon={Eye} className="w-full" aria-pressed={active} onClick={() => view(s.id)}>
                            {active ? "Viewing" : animated ? "View sign" : "Details"}
                          </Button>
                        </div>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="mt-4 divide-y divide-line card">
              {page.map((s) => {
                const c = SIGN_CLIP_MAP[s.id];
                const animated = isAnimated(s, hasClip);
                const active = s.id === selected;
                return (
                  <li key={s.id} className={`flex items-center gap-3 px-3 py-2 ${active ? "bg-primary-soft/60" : ""}`}>
                    <div className="w-16 shrink-0 overflow-hidden rounded-md bg-stage">{animated && c ? <SignThumb clip={c} /> : <NoAnimation compact />}</div>
                    <div className="min-w-0 flex-1">
                      <p className={`font-semibold ${animated ? "text-ink" : "text-ink-2"}`}>
                        {s.label} <span className="ml-1 font-mono text-xs font-normal text-ink-3">{s.gloss}</span>
                      </p>
                      <p className="text-xs text-ink-3">
                        {CATEGORY_NAME[s.category]}
                        {animated && s.hands_required === 2 ? " · two hands" : ""}
                      </p>
                    </div>
                    <span className="hidden flex-wrap justify-end gap-1 md:flex">
                      <CapabilityBadges animation={animated} recognition={!!s.recognition_supported} />
                    </span>
                    <span className="hidden sm:block">{animated ? <ValidationBadge status={s.validation_status} /> : <UnsupportedBadge reason={s.unsupported_reason} />}</span>
                    <FavouriteButton sign={s} on={favourites.includes(s.id)} />
                    <Button size="sm" variant={active ? "primary" : "ghost"} icon={Eye} aria-pressed={active} onClick={() => view(s.id)}>
                      <span className="hidden sm:inline">{active ? "Viewing" : animated ? "View" : "Details"}</span>
                      <span className="sr-only sm:hidden">View {s.label}</span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {!loading && visible.length > limit && (
            <div className="mt-6 text-center">
              <Button size="lg" onClick={() => setLimit((n) => n + PAGE)}>
                Show {Math.min(PAGE, visible.length - limit)} more signs
              </Button>
            </div>
          )}
        </div>

        <div className="min-w-0 lg:col-span-5" ref={previewRef}>
          <div className="scroll-mt-24 lg:sticky lg:top-8">
            <h2 className="mb-3 text-sm font-semibold text-ink-3">Sign details</h2>
            {loading ? (
              <Skeleton className="aspect-[480/480] w-full rounded-[20px]" />
            ) : sel && selClip ? (
              <>
                <SignAnimationPlayer key={selected} clips={clips} meta={byId} showDetails={false} />
                <SignActions sign={sel} favourite={favourites.includes(sel.id)} best={practice[sel.id]?.best} />
                <SignDetails sign={sel} clip={selClip} />
                <ISLReferencePanel sign={sel} />
                <ReviewForm key={`${selected}-${sel.validation_status}`} sign={sel} onSaved={vocab.reload} />
              </>
            ) : sel ? (
              <>
                <UnsupportedDetails sign={sel} />
                <ISLReferencePanel sign={sel} />
              </>
            ) : (
              <p className="text-ink-3">Select an entry to see its details.</p>
            )}
          </div>
        </div>
      </div>

      {summary && <SummaryStrip s={summary} />}

      {vocab.data && (
        <div className="grid gap-10 border-t border-line pt-10 lg:grid-cols-2">
          <section aria-labelledby="phr-h">
            <h2 id="phr-h" className="text-xl font-semibold text-ink">
              Curated phrases
            </h2>
            <p className="mt-1 text-sm text-ink-3">
              Fixed sign sequences. English word order is not assumed to be ISL grammar. Authors and reviewers: see the{" "}
              <Link href="/vocabulary/handshapes" className="font-semibold text-primary underline">
                rig reference
              </Link>{" "}
              for every handshape and expression the signer can draw.
            </p>
            <ul className="mt-4 divide-y divide-line card">
              {vocab.data.phrases.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <span className="font-semibold text-ink">“{p.phrase}”</span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-sm text-ink-2">{p.sequence.map((id) => SIGN_CLIP_MAP[id]?.gloss ?? id).join(" + ")}</span>
                    <ValidationBadge status={p.validation_status} />
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="rec-h">
            <h2 id="rec-h" className="text-xl font-semibold text-ink">
              Recognisable by the camera
            </h2>
            <p className="mt-1 text-sm text-ink-3">
              Static handshapes used by Sign to Text. This list is separate from the animation library: an animated sign is not recognisable unless it appears here.
            </p>
            <ul className="mt-4 divide-y divide-line card">
              {vocab.data.gestures.map((g) => (
                <li key={g.id} className="flex items-center gap-3 px-4 py-2.5">
                  <HandGlyph gesture={g.id} size={36} />
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{g.label}</p>
                    <p className="text-sm text-ink-3">{g.description}</p>
                  </div>
                  <span className="ml-auto">
                    <Badge tone={g.enabled ? "primary" : "neutral"}>{g.enabled ? "Enabled" : "Off"}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

const selectClass =
  "h-10 rounded-[var(--radius)] border border-line-strong bg-surface px-3 text-sm font-semibold text-ink hover:border-ink-3 focus:border-primary focus:outline-none";

function SummaryStrip({ s }: { s: VocabularySummary }) {
  const tiles: [number, string, string][] = [
    [s.total, "Entries", "Everything listed, with or without an animation"],
    [s.animated, "With animation", "Can be played in Text to Sign"],
    [s.recognisable, "Camera-recognisable", "Linked to an enabled webcam gesture"],
    [s.verified, "Reviewed", "Animations checked against an ISL reference"],
    [s.unverified, "Unverified animations", "Prototype animations awaiting review"],
    [s.unsupported, "Unsupported", `No animation (${s.retired} retired)`],
  ];
  return (
    <section aria-labelledby="sum-h">
      <h2 id="sum-h" className="mb-4 text-xl font-semibold text-ink">
        What is in the vocabulary
      </h2>
      <dl className="card grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 sm:p-6 lg:grid-cols-6">
        {tiles.map(([n, label, hint]) => (
          <div key={label}>
            <dt className="text-xs font-semibold text-ink-3">{label}</dt>
            <dd className="font-display text-2xl font-semibold text-ink">
              <AnimatedNumber value={n} />
            </dd>
            <dd className="text-xs leading-snug text-ink-3">{hint}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-3">
        <Database aria-hidden="true" size={13} /> Counts come from the local SQLite database. Animation, camera recognition and review are separate: none implies another.
      </p>
    </section>
  );
}

function LetterIndex({ buckets, value, onChange }: { buckets: ReturnType<typeof letterIndex>; value: string | null; onChange: (l: string | null) => void }) {
  return (
    <nav aria-labelledby="az-h">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="az-h" className="text-sm font-semibold text-ink">
          Browse A–Z
        </h2>
        <p className="text-xs text-ink-3">The number under each letter counts entries that have an animation. This is a browsing index, not the fingerspelling alphabet: no fingerspelling letter is animated yet.</p>
      </div>
      <ul className="mt-2 flex flex-wrap gap-1">
        <li>
          <button
            type="button"
            aria-pressed={value === null}
            onClick={() => onChange(null)}
            className={`flex h-12 min-w-12 flex-col items-center justify-center rounded-lg border px-2 text-sm font-semibold ${value === null ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface text-ink hover:border-ink-3"}`}
          >
            All
          </button>
        </li>
        {buckets.map((b) => {
          const active = value === b.letter;
          const none = b.animated === 0;
          return (
            <li key={b.letter}>
              <button
                type="button"
                aria-pressed={active}
                disabled={b.total === 0}
                onClick={() => onChange(active ? null : b.letter)}
                aria-label={`${b.letter}: ${b.animated} with animation, ${b.total} entries`}
                title={`${b.animated} with animation · ${b.total} entries`}
                className={`flex h-12 w-9 flex-col items-center justify-center rounded-lg border leading-none transition-colors disabled:opacity-30 ${
                  active
                    ? "border-primary bg-primary text-on-primary"
                    : none
                      ? "border-dashed border-line-strong bg-canvas text-ink-3 hover:border-ink-3"
                      : "border-line-strong bg-surface text-ink hover:border-primary"
                }`}
              >
                <span className="text-sm font-semibold">{b.letter}</span>
                <span className={`mt-1 font-mono text-[0.65rem] ${active ? "text-on-primary/85" : none ? "text-ink-3" : "text-primary"}`}>{none ? "–" : b.animated}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function FavouriteButton({ sign, on, className = "" }: { sign: SignAnimationRow; on: boolean; className?: string }) {
  const label = on ? `Remove ${sign.label} from favourites` : `Add ${sign.label} to favourites`;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => toast(toggleFavourite(sign.id) ? `${sign.label} added to favourites` : `${sign.label} removed from favourites`, on ? "info" : "ok")}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors ${on ? "text-[#e0315f]" : "text-ink-3 hover:text-[#e0315f]"} ${className}`}
    >
      {/* the beat only follows a press: hearts already on stay still when the page opens */}
      <m.span initial={false} animate={{ scale: on ? [1, 1.45, 0.9, 1] : 1 }} whileTap={{ scale: 0.75 }} transition={{ duration: 0.45 }} className="flex">
        <Heart aria-hidden="true" size={20} fill={on ? "currentColor" : "none"} />
      </m.span>
    </button>
  );
}

function SignActions({ sign, favourite, best }: { sign: SignAnimationRow; favourite: boolean; best?: number }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <LinkButton href={`/practice?sign=${encodeURIComponent(sign.id)}`} icon={GraduationCap}>
        Practise {sign.label}
      </LinkButton>
      <FavouriteButton sign={sign} on={favourite} className="border border-line-strong bg-surface" />
      {best !== undefined && (
        <span className="text-sm text-ink-3">
          Your best: {best}%{best >= LEARNED_SCORE ? ", learned" : ""}
        </span>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_1fr] gap-3 py-2">
      <dt className="text-sm font-semibold text-ink-2">{label}</dt>
      <dd className="text-sm text-ink-2">{children}</dd>
    </div>
  );
}


function ISLReferencePanel({ sign }: { sign: SignAnimationRow }) {
  const lesson = referenceLessonFor(sign);
  const dictionaryUrl = `${ISLRTC_DICTIONARY_SEARCH}${encodeURIComponent(sign.label)}`;
  return (
    <section className="mt-4 card p-4" aria-labelledby="isl-reference-heading">
      <div className="flex items-center gap-2">
        <Eye aria-hidden="true" size={17} className="text-primary" />
        <h3 id="isl-reference-heading" className="font-semibold text-ink">ISL reference video</h3>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ink-3">
        References are learning material, not training samples. The current webcam model does not learn from an embedded video.
      </p>
      {lesson ? (
        <div className="mt-3">
          <div className="mb-2 text-sm font-semibold text-ink">{lesson.title}</div>
          <LessonVideo key={lesson.videoId} lesson={lesson} />
          <p className="mt-2 text-xs text-ink-3">{lesson.source}. {lesson.note}</p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-2">
          No exact-word video has been matched in this project yet. Open the official ISLRTC dictionary result for this word to find its recorded sign.
        </p>
      )}
      <a
        className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline underline-offset-2 hover:text-primary/80"
        href={dictionaryUrl}
        target="_blank"
        rel="noreferrer"
      >
        Search “{sign.label}” in the official ISLRTC dictionary
        <ExternalLink aria-hidden="true" size={14} className="inline" />
      </a>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
        The dictionary is maintained by ISLRTC, Government of India. Confirm the exact entry and regional variation before treating it as the canonical sign for recognition or animation.
      </p>
    </section>
  );
}

function SignDetails({ sign, clip }: { sign: SignAnimationRow; clip: SignClip }) {
  const faces = sign.non_manual ? sign.non_manual.split(",").map((x) => FACE_NAME[x] ?? x).join(", ") : "none";
  return (
    <Panel as="div" className="mt-5 px-5 py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-lg font-semibold text-ink">{sign.label}</h3>
        <span className="font-mono text-sm text-ink-3">{sign.gloss}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <ValidationBadge status={sign.validation_status} />
        <CapabilityBadges animation recognition={!!sign.recognition_supported} />
      </div>
      <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-2">{sign.description}</p>
      <p className="mt-2 text-xs text-ink-3">For slow replay choose 0.25× or Slow; the round arrow replays from the start.</p>
      <dl className="mt-3 divide-y divide-line border-t border-line">
        <Row label="Category">{CATEGORY_NAME[sign.category]}</Row>
        <Row label="Movement">{sign.motion === "dynamic" ? "Movement is part of the sign" : "Held handshape"}</Row>
        <Row label="Hands">{sign.hands_required === 2 ? "Two hands" : "One hand"}</Row>
        <Row label="Facial expression">{faces}</Row>
        <Row label="Camera recognition">
          {sign.recognition_supported ? `Yes: webcam gesture “${sign.recognition_class_id}”` : "No. This sign is animation only."}
        </Row>
        <Row label="Review status">{sign.validation_status === "verified" ? `Reviewed${sign.reviewed_at ? ` on ${sign.reviewed_at} UTC` : ""}` : "Unverified prototype: not checked against an ISL reference"}</Row>
        <Row label="Authoring basis">
          {AUTHORING_BASIS[clip.authoringBasis]}
          {clip.sourceNote && <span className="mt-1 block text-ink-3">Source: {clip.sourceNote}</span>}
        </Row>
        <Row label="Reference">{sign.reference_source || "None recorded yet"}</Row>
        <Row label="Reviewer">{sign.reviewed_by || "None recorded yet"}</Row>
        <Row label="Notes">{sign.reference_note || "—"}</Row>
      </dl>
    </Panel>
  );
}

function UnsupportedDetails({ sign }: { sign: SignAnimationRow }) {
  return (
    <Panel as="div" className="overflow-hidden">
      <div className="bg-stage p-4">
        <NoAnimation />
      </div>
      <div className="px-5 py-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-lg font-semibold text-ink">{sign.label}</h3>
          <span className="font-mono text-sm text-ink-3">{sign.gloss}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          <UnsupportedBadge reason={sign.unsupported_reason} />
          <CapabilityBadges animation={false} recognition={!!sign.recognition_supported} />
        </div>
        <dl className="mt-3 divide-y divide-line border-t border-line">
          <Row label="Category">{CATEGORY_NAME[sign.category]}</Row>
          <Row label="Why unsupported">{sign.description}</Row>
          <Row label="What is needed">
            {sign.unsupported_reason === "retired"
              ? "Its own ISL reference, then a new animation and a review."
              : "A citable ISL reference to author from (for example an ISLRTC dictionary entry), then a review by an ISL-competent person."}
          </Row>
          <Row label="In Text to Sign">The word is skipped with this explanation. No other sign is substituted.</Row>
        </dl>
      </div>
    </Panel>
  );
}

const inputClass = "mt-1.5 w-full rounded-[var(--radius)] border border-line-strong bg-surface p-3 text-sm text-ink focus:border-primary focus:outline-none";

function ReviewForm({ sign, onSaved }: { sign: SignAnimationRow; onSaved: () => void }) {
  const [status, setStatus] = useState(sign.validation_status);
  const [source, setSource] = useState(sign.reference_source);
  const [reviewer, setReviewer] = useState(sign.reviewed_by);
  const [note, setNote] = useState(sign.reference_note);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.updateSign(sign.id, { validation_status: status, reference_note: note, reference_source: source, reviewed_by: reviewer });
      toast(`Review for “${sign.label}” saved`);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel as="div" className="mt-5">
      <details>
        <summary className="flex h-12 cursor-pointer list-none items-center px-5 text-sm font-semibold text-ink">Record an ISL review for “{sign.label}”</summary>
        <div className="space-y-4 border-t border-line px-5 py-5">
          <p className="text-sm leading-relaxed text-ink-2">
            Mark a sign as reviewed only after comparing it with a reliable ISL reference (for example the ISLRTC dictionary) or confirming it with an ISL-competent person. A
            review applies to this exact animation: if the animation is later changed, the sign returns to unverified.
          </p>
          <SegmentedControl
            label="Review status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "unverified", label: "Unverified" },
              { value: "verified", label: "Reviewed" },
            ]}
          />
          <div>
            <label htmlFor="sb-src" className="text-sm font-semibold text-ink">
              Reference source
            </label>
            <input id="sb-src" value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. ISLRTC ISL dictionary, entry and link" className={inputClass} />
          </div>
          <div>
            <label htmlFor="sb-rev" className="text-sm font-semibold text-ink">
              Reviewer
            </label>
            <input id="sb-rev" value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Name of the ISL-competent reviewer" className={inputClass} />
            <p className="mt-1 text-xs text-ink-3">A source or a reviewer is required to mark the sign as reviewed.</p>
          </div>
          <div>
            <label htmlFor="sb-note" className="text-sm font-semibold text-ink">
              Notes
            </label>
            <textarea
              id="sb-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              aria-invalid={!!error}
              aria-describedby={error ? "sb-note-err" : undefined}
              className={inputClass}
            />
            {error && (
              <p id="sb-note-err" role="alert" className="mt-1 flex items-center gap-1.5 text-sm text-bad">
                <TriangleExclamationPoint aria-hidden="true" size={15} /> {error}
              </p>
            )}
          </div>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save review"}
          </Button>
        </div>
      </details>
    </Panel>
  );
}
