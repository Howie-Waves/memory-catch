import type { EmbedderStatus } from '@memory-catch/contract';
import { isStopword, segmentWords } from '../text/segment';
import { normalizeVector, type Embedder, type EmbedKind } from './types';

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic hashed bag-of-words embedder. No semantics beyond shared words,
 * but fast and dependency-free — used by tests, E2E runs and as a demo fallback.
 */
export class FakeEmbedder implements Embedder {
  readonly mode = 'fake' as const;
  readonly id: string;
  readonly minSimilarity = 0.12;
  readonly strongSimilarity = 0.5;
  readonly similarityWindow = 0.15;

  constructor(
    private readonly dims = 256,
    private readonly synonyms: Record<string, string> = {},
  ) {
    this.id = `fake:bow-${dims}`;
  }

  async embed(texts: string[], _kind: EmbedKind): Promise<Float32Array[]> {
    return texts.map((text) => this.vector(text));
  }

  private vector(text: string): Float32Array {
    const values = new Float32Array(this.dims);
    for (const raw of segmentWords(text)) {
      if (isStopword(raw)) continue;
      const word = this.synonyms[raw] ?? raw;
      const hash = fnv1a(word);
      values[hash % this.dims]! += hash & 0x80000000 ? -1 : 1;
    }
    return normalizeVector(values);
  }

  status(): EmbedderStatus {
    return { mode: 'fake', state: 'ready', model: this.id, progress: null, message: null };
  }
}
