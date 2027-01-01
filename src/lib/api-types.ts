// Shapes returned by the local API (shared by server routes and client).

export interface GestureClassRow {
  id: string;
  label: string;
  category: string;
  description: string;
  enabled: number;
  motion: "static" | "dynamic";
  hands_required: number;
}

/**
 * One vocabulary entry. Three capabilities are reported separately and never
 * imply one another: animation_supported, recognition_supported, validation_status.
 */
export interface SignAnimationRow {
  id: string;
  label: string;
  gloss: string;
  category: string;
  description: string;
  motion: "static" | "dynamic";
  hands_required: number;
  /** Comma-separated facial states the animation uses (drawing states, not verified grammar). */
  non_manual: string;
  animation_supported: number;
  /** '' when animated; otherwise why there is no animation. */
  unsupported_reason: "" | "awaiting-reference" | "retired";
  /** Linked webcam gesture class, if any. */
  recognition_class_id: string | null;
  /** 1 only if the linked gesture class exists and is enabled. */
  recognition_supported: number;
  /** Where the animation's movement came from. Not a review. */
  authoring_basis: "legacy" | "iconic" | "recalled" | "illustrated" | "none";
  validation_status: "unverified" | "verified";
  reference_note: string;
  /** e.g. an ISLRTC dictionary entry or other citable reference. */
  reference_source: string;
  reviewed_by: string;
  reviewed_at: string | null;
}

export interface PhraseRow {
  id: string;
  phrase: string;
  sequence: string[];
  validation_status: "unverified" | "verified";
  reference_note: string;
}

export interface VocabularyCounts {
  total: number;
  animated: number;
  unsupported: number;
  retired: number;
  recognisable: number;
  /** animated entries that have been reviewed */
  verified: number;
  /** animated entries not yet reviewed */
  unverified: number;
}

export interface VocabularySummary extends VocabularyCounts {
  byCategory: Record<string, VocabularyCounts>;
}

export interface VocabularyResponse {
  gestures: GestureClassRow[];
  signs: SignAnimationRow[];
  phrases: PhraseRow[];
  /** Counts computed by SQLite. */
  summary: VocabularySummary;
}

export interface HistoryRow {
  id: number;
  event_type: "recognition" | "text_to_sign";
  predicted_label: string | null;
  confidence: number | null;
  corrected_label: string | null;
  input_text: string | null;
  classifier: string | null;
  created_at: string;
}

export interface SampleRow {
  id: number;
  class_id: string;
  features: number[];
  source: string;
  session_id: string;
  created_at: string;
}

/** One run of a scheduled task. Times are ISO 8601 in UTC. */
export interface JobRun {
  job_id: string;
  /** The time slot this run belongs to; it runs at most once per slot. */
  scheduled_for: string;
  status: "running" | "success" | "failed";
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  attempts: number;
  detail: string | null;
  error: string | null;
}

/** Label used for "this was not one of the supported gestures". */
export const NONE_LABEL = "none";
/** Label used when the recogniser declined to predict. */
export const UNKNOWN_LABEL = "unknown";
