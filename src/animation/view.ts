import type { SignClip } from "./types";

// Close-up clips (numbers) are drawn as one large hand. Inside a sentence the
// player would cut between the close-up and the half-body signer for every
// number, which reads as separate pieces. This places the same handshape at
// shoulder height on the half-body signer instead.

export function asAvatarClip(clip: SignClip): SignClip {
  if (clip.view !== "closeup") return clip;
  return {
    ...clip,
    view: "avatar",
    keyframes: clip.keyframes.map((k) => ({
      ...k,
      right: { ...k.right, x: Math.round(190 + (k.right.x - 240) * 0.35), y: Math.round(226 + (k.right.y - 372) * 0.35), scale: 1.15 },
      left: null,
    })),
  };
}

/** One view for the whole sequence when it mixes close-up and half-body signs. */
export function unifyViews(clips: SignClip[]): SignClip[] {
  const mixed = clips.some((c) => c.view === "avatar") && clips.some((c) => c.view === "closeup");
  return mixed ? clips.map(asAvatarClip) : clips;
}
