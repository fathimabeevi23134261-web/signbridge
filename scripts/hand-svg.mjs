// Draws a hand from 21 MediaPipe landmarks (x, y pairs, wrist-relative, y down)
// as an SVG silhouette with colour-coded finger lines. Used by gesture-report.mjs.

const FINGERS = [
  { name: "thumb", pts: [0, 1, 2, 3, 4], color: "#d9534f" },
  { name: "index", pts: [5, 6, 7, 8], color: "#e08a1e" },
  { name: "middle", pts: [9, 10, 11, 12], color: "#2f8f4e" },
  { name: "ring", pts: [13, 14, 15, 16], color: "#2f6fb5" },
  { name: "pinky", pts: [17, 18, 19, 20], color: "#7a4fb5" },
];
export const FINGER_COLORS = FINGERS.map(({ name, color }) => ({ name, color }));

/** @param {number[]} v 42 numbers; @param {number} size output px */
export function handSvg(v, size = 120) {
  const P = Array.from({ length: 21 }, (_, i) => [v[2 * i], v[2 * i + 1]]);
  const xs = P.map((p) => p[0]);
  const ys = P.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const pad = 0.16 * span;
  const s = (size - 2) / (span + 2 * pad);
  const ox = (size - (maxX - minX) * s) / 2 - minX * s;
  const oy = (size - (maxY - minY) * s) / 2 - minY * s;
  const q = (i) => [(P[i][0] * s + ox).toFixed(1), (P[i][1] * s + oy).toFixed(1)];
  const w = Math.max(7, span * s * 0.105); // finger thickness
  const path = (idx) => 'M' + idx.map((i) => q(i).join(',')).join('L');
  const palm = [0, 1, 2, 5, 9, 13, 17].map((i) => q(i).join(',')).join(' ');
  const shapes = (stroke, width) =>
    `<polygon points="${palm}" fill="${stroke}" stroke="${stroke}" stroke-width="${(width * 0.9).toFixed(1)}"/>` +
    FINGERS.map((fg) => `<path d="${path(fg.pts)}" stroke="${stroke}" stroke-width="${width.toFixed(1)}"/>`).join('');
  // one merged outline, then one merged skin fill, then colour-coded finger lines
  const outline = shapes('#6b4a36', w + 3.5);
  const fill = shapes('#f3cfae', w);
  const lines = FINGERS.map((fg) => `<path d="${path(fg.pts.slice(fg.name === 'thumb' ? 1 : 0))}" stroke="${fg.color}" stroke-width="${Math.max(1.8, w * 0.2).toFixed(1)}" opacity="0.9"/>`).join('');
  const tips = [4, 8, 12, 16, 20].map((i, k) => { const [x, y] = q(i); return `<circle cx="${x}" cy="${y}" r="${Math.max(2.4, w * 0.3).toFixed(1)}" fill="${FINGERS[k].color}"/>`; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g fill="none" stroke-linecap="round" stroke-linejoin="round">${outline}${fill}${lines}</g>${tips}</svg>`;
}
