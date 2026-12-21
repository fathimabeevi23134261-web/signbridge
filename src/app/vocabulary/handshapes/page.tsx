import type { Metadata } from "next";
import Link from "next/link";
import { PlacedHand, Rig } from "@/animation/avatar/Avatar";
import { HAND_SHAPES } from "@/animation/hand-poses/shapes";
import { FACE_STATES, type Facing, type ResolvedHand } from "@/animation/types";
import { Notice, PageHeader } from "@/components/ui/primitives";
import { HandshapeViewer3D } from "@/features/vocabulary/HandshapeViewer3D";

export const metadata: Metadata = { title: "Rig reference" };

const hand = (shape: string, facing: Facing, x = 0, y = 0): ResolvedHand => ({ x, y, rot: 0, scale: 1, shapeA: shape, shapeB: shape, mix: 0, facing, flip: 1 });
const FACINGS: [Facing, string][] = [
  ["palm", "Palm"],
  ["back", "Back"],
  ["side", "Side"],
];
const FACE_NOTE: Record<string, string> = {
  neutral: "Neutral",
  smile: "Smile",
  "brows-up": "Brows raised",
  concern: "Concern",
  "brows-down": "Brows lowered",
  sad: "Sad",
  fear: "Fear",
  anger: "Anger",
  "eyes-closed": "Eyes closed",
};

// Drawing reference for authors and ISL reviewers: what the rig can show.
// Nothing on this page is a sign.
export default function Page() {
  return (
    <>
      <PageHeader title="Rig reference">
        Every handshape and facial expression the signers can draw, in 3D and 2D. These are drawing building blocks, not signs: being able to draw a handshape says nothing about
        whether a sign that uses it is correct ISL.
      </PageHeader>
      <Notice title="Technically complete is not the same as accurate ISL">
        Each sign built from these parts is an unverified prototype until it is checked against a reliable ISL reference or by an ISL-competent reviewer. Record reviews on
        the{" "}
        <Link href="/vocabulary" className="font-semibold text-primary underline">
          Vocabulary
        </Link>{" "}
        page.
      </Notice>

      <section aria-labelledby="hs3d-h" className="mt-10">
        <h2 id="hs3d-h" className="text-xl font-semibold text-ink">
          3D hand
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-3">Check finger bending, thumb position and palm direction from any angle.</p>
        <HandshapeViewer3D />
      </section>

      <section aria-labelledby="hs-h" className="mt-10">
        <h2 id="hs-h" className="text-xl font-semibold text-ink">
          Handshapes ({Object.keys(HAND_SHAPES).length})
        </h2>
        <p className="mt-1 text-sm text-ink-3">Signer&rsquo;s right hand, shown palm toward you, back toward you, and from the thumb side.</p>
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.values(HAND_SHAPES).map((s) => (
            <li key={s.id} className="rounded-[14px] border border-line bg-surface p-3">
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-stage">
                {FACINGS.map(([f, label]) => (
                  <figure key={f} className="m-0">
                    <svg viewBox="-62 -112 124 128" className="block h-auto w-full" role="img" aria-label={`${s.name}, ${label.toLowerCase()} view`}>
                      <PlacedHand hand={hand(s.id, f)} side="right" baseScale={1} />
                    </svg>
                    <figcaption className="pb-1 text-center text-[0.7rem] text-ink-3">{label}</figcaption>
                  </figure>
                ))}
              </div>
              <p className="mt-2 font-semibold text-ink">{s.name}</p>
              <p className="font-mono text-xs text-ink-3">{s.id}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="fx-h" className="mt-12">
        <h2 id="fx-h" className="text-xl font-semibold text-ink">
          Facial expressions ({FACE_STATES.length})
        </h2>
        <p className="mt-1 text-sm text-ink-3">Non-manual drawing states. Which expression a sign needs must come from an ISL reference.</p>
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {FACE_STATES.map((f) => (
            <li key={f} className="rounded-[14px] border border-line bg-surface p-3">
              <svg viewBox="185 52 110 112" className="block h-auto w-full rounded-lg bg-stage" role="img" aria-label={`Facial expression: ${FACE_NOTE[f]}`}>
                <Rig pose={{ view: "avatar", right: hand("flat", "back", 160, 392), left: null, face: f, head: { rot: 0, dx: 0, dy: 0 } }} />
              </svg>
              <p className="mt-2 font-semibold text-ink">{FACE_NOTE[f]}</p>
              <p className="font-mono text-xs text-ink-3">{f}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
