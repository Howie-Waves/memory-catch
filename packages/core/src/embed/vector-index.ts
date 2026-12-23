import type { EmbeddingRow } from '../repo/chunks.repo';
import type { LanguageCentres } from './types';

export interface VectorHit {
  chunkId: number;
  itemId: number;
  score: number;
}

export interface VectorSearchOptions {
  /** How many items to return (each with its best chunk). */
  limit: number;
  allow?: Set<number>;
  minScore?: number;
}

/** One vector per item (the average of its chunks, relative to the language centres), for comparing whole pages. */
export interface ItemVectors {
  dims: number;
  ids: number[];
  /** Row-major, unit length. */
  data: Float32Array;
  /** Which language centre each item is closest to. */
  languages: Uint8Array;
}

/** A library's own average only counts once it has about this many chunks; before that, the measured centre does. */
const CENTRE_PRIOR_WEIGHT = 40;
/** The card (title, summary, tags) says more about what a page is than any single passage. */
const CARD_WEIGHT = 3;

const dot = (a: Float32Array, b: Float32Array): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
};

/**
 * In-memory exact (brute force) index over normalised chunk vectors. Personal libraries stay well under
 * 100k chunks, where a linear scan takes milliseconds and needs no extra native dependency.
 *
 * With language centres, the score is the cosine between (chunk − centre of its language) and
 * (query − centre of its language), computed from the raw vectors so that the centres can move as the
 * library grows without rewriting anything.
 */
export class VectorIndex {
  model: string | null = null;
  private centres: LanguageCentres | undefined;
  private dims = 0;
  private data = new Float32Array(0);
  private count = 0;
  private live = 0;
  private chunkIds: number[] = [];
  private isCard: boolean[] = [];
  /** Row → slot of its item; -1 = removed. */
  private rowSlot: number[] = [];
  private language: number[] = [];
  /** Row → length of (vector − centre). */
  private length: number[] = [];
  private slotItem: number[] = [];
  private readonly slots = new Map<number, number>();
  /** Centres in use: the measured ones blended with this library's own averages. */
  private means: Float32Array[] = [];
  private changedSinceCentring = 0;
  private itemVectorCache: ItemVectors | null = null;

  /** Number of chunks that can be found. */
  get size(): number {
    return this.live;
  }

  reset(model: string | null, centres?: LanguageCentres): void {
    this.model = model;
    this.centres = centres;
    this.dims = 0;
    this.data = new Float32Array(0);
    this.count = 0;
    this.live = 0;
    this.chunkIds = [];
    this.isCard = [];
    this.rowSlot = [];
    this.language = [];
    this.length = [];
    this.slotItem = [];
    this.slots.clear();
    this.means = centres ? centres.passage.map((c) => Float32Array.from(c)) : [];
    this.changedSinceCentring = 0;
    this.itemVectorCache = null;
  }

  load(model: string, rows: Iterable<EmbeddingRow>, centres?: LanguageCentres): void {
    this.reset(model, centres);
    for (const row of rows) this.append(row);
    this.recentre();
  }

  upsertItem(itemId: number, rows: EmbeddingRow[]): void {
    this.removeItem(itemId);
    for (const row of rows) this.append(row);
    this.recentreIfNeeded();
  }

  removeItem(itemId: number): void {
    const slot = this.slots.get(itemId);
    if (slot === undefined) return;
    this.slots.delete(itemId);
    this.itemVectorCache = null;
    for (let row = 0; row < this.count; row++) {
      if (this.rowSlot[row] !== slot) continue;
      this.rowSlot[row] = -1;
      this.live--;
      this.changedSinceCentring++;
    }
    if (this.count > 64 && this.live < this.count * 0.75) this.compact();
  }

  /** The best chunk of each item, most similar items first. `query` is a raw query vector. */
  search(query: Float32Array, opts: VectorSearchOptions): VectorHit[] {
    if (!this.live || query.length !== this.dims) return [];
    const centre = this.centres ? this.centres.query[nearest(query, this.centres.query)]! : null;
    return this.scan(query, centre, opts);
  }

  /** The chunks of one item, most similar first (its card excluded). */
  searchItem(query: Float32Array, itemId: number, limit: number): VectorHit[] {
    const slot = this.slots.get(itemId);
    if (slot === undefined || query.length !== this.dims) return [];
    const centre = this.centres ? this.centres.query[nearest(query, this.centres.query)]! : null;
    const q = centre ? query.map((x, d) => x - centre[d]!) : query;
    const qLength = Math.sqrt(dot(q, q)) || 1;
    const hits: VectorHit[] = [];
    for (let row = 0; row < this.count; row++) {
      if (this.rowSlot[row] !== slot || this.isCard[row]) continue;
      const mean = this.means[this.language[row]!];
      const offset = row * this.dims;
      let sum = 0;
      for (let d = 0; d < this.dims; d++) sum += (this.data[offset + d]! - (mean ? mean[d]! : 0)) * q[d]!;
      hits.push({ chunkId: this.chunkIds[row]!, itemId, score: sum / (this.length[row]! * qLength) });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Average vector per item, relative to the language centres. Cached until something changes. */
  itemVectors(): ItemVectors {
    if (this.itemVectorCache) return this.itemVectorCache;
    const { dims } = this;
    const ids: number[] = [];
    const position = new Map<number, number>();
    for (const [itemId, slot] of this.slots) {
      position.set(slot, ids.length);
      ids.push(itemId);
    }
    const data = new Float32Array(ids.length * dims);
    const languageVotes = ids.map(() => new Map<number, number>());
    for (let row = 0; row < this.count; row++) {
      const at = position.get(this.rowSlot[row]!);
      if (at === undefined) continue;
      const language = this.language[row]!;
      const mean = this.means[language];
      const scale = (this.isCard[row] ? CARD_WEIGHT : 1) / (this.length[row]! || 1);
      const from = row * dims;
      const to = at * dims;
      for (let d = 0; d < dims; d++) data[to + d]! += (this.data[from + d]! - (mean ? mean[d]! : 0)) * scale;
      const votes = languageVotes[at]!;
      votes.set(language, (votes.get(language) ?? 0) + 1);
    }
    for (let i = 0; i < ids.length; i++) normalizeRow(data, i, dims);
    const languages = Uint8Array.from(languageVotes, (votes) => [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
    this.itemVectorCache = { dims, ids, data, languages };
    return this.itemVectorCache;
  }

  /** Items closest to a unit vector in the space of `itemVectors()`. */
  nearestItems(vector: Float32Array, limit: number, skip: (itemId: number) => boolean = () => false): { itemId: number; score: number }[] {
    const { ids, data, dims } = this.itemVectors();
    if (vector.length !== dims) return [];
    const out: { itemId: number; score: number }[] = [];
    for (let i = 0; i < ids.length; i++) {
      if (skip(ids[i]!)) continue;
      let score = 0;
      const offset = i * dims;
      for (let d = 0; d < dims; d++) score += data[offset + d]! * vector[d]!;
      out.push({ itemId: ids[i]!, score });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  itemVector(itemId: number): Float32Array | null {
    const { ids, data, dims } = this.itemVectors();
    const at = ids.indexOf(itemId);
    return at < 0 ? null : data.slice(at * dims, (at + 1) * dims);
  }

  /** Puts a raw passage vector (e.g. a page that is not saved) into the space of `itemVectors()`. */
  relativePassage(vector: Float32Array): Float32Array {
    const out = Float32Array.from(vector);
    if (this.centres) {
      const mean = this.means[nearest(vector, this.centres.passage)]!;
      for (let d = 0; d < out.length; d++) out[d]! -= mean[d]!;
    }
    normalizeRow(out, 0, out.length);
    return out;
  }

  private scan(query: Float32Array, centre: Float32Array | null, opts: VectorSearchOptions): VectorHit[] {
    const { dims, data, count, rowSlot, language, length } = this;
    const q = centre ? query.map((x, d) => x - centre[d]!) : query;
    const qLength = Math.sqrt(dot(q, q)) || 1;
    const offsets = this.means.map((mean) => dot(mean, q));
    const slotCount = this.slotItem.length;
    const best = new Float32Array(slotCount).fill(-Infinity);
    const bestRow = new Int32Array(slotCount).fill(-1);
    const usable = new Uint8Array(slotCount);
    for (const [itemId, slot] of this.slots) usable[slot] = !opts.allow || opts.allow.has(itemId) ? 1 : 0;

    for (let row = 0; row < count; row++) {
      const slot = rowSlot[row]!;
      if (slot < 0 || !usable[slot]) continue;
      let sum = 0;
      const offset = row * dims;
      for (let d = 0; d < dims; d++) sum += data[offset + d]! * q[d]!;
      const score = (sum - (offsets.length ? offsets[language[row]!]! : 0)) / (length[row]! * qLength);
      if (score > best[slot]!) {
        best[slot] = score;
        bestRow[slot] = row;
      }
    }

    const floor = opts.minScore ?? -Infinity;
    const hits: VectorHit[] = [];
    for (let slot = 0; slot < slotCount; slot++) {
      if (bestRow[slot]! >= 0 && best[slot]! >= floor) {
        hits.push({ chunkId: this.chunkIds[bestRow[slot]!]!, itemId: this.slotItem[slot]!, score: best[slot]! });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, opts.limit);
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
    let slot = this.slots.get(row.item_id);
    if (slot === undefined) {
      slot = this.slotItem.length;
      this.slotItem.push(row.item_id);
      this.slots.set(row.item_id, slot);
    }
    const at = this.count++;
    this.data.set(row.vector, at * this.dims);
    this.chunkIds[at] = row.id;
    this.isCard[at] = row.card;
    this.rowSlot[at] = slot;
    this.language[at] = this.centres ? nearest(row.vector, this.centres.passage) : 0;
    this.length[at] = this.lengthOf(at);
    this.live++;
    this.changedSinceCentring++;
    this.itemVectorCache = null;
  }

  private lengthOf(row: number): number {
    const mean = this.means[this.language[row]!];
    if (!mean) return 1;
    let sum = 0;
    const offset = row * this.dims;
    for (let d = 0; d < this.dims; d++) sum += (this.data[offset + d]! - mean[d]!) ** 2;
    return Math.sqrt(sum) || 1;
  }

  private recentreIfNeeded(): void {
    if (this.changedSinceCentring > Math.max(32, this.live * 0.1)) this.recentre();
  }

  /** Moves the centres towards the average of what is actually in the library. */
  private recentre(): void {
    this.changedSinceCentring = 0;
    if (!this.centres || !this.dims) return;
    const sums = this.centres.passage.map(() => new Float64Array(this.dims));
    const counts = this.centres.passage.map(() => 0);
    for (let row = 0; row < this.count; row++) {
      if (this.rowSlot[row]! < 0) continue;
      const language = this.language[row]!;
      counts[language]!++;
      const offset = row * this.dims;
      const sum = sums[language]!;
      for (let d = 0; d < this.dims; d++) sum[d]! += this.data[offset + d]!;
    }
    this.means = this.centres.passage.map((prior, i) =>
      prior.map((value, d) => (value * CENTRE_PRIOR_WEIGHT + sums[i]![d]!) / (CENTRE_PRIOR_WEIGHT + counts[i]!)),
    );
    for (let row = 0; row < this.count; row++) if (this.rowSlot[row]! >= 0) this.length[row] = this.lengthOf(row);
    this.itemVectorCache = null;
  }

  /** Drops removed rows once they are a noticeable share of the index. */
  private compact(): void {
    let write = 0;
    const slotMap = new Map<number, number>();
    const slotItem: number[] = [];
    for (let read = 0; read < this.count; read++) {
      const slot = this.rowSlot[read]!;
      if (slot < 0) continue;
      let next = slotMap.get(slot);
      if (next === undefined) {
        next = slotItem.length;
        slotMap.set(slot, next);
        slotItem.push(this.slotItem[slot]!);
      }
      if (write !== read) {
        this.data.copyWithin(write * this.dims, read * this.dims, (read + 1) * this.dims);
        this.chunkIds[write] = this.chunkIds[read]!;
        this.isCard[write] = this.isCard[read]!;
        this.language[write] = this.language[read]!;
        this.length[write] = this.length[read]!;
      }
      this.rowSlot[write] = next;
      write++;
    }
    this.count = write;
    this.live = write;
    for (const list of [this.chunkIds, this.isCard, this.rowSlot, this.language, this.length]) list.length = write;
    this.slotItem = slotItem;
    this.slots.clear();
    slotItem.forEach((itemId, slot) => this.slots.set(itemId, slot));
  }
}

function nearest(vector: Float32Array, centres: Float32Array[]): number {
  let best = 0;
  let bestDistance = Infinity;
  centres.forEach((centre, i) => {
    let distance = 0;
    for (let d = 0; d < vector.length; d++) distance += (vector[d]! - centre[d]!) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  });
  return best;
}

function normalizeRow(data: Float32Array, row: number, dims: number): void {
  const offset = row * dims;
  let sum = 0;
  for (let d = 0; d < dims; d++) sum += data[offset + d]! ** 2;
  const length = Math.sqrt(sum);
  if (length > 0) for (let d = 0; d < dims; d++) data[offset + d]! /= length;
}
