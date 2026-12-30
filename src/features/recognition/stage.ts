import type { CameraStatus } from "@/components/CameraPanel/CameraPanel";
import type { StableState } from "./stabiliser";

// What the Sign to Text page shows about recognition. This only names what the
// camera, the hand tracker and the models report: it never decides or guesses.

export type Stage = "inactive" | "starting" | "unavailable" | "detecting" | "no-hand" | "ready" | "recognising" | "recognised" | "unsure";

export interface StageInput {
  cam: CameraStatus;
  reading: "words" | "letters";
  /** Whether the model for this kind of reading loaded: null while loading. */
  model: boolean | null;
  /** Hands the tracker sees now. */
  hands: number;
  /** No hand has been seen for a few seconds. */
  handsMissing: boolean;
  /** Letters: the stabilised result. */
  state: StableState["kind"];
  /** Letters: the hand is still moving, so nothing is being read yet. */
  moving: boolean;
  /** Words: a movement is being followed. */
  segmenting: boolean;
  /** Words: outcome of a movement that ended a moment ago. */
  outcome: "read" | "not-read" | null;
  /** AI assist is working on a guess. */
  aiReading: boolean;
}

export function stageOf(s: StageInput): Stage {
  if (s.cam === "idle") return "inactive";
  if (s.cam === "requesting" || s.cam === "loading-model") return "starting";
  if (s.cam !== "running" || s.model === false) return "unavailable";
  if (s.model === null) return "starting";
  if (s.reading === "words") {
    if (s.segmenting) return "recognising";
    if (s.outcome === "read") return "recognised";
    if (s.aiReading) return "recognising";
    if (s.outcome === "not-read") return "unsure";
  }
  if (s.hands === 0) return s.handsMissing ? "no-hand" : "detecting";
  if (s.reading === "words") return "ready";
  if (s.state === "recognised") return "recognised";
  if (s.state === "not-recognised" && !s.moving) return "unsure";
  return s.moving ? "ready" : "recognising";
}

/** How many of the four steps (camera, hands, reading, text) are complete. */
export function stepsDone(stage: Stage): number {
  return { inactive: 0, starting: 0, unavailable: 0, detecting: 1, "no-hand": 1, ready: 2, recognising: 2, unsure: 2, recognised: 4 }[stage];
}
