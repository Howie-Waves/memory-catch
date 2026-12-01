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
/** Query words looked at for coverage (the rest still take part in BM25). */
const COVERAGE_TERMS = 8;
/** A keyword hit is labelled "keyword" only when it covers at least this much of the query. */
const KEYWORD_LABEL_COVERAGE = 0.5;
const HAN = /\p{Script=Han}/u;

/**
 * The ideas in a query, as FTS queries. A short Chinese compound stays one idea that must appear as a
 * phrase — "位置编码" is not 位置 + 编码 anywhere in a long page; other words count on their own.
 */
export function queryConcepts(q: string): string[] {
  const out: string[] = [];
  const all = queryTerms(q);
  // lone Chinese characters (过, 做, 的…) are mostly particles: they only count when the query has nothing longer
  const dropSingles = all.some((w) => !(w.length === 1 && HAN.test(w)));
  for (const chunk of q.split(/[\s,，。.!！?？;；:：、()（）"“”'‘’]+/u).filter(Boolean)) {
    const words = queryTerms(chunk).filter((w) => !(dropSingles && w.length === 1 && HAN.test(w)));
    // a compound is short, all Chinese, and made only of its words (a clause like "它的核心思路是什么" loses fillers)
    const compound = words.length >= 2 && chunk.length <= 6 && words.join('') === chunk && words.every((w) => HAN.test(w));
    if (compound) {
      out.push(`"${words.join(' ')}"`);
    } else {
      for (const word of words) {
        const query = buildFtsQuery([word], { prefixLast: true });
        if (query) out.push(query);
      }
    }
  }
  return [...new Set(out)];
}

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
  /** Best keyword evidence (metadata or text match, whichever ranks higher): counted once, not twice. */
  keywordScore: number;
  semanticScore: number;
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
      const current = candidates.get(itemId) ?? { itemId, score: 0, keywordScore: 0, semanticScore: 0, keyword: false, semantic: false };
      const contribution = weight / (RRF_K + rank);
      if (patch.semantic) current.semanticScore = Math.max(current.semanticScore, contribution);
      else current.keywordScore = Math.max(current.keywordScore, contribution);
      current.score = current.keywordScore + current.semanticScore;
      if (patch.keyword) current.keyword = true;
      if (patch.semantic) current.semantic = true;
      if (patch.chunkId !== undefined && current.chunkId === undefined) current.chunkId = patch.chunkId;
      candidates.set(itemId, current);
    };

    if (ftsQuery && allowed.size) {
      const coverage = this.coverage(queryConcepts(opts.q));
      // pages covering more of the query (by rare words) come first and count for more
      const byCoverage = <T>(rows: T[], idOf: (row: T) => number) =>
        rows
          .map((row, bm25Rank) => ({ row, bm25Rank, cover: coverage(idOf(row)) }))
          .sort((a, b) => b.cover - a.cover || a.bm25Rank - b.bm25Rank);

      const itemRows = this.safeQuery<{ id: number }>(
        `SELECT rowid AS id FROM items_fts WHERE items_fts MATCH ? ORDER BY bm25(items_fts, ${ITEM_FTS_WEIGHTS}) LIMIT 200`,
        ftsQuery,
      );
      let rank = 0;
      for (const { row, cover } of byCoverage(itemRows, (r) => r.id)) {
        if (!allowed.has(row.id)) continue;
        add(row.id, ++rank, LIST_WEIGHTS.item * cover * cover, { keyword: cover >= KEYWORD_LABEL_COVERAGE });
        if (rank >= 50) break;
      }

      const chunkRows = this.safeQuery<{ chunk_id: number; item_id: number }>(
        `SELECT f.rowid AS chunk_id, c.item_id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid
         WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts) LIMIT 400`,
        ftsQuery,
      );
      const seen = new Set<number>();
      rank = 0;
      for (const { row, cover } of byCoverage(chunkRows, (r) => r.item_id)) {
        if (!allowed.has(row.item_id) || seen.has(row.item_id)) continue;
        seen.add(row.item_id);
        add(row.item_id, ++rank, LIST_WEIGHTS.chunk * cover * cover, { keyword: cover >= KEYWORD_LABEL_COVERAGE, chunkId: row.chunk_id });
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

    // a result needs one solid reason: it covers the query in words, or it means the same thing
    const ranked = [...candidates.values()]
      .filter((c) => c.keyword || c.semantic)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    const hits = this.toHits(ranked, terms);
    return { hits, tookMs: Math.round(performance.now() - started), semantic };
  }

  /**
   * How much of the query a page covers, 0..1: the share of the query's ideas it contains, each idea
   * weighted by rarity (IDF), so "稀疏 注意力" outweighs "核心". Ideas no page contains still count, as
   * the rarest kind — otherwise "红烧肉怎么做" would be "fully covered" by any page that says 做.
   */
  private coverage(concepts: string[]): (itemId: number) => number {
    const considered = concepts.slice(0, COVERAGE_TERMS);
    if (!considered.length) return () => 1;
    const total = Math.max(1, this.ctx.repos.items.countByStatus().total);
    const sets = considered.map((query) => {
      const ids = this.safeQuery<{ id: number }>('SELECT rowid AS id FROM items_fts WHERE items_fts MATCH ?', query).map((r) => r.id);
      const chunkIds = this.safeQuery<{ id: number }>(
        'SELECT DISTINCT c.item_id AS id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid WHERE chunks_fts MATCH ?',
        query,
      ).map((r) => r.id);
      return new Set([...ids, ...chunkIds]);
    });
    const weights = sets.map((set) => Math.log(1 + (total + 1) / (set.size + 1)));
    const sum = weights.reduce((a, b) => a + b, 0);
    return (itemId) => sets.reduce((acc, set, i) => acc + (set.has(itemId) ? weights[i]! : 0), 0) / sum;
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
      const chunk = candidate.chunkId !== undefined ? chunks.get(candidate.chunkId) : undefined;
      // a card match (title + summary + tags) reads best as the summary
      let source = chunk && chunk.idx >= 0 ? chunk.text : undefined;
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
