import data from "./sign-images.json" with { type: "json" };

// Pictures of the 3D signer, one still and one strip of frames per sign.
// Made by scripts/render-sign-images.mjs.

const signs = data.signs as Record<string, { ms: number; hash: string }>;

export function signImages(id: string): { still: string; strip: string; ms: number; frames: number } | null {
  const s = signs[id];
  return s ? { still: `/avatar/signs/${id}.webp`, strip: `/avatar/signs/${id}-play.webp`, ms: s.ms, frames: data.frames } : null;
}
