import type { SignClip } from "@/animation/types";

// Shapes exchanged between the AI route handlers and the browser.

export interface AiStatus {
  enabled: boolean;
  model: string;
  languages: Record<string, string>;
}

export interface AiTranscription {
  text: string;
  spokenLanguage: string;
}

export interface AiSignItem {
  word: string;
  gloss: string;
  /** library: curated clip · learned: generated earlier and stored · new: generated now · missing: no usable animation */
  source: "library" | "learned" | "new" | "missing";
  description: string;
  confidence: "high" | "medium" | "low";
  clipId?: string;
  clip?: SignClip;
}

export interface AiTextToSign {
  glossOrder: string;
  signs: AiSignItem[];
  notes: string;
}

export interface AiRecognition {
  text: string;
  gloss: string;
  confidence: number;
  alternatives: string[];
  handsVisible: boolean;
  notes: string;
}

export interface AiCoachAspect {
  aspect: "handshape" | "location" | "movement" | "palm orientation" | "facial expression" | "other";
  status: "good" | "fix";
  feedback: string;
}

export interface AiCoaching {
  verdict: "correct" | "almost" | "try-again" | "no-sign-seen";
  score: number;
  seenDescription: string;
  aspects: AiCoachAspect[];
  topTip: string;
  encouragement: string;
}

export interface LearnedSign {
  language: string;
  gloss: string;
  word: string;
  uses: number;
  created_at: string;
  clip: SignClip;
}
