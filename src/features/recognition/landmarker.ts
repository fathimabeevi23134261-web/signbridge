"use client";

import { useSyncExternalStore } from "react";
import type { HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";

// Loads MediaPipe Hand Landmarker from files served by this app
// (public/mediapipe/...). Nothing is fetched from a CDN.

export type ModelStatus = "idle" | "loading" | "ready" | "error";

let pending: Promise<HandLandmarker> | null = null;
let status: ModelStatus = "idle";
const listeners = new Set<() => void>();
function setStatus(s: ModelStatus) {
  status = s;
  listeners.forEach((l) => l());
}

/** Real readiness of the local hand model, for status indicators. */
export function useModelStatus(): ModelStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => "idle",
  );
}

export function loadHandLandmarker(): Promise<HandLandmarker> {
  if (!pending) {
    setStatus("loading");
    pending = (async () => {
      const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      const make = (delegate: "GPU" | "CPU") =>
        HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: "/mediapipe/models/hand_landmarker.task", delegate },
          runningMode: "VIDEO",
          numHands: 2,
          // Keep these equal to scripts/extract-dynamic.mjs: the moving-sign model was trained on hands read this way.
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      try {
        return await make("GPU");
      } catch {
        return await make("CPU");
      }
    })().then(
      (lm) => {
        setStatus("ready");
        return lm;
      },
      (e) => {
        pending = null; // allow retry
        setStatus("error");
        throw e;
      },
    );
  }
  return pending;
}

let body: Promise<PoseLandmarker> | null = null;

/** Finds the nose and shoulders, so that the sign models know where on the body a hand is. */
export function loadPoseLandmarker(): Promise<PoseLandmarker> {
  body ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const make = (delegate: "GPU" | "CPU") =>
      PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: "/mediapipe/models/pose_landmarker_lite.task", delegate }, runningMode: "VIDEO", numPoses: 1 });
    try {
      return await make("GPU");
    } catch {
      return await make("CPU");
    }
  })().catch((e) => {
    body = null;
    throw e;
  });
  return body;
}
