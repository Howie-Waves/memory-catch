import type { EmbeddingRow } from '../repo/chunks.repo';

export interface VectorHit {
  chunkId: number;
  itemId: number;
  score: number;
}

/**
 * In-memory exact (brute force) cosine index over normalised chunk vectors.
 * Personal libraries stay well under 100k chunks, where a linear scan takes
 * milliseconds and needs no extra native dependency.
 */
export class VectorIndex {
  private dims = 0;
  private data = new Float32Array(0);
  private chunkIds: number[] = [];
  private itemIds: number[] = [];
  private count = 0;
  model: string | null = null;

  get size(): number {
    return this.count;
  }

  reset(model: string | null): void {
    this.model = model;
    this.dims = 0;
    this.data = new Float32Array(0);
    this.chunkIds = [];
    this.itemIds = [];
    this.count = 0;
  }

  load(model: string, rows: Iterable<EmbeddingRow>): void {
    this.reset(model);
    for (const row of rows) this.append(row);
  }

  upsertItem(itemId: number, rows: EmbeddingRow[]): void {
    this.removeItem(itemId);
    for (const row of rows) this.append(row);
  }

  removeItem(itemId: number): void {
    if (!this.itemIds.includes(itemId)) return;
    let write = 0;
    for (let read = 0; read < this.count; read++) {
      if (this.itemIds[read] === itemId) continue;
      if (write !== read) {
        this.data.copyWithin(write * this.dims, read * this.dims, (read + 1) * this.dims);
        this.chunkIds[write] = this.chunkIds[read]!;
        this.itemIds[write] = this.itemIds[read]!;
      }
      write++;
    }
    this.count = write;
    this.chunkIds.length = write;
    this.itemIds.length = write;
  }

  search(query: Float32Array, opts: { topK: number; allow?: Set<number> }): VectorHit[] {
    if (!this.count || query.length !== this.dims) return [];
    const hits: VectorHit[] = [];
    let floor = -Infinity;
    for (let row = 0; row < this.count; row++) {
      const itemId = this.itemIds[row]!;
      if (opts.allow && !opts.allow.has(itemId)) continue;
      let dot = 0;
      const offset = row * this.dims;
      for (let d = 0; d < this.dims; d++) dot += this.data[offset + d]! * query[d]!;
      if (hits.length < opts.topK) {
        hits.push({ chunkId: this.chunkIds[row]!, itemId, score: dot });
        if (hits.length === opts.topK) {
          hits.sort((a, b) => b.score - a.score);
          floor = hits.at(-1)!.score;
        }
      } else if (dot > floor) {
        hits[hits.length - 1] = { chunkId: this.chunkIds[row]!, itemId, score: dot };
        hits.sort((a, b) => b.score - a.score);
        floor = hits.at(-1)!.score;
      }
    }
    return hits.sort((a, b) => b.score - a.score);
  }

  private append(row: EmbeddingRow): void {
    if (!this.dims) this.dims = row.vector.length;
    if (row.vector.length !== this.dims) return; // foreign dimension: ignore
    const needed = (this.count + 1) * this.dims;
    if (needed > this.data.length) {
      const grown = new Float32Array(Math.max(needed, this.data.length * 2, this.dims * 64));
      grown.set(this.data.subarray(0, this.count * this.dims));
      this.data = grown;
    }
    this.data.set(row.vector, this.count * this.dims);
    this.chunkIds[this.count] = row.id;
    this.itemIds[this.count] = row.item_id;
    this.count++;
  }
}
