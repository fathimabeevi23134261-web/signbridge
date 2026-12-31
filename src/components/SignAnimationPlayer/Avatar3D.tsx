"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Vector3 } from "three";
import type { Pose3D } from "@/animation/three/pose3d";
import { SignerScene, type CameraPreset, type Character } from "@/animation/three/SignerScene";

export interface Avatar3DApi {
  zoom: (factor: number) => void;
}

/**
 * WebGL view of the 3D signer. The scene is built once; every pose update
 * only moves bones. Dragging orbits the camera; presets come from the parent.
 * Loaded with next/dynamic (no SSR) so three.js stays out of other pages.
 */
export default function Avatar3D({
  pose,
  trail,
  mirrored,
  preset,
  animateCamera,
  label,
  apiRef,
  onError,
  character = "signer",
  onReady,
}: {
  pose: Pose3D;
  trail: { points: Vector3[]; progress: number } | null;
  mirrored: boolean;
  preset: CameraPreset;
  animateCamera: boolean;
  label: string;
  apiRef?: RefObject<Avatar3DApi | null>;
  onError: (message: string) => void;
  character?: Character;
  /** the character has loaded and is about to be drawn */
  onReady?: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SignerScene | null>(null);
  const latest = useRef({ pose, trail, mirrored, preset, onError, onReady });
  useEffect(() => {
    latest.current = { pose, trail, mirrored, preset, onError, onReady };
  });

  useEffect(() => {
    const el = canvas.current;
    const box = wrap.current;
    if (!el || !box) return;
    let s: SignerScene;
    try {
      s = new SignerScene(el, (message) => latest.current.onError(message), character, () => latest.current.onReady?.());
    } catch (e) {
      latest.current.onError(e instanceof Error ? e.message : String(e));
      return;
    }
    scene.current = s;
    if (apiRef) apiRef.current = { zoom: (f) => s.zoom(f) };
    const { pose: p, trail: t, mirrored: m, preset: pr } = latest.current;
    s.setPreset(pr, false);
    s.setMirrored(m);
    s.setPose(p);
    s.setTrail(t?.points ?? null, t?.progress ?? 0);
    const ro = new ResizeObserver(([entry]) => s.resize(entry.contentRect.width, entry.contentRect.height));
    ro.observe(box);
    const lost = (ev: Event) => {
      ev.preventDefault();
      latest.current.onError("The graphics context was lost");
    };
    el.addEventListener("webglcontextlost", lost);
    return () => {
      ro.disconnect();
      el.removeEventListener("webglcontextlost", lost);
      if (apiRef) apiRef.current = null;
      s.dispose();
      scene.current = null;
    };
  }, [apiRef, character]);

  useEffect(() => {
    scene.current?.setPose(pose);
  }, [pose]);
  useEffect(() => {
    scene.current?.setTrail(trail?.points ?? null, trail?.progress ?? 0);
  }, [trail]);
  useEffect(() => {
    scene.current?.setMirrored(mirrored);
  }, [mirrored]);
  useEffect(() => {
    scene.current?.setPreset(preset, animateCamera);
  }, [preset, animateCamera]);

  return (
    // touch-pan-y: vertical swipes still scroll the page; horizontal drags turn the signer
    <div ref={wrap} className="relative aspect-[480/420] w-full touch-pan-y select-none">
      <canvas ref={canvas} className="block h-full w-full cursor-grab active:cursor-grabbing" role="img" aria-label={label} />
    </div>
  );
}
