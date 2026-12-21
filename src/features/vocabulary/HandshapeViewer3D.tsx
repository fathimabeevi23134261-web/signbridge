"use client";

import dynamic from "next/dynamic";
import { useId, useMemo, useState, useSyncExternalStore } from "react";
import { FACING_YAW, jointsForShape } from "@/animation/three/kinematics";
import type { Pose3D } from "@/animation/three/pose3d";
import type { CameraPreset } from "@/animation/three/SignerScene";
import { HAND_SHAPES } from "@/animation/hand-poses/shapes";
import type { Facing } from "@/animation/types";
import { SegmentedControl } from "@/components/ui/primitives";

const Avatar3D = dynamic(() => import("@/components/SignAnimationPlayer/Avatar3D"), {
  ssr: false,
  loading: () => (
    <div className="flex aspect-[480/420] w-full items-center justify-center text-sm text-ink-3" role="status">
      Loading the 3D hand…
    </div>
  ),
});

const noop = () => () => {};
function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const q = window.matchMedia("(prefers-reduced-motion: reduce)");
      q.addEventListener("change", cb);
      return () => q.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * One handshape on the 3D hand, from any angle. A drawing reference, like the
 * rest of this page: the rig being able to form a shape says nothing about
 * whether a sign using it is correct ISL.
 */
export function HandshapeViewer3D() {
  const shapes = useMemo(() => Object.values(HAND_SHAPES), []);
  const [shape, setShape] = useState(shapes[0]?.id ?? "flat");
  const [facing, setFacing] = useState<Facing>("palm");
  const [preset, setPreset] = useState<CameraPreset>("threeQuarter");
  const [error, setError] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const mounted = useMounted();
  const selectId = useId();

  const pose = useMemo<Pose3D>(
    () => ({
      view: "closeup",
      right: { x: 0, y: 60, z: 0, rot: 0, yaw: FACING_YAW[facing], scale: 2.7, joints: jointsForShape(shape) },
      left: null,
      faceA: "neutral",
      faceB: "neutral",
      faceMix: 0,
      head: { rot: 0, dx: 0, dy: 0 },
    }),
    [shape, facing],
  );
  const name = HAND_SHAPES[shape]?.name ?? shape;

  return (
    <div className="grid gap-4 rounded-[14px] border border-line bg-surface p-4 md:grid-cols-[minmax(0,30rem)_minmax(0,18rem)]">
      <div className="overflow-hidden rounded-lg bg-stage">
        {!mounted ? (
          <div className="aspect-[480/420] w-full" />
        ) : error ? (
          <p className="flex aspect-[480/420] w-full items-center justify-center p-6 text-center text-sm text-ink-3">
            The 3D view could not start on this device ({error}). The 2D drawings below show the same handshapes.
          </p>
        ) : (
          <Avatar3D
            pose={pose}
            trail={null}
            mirrored={false}
            preset={preset}
            animateCamera={!reducedMotion}
            label={`3D hand: ${name}, ${facing === "palm" ? "palm toward you" : facing === "back" ? "back toward you" : "thumb side toward you"}`}
            onError={setError}
          />
        )}
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor={selectId} className="text-sm font-semibold text-ink">
            Handshape
          </label>
          <select
            id={selectId}
            value={shape}
            onChange={(e) => setShape(e.target.value)}
            className="mt-1.5 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink"
          >
            {shapes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <SegmentedControl<Facing>
          size="sm"
          label="Hand turned"
          value={facing}
          onChange={setFacing}
          options={[
            { value: "palm", label: "Palm" },
            { value: "back", label: "Back" },
            { value: "side", label: "Side" },
          ]}
        />
        <SegmentedControl<CameraPreset>
          size="sm"
          label="Camera"
          value={preset}
          onChange={setPreset}
          options={[
            { value: "front", label: "Front" },
            { value: "threeQuarter", label: "¾" },
            { value: "side", label: "Side" },
          ]}
        />
        <p className="text-xs text-ink-3">Signer&rsquo;s right hand. Drag sideways on the hand to turn it. Finger joints follow anatomical limits; the shape itself is not a sign.</p>
      </div>
    </div>
  );
}
