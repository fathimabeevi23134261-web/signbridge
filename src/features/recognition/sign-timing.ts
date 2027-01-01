/**
 * How the live camera stream is cut, for DynamicSegmenter: longest movement, rest
 * that ends it, and the shorter rest after which a clear sign is written at once.
 * The training script cuts its videos with the same numbers.
 */
export const SEGMENT_MS: Record<"words" | "sentences", [number, number, number]> = {
  words: [5000, 450, 160],
  sentences: [9000, 900, 400],
};
