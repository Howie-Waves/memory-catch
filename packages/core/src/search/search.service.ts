import type { ItemFiltersInput, ItemMeta, SearchHit, SearchResponse } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import type { VectorSearchProvider } from '../embed/service';
import { parseDateBound, type ItemFilterSpec } from '../repo/filters';
import { parseJson } from '../repo/rows';
import { queryTerms } from '../text/segment';
import { buildFtsQuery } from './fts-query';
import { makeSnippet } from './snippet';

export interface SearchOptions extends ItemFiltersInput {
  q: string;
  limit?: number;
}

const RRF_K = 60;
const LIST_WEIGHTS = { item: 1.0, chunk: 0.9, vector: 1.0 };
/** BM25 column weights for items_fts(title, summary, keywords, tags, note, url). */
const ITEM_FTS_WEIGHTS = '5.0, 3.0, 3.0, 3.0, 4.0, 1.0';

export function toFilterSpec(filters: ItemFiltersInput): ItemFilterSpec {
  return {
    kind: filters.kind as ItemFilterSpec['kind'],
    tag: filters.tag as string[] | undefined,
    domain: filters.domain,
    status: filters.status ?? 'active',
    sessionId: filters.sessionId === undefined ? undefined : Number(filters.sessionId),
    from: parseDateBound(filters.from, 'start'),
    to: parseDateBound(filters.to, 'end'),
  };
}

interface Candidate {
  itemId: number;
  score: number;
  chunkId?: number;
  keyword: boolean;
  semantic: boolean;
}

/**
 * Hybrid search: BM25 over item metadata, BM25 over text chunks and vector
 * similarity over chunk embeddings, fused with Reciprocal Rank Fusion.
 * Filters restrict all three lists to the same set of allowed items.
 */
export class SearchService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly vectors: VectorSearchProvider,
  ) {}

  async search(opts: SearchOptions): Promise<SearchResponse> {
    const started = performance.now();
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const terms = queryTerms(opts.q);
    const ftsQuery = buildFtsQuery(terms, { prefixLast: true });
    const allowed = new Set(this.ctx.repos.items.ids(toFilterSpec(opts)));
    const candidates = new Map<number, Candidate>();

    const add = (itemId: number, rank: number, weight: number, patch: Partial<Candidate>) => {
      if (!allowed.has(itemId)) return;
      const current = candidates.get(itemId) ?? { itemId, score: 0, keyword: false, semantic: false };
      current.score += weight / (RRF_K + rank);
      if (patch.keyword) current.keyword = true;
      if (patch.semantic) current.semantic = true;
      if (patch.chunkId !== undefined && current.chunkId === undefined) current.chunkId = patch.chunkId;
      candidates.set(itemId, current);
    };

    if (ftsQuery && allowed.size) {
      const itemRows = this.safeQuery<{ id: number }>(
        `SELECT rowid AS id FROM items_fts WHERE items_fts MATCH ? ORDER BY bm25(items_fts, ${ITEM_FTS_WEIGHTS}) LIMIT 200`,
        ftsQuery,
      );
      let rank = 0;
      for (const row of itemRows) {
        if (!allowed.has(row.id)) continue;
        add(row.id, ++rank, LIST_WEIGHTS.item, { keyword: true });
        if (rank >= 50) break;
      }

      const chunkRows = this.safeQuery<{ chunk_id: number; item_id: number }>(
        `SELECT f.rowid AS chunk_id, c.item_id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid
         WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts) LIMIT 400`,
        ftsQuery,
      );
      const seen = new Set<number>();
      rank = 0;
      for (const row of chunkRows) {
        if (!allowed.has(row.item_id) || seen.has(row.item_id)) continue;
        seen.add(row.item_id);
        add(row.item_id, ++rank, LIST_WEIGHTS.chunk, { keyword: true, chunkId: row.chunk_id });
        if (rank >= 50) break;
      }
    }

    let semantic = false;
    if (allowed.size) {
      const hits = await this.vectors.searchVectors(opts.q, { topK: 200, allow: allowed });
      if (hits) {
        semantic = true;
        const seen = new Set<number>();
        let rank = 0;
        for (const hit of hits) {
          if (seen.has(hit.itemId)) continue;
          seen.add(hit.itemId);
          add(hit.itemId, ++rank, LIST_WEIGHTS.vector, { semantic: true, chunkId: hit.chunkId });
          if (rank >= 50) break;
        }
      }
    }

    const ranked = [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, limit);
    const hits = this.toHits(ranked, terms);
    return { hits, tookMs: Math.round(performance.now() - started), semantic };
  }

  private toHits(ranked: Candidate[], terms: string[]): SearchHit[] {
    const { repos } = this.ctx;
    const items = new Map(repos.items.summaries(ranked.map((c) => c.itemId)).map((item) => [item.id, item]));
    const chunks = new Map(
      repos.chunks.get(ranked.flatMap((c) => (c.chunkId === undefined ? [] : [c.chunkId]))).map((chunk) => [chunk.id, chunk]),
    );
    return ranked.flatMap((candidate) => {
      const item = items.get(candidate.itemId);
      if (!item) return [];
      let source = candidate.chunkId !== undefined ? chunks.get(candidate.chunkId)?.text : undefined;
      if (!source) {
        const row = repos.items.getSummaryRow(candidate.itemId);
        source = item.summary ?? parseJson<ItemMeta>(row?.meta, {}).description ?? undefined;
      }
      const snippet = source ? makeSnippet(source, terms) : null;
      const matchedBy: SearchHit['matchedBy'] = [];
      if (candidate.keyword) matchedBy.push('keyword');
      if (candidate.semantic) matchedBy.push('semantic');
      return [
        {
          item,
          score: Number(candidate.score.toFixed(6)),
          snippet: snippet?.snippet ?? null,
          highlights: snippet?.highlights ?? [],
          matchedBy,
        },
      ];
    });
  }

  /** FTS5 rejects some exotic input; a bad query must degrade to "no keyword hits", not an error. */
  private safeQuery<T>(sql: string, query: string): T[] {
    try {
      return this.ctx.repos.db.prepare(sql).all(query) as T[];
    } catch (error) {
      this.ctx.logger.debug('fts query failed', error);
      return [];
    }
  }
}
