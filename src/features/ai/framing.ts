// Framing for frames sent to Gemini. A phone's front camera is wide-angle, so
// a signer at arm's length fills only a small part of the picture and the
// model reports "too far". Cropping to the hands (plus the face, where many
// signs are made) makes the signer large in every frame.

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Pt = { x: number; y: number };

/** Normalised (0..1) bounding box of all landmarks, merged into `prev`. */
export function growBox(prev: Box | null, hands: { landmarks: Pt[] }[]): Box | null {
  let b = prev;
  for (const h of hands) {
    for (const p of h.landmarks) {
      b = b ? { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) } : { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    }
  }
  return b;
}

/**
 * Square crop in video pixels around the hands, with room for the face above
 * them. Never smaller than 55% of the shorter side, so context is kept.
 */
export function cropFor(box: Box | null, vw: number, vh: number): { sx: number; sy: number; size: number } {
  const short = Math.min(vw, vh);
  if (!box) return { sx: (vw - short) / 2, sy: (vh - short) / 2, size: short };
  const bw = (box.x1 - box.x0) * vw;
  const bh = (box.y1 - box.y0) * vh;
  const size = Math.min(short, Math.max(short * 0.55, Math.max(bw, bh) * 2.4));
  const cx = ((box.x0 + box.x1) / 2) * vw;
  const cy = ((box.y0 + box.y1) / 2) * vh - size * 0.15; // lift: include the face
  const sx = Math.min(vw - size, Math.max(0, cx - size / 2));
  const sy = Math.min(vh - size, Math.max(0, cy - size / 2));
  return { sx, sy, size };
}

/** Draws the crop of `src` into a square JPEG (base64, no data: prefix). */
export function encodeCrop(src: CanvasImageSource, crop: { sx: number; sy: number; size: number }, out = 512, quality = 0.8): string {
  const c = document.createElement("canvas");
  c.width = out;
  c.height = out;
  c.getContext("2d")!.drawImage(src, crop.sx, crop.sy, crop.size, crop.size, 0, 0, out, out);
  return c.toDataURL("image/jpeg", quality).split(",")[1];
}
