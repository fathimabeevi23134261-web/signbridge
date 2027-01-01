import type { SignModel, SignSet } from "./sign-model";
import vocabulary from "./sign-vocabulary.json" with { type: "json" };

// Loads the word and sentence models (public/models/isl-words.json and
// isl-sentences.json) and their display names.

export interface SignEntry {
  id: string;
  label: string;
  /** Sentences: the signs in the order they are made. */
  gloss?: string;
  group?: string;
}
export const SIGNS: Record<SignSet, SignEntry[]> = vocabulary;

/** Browsers cache the models. Raise this whenever they are trained again. */
const VERSION = 1;
export const signModelUrl = (set: SignSet) => `/models/isl-${set}.json?v=${VERSION}`;

interface Packed {
  in: number;
  out: number;
  W: { scale: number; data: string };
  b: number[];
}

/** Weights are stored as 8-bit whole numbers in base64. */
export function unpackModel(raw: unknown): SignModel {
  const m = raw as Omit<SignModel, "nets"> & { nets: Packed[][] };
  if (m?.format !== "signbridge-sign-net-v1" || !m.nets?.length) throw new Error("Unrecognised sign model file");
  return {
    ...m,
    nets: m.nets.map((net) =>
      net.map((L) => {
        const bytes = atob(L.W.data);
        const W = new Float32Array(bytes.length);
        for (let i = 0; i < W.length; i++) W[i] = ((bytes.charCodeAt(i) << 24) >> 24) * L.W.scale;
        return { in: L.in, out: L.out, W, b: Float32Array.from(L.b) };
      }),
    ),
  };
}

const pending: Partial<Record<SignSet, Promise<SignModel>>> = {};
export function loadSignModel(set: SignSet): Promise<SignModel> {
  return (pending[set] ??= fetch(signModelUrl(set), { cache: "force-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(`Sign model not found (${r.status})`);
      return r.json();
    })
    .then(unpackModel)
    .catch((e) => {
      delete pending[set];
      throw e;
    }));
}
