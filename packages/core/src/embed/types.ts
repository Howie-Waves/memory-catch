import type { EmbedderStatus } from '@memory-catch/contract';

export type EmbedKind = 'query' | 'passage';

export interface Embedder {
  /** Identity of the vector space (provider + model). Vectors of different ids are never compared. */
  readonly id: string;
  readonly mode: 'local' | 'openai' | 'fake';
  /**
   * Cosine similarity below which a chunk is not considered related at all.
   * Embedding models differ a lot in their similarity range, so this is per model.
   */
  readonly minSimilarity: number;
  /** Semantic hits must be within this distance of the best hit (filters the long tail). */
  readonly similarityWindow: number;
  /** Returns L2-normalised vectors, one per input. */
  embed(texts: string[], kind: EmbedKind): Promise<Float32Array[]>;
  status(): EmbedderStatus;
  /** Optional progress notifications (e.g. model download). */
  onStatus?(listener: (status: EmbedderStatus) => void): () => void;
  dispose?(): Promise<void>;
}

export function normalizeVector(values: ArrayLike<number>): Float32Array {
  const out = Float32Array.from(values);
  let norm = 0;
  for (const v of out) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < out.length; i++) out[i]! /= norm;
  return out;
}

export const OFF_STATUS: EmbedderStatus = { mode: 'off', state: 'off', model: null, progress: null, message: null };
