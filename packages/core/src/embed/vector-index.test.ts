import { describe, expect, it } from 'vitest';
import { VectorIndex } from './vector-index';

const unit = (...values: number[]) => {
  const length = Math.hypot(...values) || 1;
  return Float32Array.from(values, (v) => v / length);
};
const row = (id: number, item_id: number, vector: Float32Array, card = false) => ({ id, item_id, vector, card });

describe('VectorIndex', () => {
  it('returns each item once, with its best chunk, best item first', () => {
    const index = new VectorIndex();
    index.load('m', [row(1, 10, unit(1, 0, 0)), row(2, 10, unit(0.6, 0.8, 0)), row(3, 20, unit(0, 1, 0)), row(4, 30, unit(0, 0, 1))]);
    const hits = index.search(unit(0.5, 1, 0), { limit: 10, minScore: 0.1 });
    expect(hits.map((h) => [h.itemId, h.chunkId])).toEqual([[10, 2], [20, 3]]);
    expect(index.search(unit(0.5, 1, 0), { limit: 1 })).toHaveLength(1);
    expect(index.search(unit(0.5, 1, 0), { limit: 10, allow: new Set([20]) }).map((h) => h.itemId)).toEqual([20]);
  });

  it('forgets removed items and keeps finding the others after tidying up', () => {
    const index = new VectorIndex();
    index.load('m', Array.from({ length: 200 }, (_, i) => row(i + 1, i + 1, unit(Math.cos(i), Math.sin(i), 0.2))));
    for (let id = 1; id <= 150; id++) index.removeItem(id);
    expect(index.size).toBe(50);
    const target = unit(Math.cos(180), Math.sin(180), 0.2);
    expect(index.search(target, { limit: 1 })[0]).toMatchObject({ itemId: 181, chunkId: 181 });
    index.upsertItem(181, [row(999, 181, unit(0, 0, 1))]);
    expect(index.search(unit(0, 0, 1), { limit: 1 })[0]).toMatchObject({ itemId: 181, chunkId: 999 });
  });

  it('ignores what all texts of a language have in common', () => {
    // everything shares a strong first direction; only the rest says what a text is about
    const common = (x: number, y: number) => unit(5, x, y);
    const centre = [unit(1, 0, 0)];
    const plain = new VectorIndex();
    const centred = new VectorIndex();
    const rows = [row(1, 1, common(1, 0)), row(2, 2, common(0, 1))];
    plain.load('m', rows);
    centred.load('m', rows, { passage: centre, query: centre });
    const query = common(1, 0.1);
    const gap = (index: VectorIndex) => {
      const hits = index.search(query, { limit: 2 });
      return hits[0]!.score - hits[1]!.score;
    };
    expect(plain.search(query, { limit: 1 })[0]!.itemId).toBe(1);
    expect(gap(plain)).toBeLessThan(0.05);
    expect(gap(centred)).toBeGreaterThan(0.5);
  });

  it('finds the passages of one page', () => {
    const index = new VectorIndex();
    index.load('m', [row(1, 1, unit(1, 0, 0)), row(2, 1, unit(0, 1, 0)), row(3, 1, unit(0, 1, 0.1), true), row(4, 2, unit(0, 1, 0))]);
    expect(index.searchItem(unit(0, 1, 0), 1, 5).map((h) => h.chunkId)).toEqual([2, 1]); // not the card, not the other page
    expect(index.searchItem(unit(0, 1, 0), 3, 5)).toEqual([]);
  });

  it('compares whole pages', () => {
    const index = new VectorIndex();
    index.load('m', [row(1, 1, unit(1, 0, 0)), row(2, 1, unit(1, 0.2, 0)), row(3, 2, unit(1, 0.1, 0)), row(4, 3, unit(0, 0, 1))]);
    const near = index.nearestItems(index.itemVector(1)!, 5, (id) => id === 1);
    expect(near.map((n) => n.itemId)).toEqual([2, 3]);
    expect(near[0]!.score).toBeGreaterThan(0.99);
    expect(near[1]!.score).toBeLessThan(0.01);
  });
});
