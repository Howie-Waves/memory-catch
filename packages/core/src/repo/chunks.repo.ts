import type { Db } from '../db/database';
import { segmentForIndex } from '../text/segment';

export interface ChunkRow {
  id: number;
  item_id: number;
  idx: number;
  text: string;
}

export interface EmbeddingRow {
  id: number;
  item_id: number;
  /** The item's card (title, summary, tags) rather than a passage of its text. */
  card: boolean;
  vector: Float32Array;
}

export function vectorToBuffer(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function bufferToVector(buffer: Buffer): Float32Array {
  // copy into an aligned buffer (SQLite blobs are not guaranteed to be 4-byte aligned)
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  return new Float32Array(copy.buffer);
}

/** Index of an item's "card" chunk: title, summary, tags and keywords, embedded but not full-text indexed. */
export const CARD_IDX = -1;

export class ChunksRepo {
  constructor(private readonly db: Db) {}

  /** Replaces the item's card (or removes it when `text` is null). The card is not put into chunks_fts. */
  setCard(itemId: number, text: string | null): ChunkRow | null {
    this.db.prepare('DELETE FROM chunks WHERE item_id = ? AND idx = ?').run(itemId, CARD_IDX);
    if (!text) return null;
    const id = Number(this.db.prepare('INSERT INTO chunks (item_id, idx, text) VALUES (?, ?, ?)').run(itemId, CARD_IDX, text).lastInsertRowid);
    return { id, item_id: itemId, idx: CARD_IDX, text };
  }

  /** Replaces all chunks of an item (and their full-text rows). */
  replaceForItem(itemId: number, texts: string[]): ChunkRow[] {
    this.db.prepare('DELETE FROM chunks WHERE item_id = ?').run(itemId);
    const insert = this.db.prepare('INSERT INTO chunks (item_id, idx, text) VALUES (?, ?, ?)');
    const insertFts = this.db.prepare('INSERT INTO chunks_fts (rowid, text) VALUES (?, ?)');
    const rows: ChunkRow[] = [];
    texts.forEach((text, idx) => {
      const id = Number(insert.run(itemId, idx, text).lastInsertRowid);
      insertFts.run(id, segmentForIndex(text));
      rows.push({ id, item_id: itemId, idx, text });
    });
    return rows;
  }

  /** The item's text passages, in order (without its card). */
  forItem(itemId: number): ChunkRow[] {
    return this.db.prepare('SELECT id, item_id, idx, text FROM chunks WHERE item_id = ? AND idx >= 0 ORDER BY idx').all(itemId) as ChunkRow[];
  }

  get(ids: number[]): ChunkRow[] {
    if (!ids.length) return [];
    return this.db
      .prepare(`SELECT id, item_id, idx, text FROM chunks WHERE id IN (${ids.map(() => '?').join(', ')})`)
      .all(...ids) as ChunkRow[];
  }

  setEmbedding(chunkId: number, vector: Float32Array, model: string): void {
    this.db.prepare('UPDATE chunks SET embedding = ?, embed_model = ? WHERE id = ?').run(vectorToBuffer(vector), model, chunkId);
  }

  /** Streams all embeddings produced by `model` (other models' vectors are incompatible). */
  *embeddings(model: string): Generator<EmbeddingRow> {
    const stmt = this.db.prepare(
      'SELECT id, item_id, idx, embedding FROM chunks WHERE embed_model = ? AND embedding IS NOT NULL ORDER BY id',
    );
    for (const row of stmt.iterate(model) as Iterable<{ id: number; item_id: number; idx: number; embedding: Buffer }>) {
      yield { id: row.id, item_id: row.item_id, card: row.idx === CARD_IDX, vector: bufferToVector(row.embedding) };
    }
  }

  embeddingsForItem(itemId: number, model: string): EmbeddingRow[] {
    const rows = this.db
      .prepare('SELECT id, item_id, idx, embedding FROM chunks WHERE item_id = ? AND embed_model = ? AND embedding IS NOT NULL')
      .all(itemId, model) as { id: number; item_id: number; idx: number; embedding: Buffer }[];
    return rows.map((r) => ({ id: r.id, item_id: r.item_id, card: r.idx === CARD_IDX, vector: bufferToVector(r.embedding) }));
  }

  countForItem(itemId: number): number {
    return this.db.prepare('SELECT COUNT(*) FROM chunks WHERE item_id = ? AND idx >= 0').pluck().get(itemId) as number;
  }
}
