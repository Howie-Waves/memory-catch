import type { ItemFiltersInput, ItemKind, ItemMeta, SearchHit, SearchResponse } from '@memory-catch/contract';
import { guessKind } from '../capture/heuristics';
import type { CoreContext } from '../context';
import type { VectorSearchProvider } from '../embed/service';
import { parseDateBound, type ItemFilterSpec } from '../repo/filters';
import { parseJson } from '../repo/rows';
import type { HistoryService } from '../services/history.service';
import { segmentForIndex } from '../text/segment';
import { toIso } from '../util/clock';
import { conceptWords, coverage, isUnspaced, queryConcepts, type Concept } from './concepts';
import { interpretQuery, type Interpreted } from './interpret';
import { makeSnippet } from './snippet';

export interface SearchOptions extends ItemFiltersInput {
  q: string;
  limit?: number;
  /** Take the words literally: no time, type or site is read out of them. */
  literal?: boolean;
  /** Also look for pages in the browsing history that were never saved. */
  history?: boolean;
}

/**
 * Reciprocal Rank Fusion: a page's score is the sum of confidence / (K + rank) over the lists it is in.
 * K = 60 is the value from the original paper; `pnpm eval:search` gives the same result anywhere from 10 to 200,
 * because the confidences (coverage, similarity) do most of the work.
 */
export const RRF_K = 60;
const LIST_WEIGHTS = { item: 1.0, chunk: 0.9, vector: 1.0 };
/** BM25 column weights for items_fts(title, summary, keywords, tags, note, url). */
const ITEM_FTS_WEIGHTS = '5.0, 3.0, 3.0, 3.0, 4.0, 1.0';
/** Results per list that take part in the fusion. */
const LIST_DEPTH = 50;
/** A page counts as a keyword hit only when it covers at least this much of the query. */
const KEYWORD_COVERAGE = 0.5;
/** "…的论文": pages of that type first, without hiding a page whose type was guessed wrong. */
const KIND_BOOST = 2;
const HISTORY_LIMIT = 6;

export function toFilterSpec(filters: ItemFiltersInput): ItemFilterSpec {
  return {
    kind: filters.kind as ItemFilterSpec['kind'],
    tag: filters.tag as string[] | undefined,
    domains: filters.domain ? [filters.domain] : undefined,
    status: filters.status ?? 'active',
    origin: filters.origin as ItemFilterSpec['origin'],
    sessionId: filters.sessionId === undefined ? undefined : Number(filters.sessionId),
    topicId: filters.topicId === undefined ? undefined : Number(filters.topicId),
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
  /** Share of the query's words the page contains, 0..1. */
  covered: number;
  confidence: number;
  /** Close enough in meaning to be shown for that reason alone. */
  similar: boolean;
  keywordChunk?: number;
  semanticChunk?: number;
}

/**
 * Hybrid search: BM25 over item metadata, BM25 over text chunks and vector similarity over chunk
 * embeddings, fused with Reciprocal Rank Fusion. Time, type and site are read out of the query first.
 * Filters restrict all lists to the same set of allowed items.
 */
export class SearchService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly vectors: VectorSearchProvider,
    private readonly historyService?: Pick<HistoryService, 'search'>,
    /** Only changed to measure how much it matters. */
    private readonly rrfK = RRF_K,
  ) {}

  async search(opts: SearchOptions): Promise<SearchResponse> {
    const started = performance.now();
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const asked: Interpreted = opts.literal
      ? { text: opts.q.trim(), kinds: [], domains: [], tags: [], phrases: [], parts: [] }
      : interpretQuery(opts.q, this.ctx.clock.now());
    const explicit = toFilterSpec({ ...opts, status: opts.status ?? 'all' });
    const concepts = queryConcepts(asked.text);
    const terms = conceptWords(concepts);

    const withFilters = this.withInterpreted(explicit, asked);
    const interpretedFilters = asked.from !== undefined || asked.domains.length > 0 || asked.tags.length > 0 || (!asked.text && asked.kinds.length > 0);
    let relaxed = false;
    let { ranked, semantic } = await this.rank(asked, concepts, withFilters, limit);
    let history = this.findHistory(opts, asked, withFilters);

    // misremembering "last week" is common: when the filters hide the good match, show it anyway and say so
    if (interpretedFilters && asked.text && !ranked.some(isSolid) && !history.length) {
      const wider = await this.rank(asked, concepts, explicit, limit);
      const widerHistory = this.findHistory(opts, asked, explicit);
      if (wider.ranked.some(isSolid) || (!ranked.length && (wider.ranked.length || widerHistory.length))) {
        relaxed = true;
        ({ ranked, semantic } = wider);
        history = widerHistory;
      }
    }

    const hits = this.toHits(ranked, terms);
    return {
      hits,
      history,
      interpretation: {
        text: asked.text,
        from: asked.from === undefined ? null : toIso(asked.from),
        to: asked.to === undefined ? null : toIso(asked.to),
        kinds: asked.kinds,
        domain: asked.domains[0] ?? null,
        tags: asked.tags,
        parts: asked.parts,
      },
      relaxed,
      loose: Boolean(asked.text) && hits.length > 0 && !ranked.some((c) => c.covered >= KEYWORD_COVERAGE),
      terms,
      tookMs: Math.round(performance.now() - started),
      semantic,
    };
  }

  /** The parts of one page that say the most about a question, in reading order. */
  async passages(itemId: number, question: string, limit = 4): Promise<string[]> {
    const chunks = this.ctx.repos.chunks.forItem(itemId);
    if (chunks.length <= limit) return chunks.map((chunk) => chunk.text);
    const scores = new Map<number, number>();
    const concepts = queryConcepts(question);
    if (concepts.length) {
      const sql = 'SELECT f.rowid AS id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid WHERE chunks_fts MATCH ? AND c.item_id = ?';
      const cover = coverage(concepts, chunks.length, (fts) => new Set(this.fts<{ id: number }>(sql, fts, itemId).map((row) => row.id)));
      for (const chunk of chunks) if (cover.of(chunk.id) > 0) scores.set(chunk.id, cover.of(chunk.id));
    }
    for (const { chunkId, confidence } of (await this.vectors.searchPassages?.(question, itemId, limit * 2)) ?? []) {
      scores.set(chunkId, (scores.get(chunkId) ?? 0) + confidence);
    }
    const best = new Set([...scores].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id));
    // nothing stands out ("这篇讲了什么"): the beginning says what a page is about
    return (best.size ? chunks.filter((chunk) => best.has(chunk.id)) : chunks.slice(0, 2)).map((chunk) => chunk.text);
  }

  private withInterpreted(explicit: ItemFilterSpec, asked: Interpreted): ItemFilterSpec {
    return {
      ...explicit,
      from: explicit.from ?? asked.from,
      to: explicit.to ?? asked.to,
      domains: explicit.domains ?? (asked.domains.length ? asked.domains : undefined),
      tag: asked.tags.length ? [...(explicit.tag ?? []), ...asked.tags] : explicit.tag,
      // with words to search for, the type only orders the results; alone, it is the question
      kind: explicit.kind?.length ? explicit.kind : !asked.text && asked.kinds.length ? asked.kinds : undefined,
    };
  }

  private async rank(asked: Interpreted, concepts: Concept[], filter: ItemFilterSpec, limit: number): Promise<{ ranked: Candidate[]; semantic: boolean }> {
    const { items } = this.ctx.repos;
    if (!asked.text) {
      const rows = items.list(filter, undefined, limit);
      return {
        ranked: rows.map((row) => ({ itemId: row.id, score: 1, keywordScore: 1, semanticScore: 0, covered: 1, confidence: 0, similar: false })),
        semantic: false,
      };
    }
    let allowed = new Set(items.ids(filter));
    for (const phrase of asked.phrases) {
      const containing = this.matchingItems(`"${segmentForIndex(phrase).replace(/"/g, '""')}"`);
      allowed = new Set([...allowed].filter((id) => containing.has(id)));
    }
    if (!allowed.size) return { ranked: [], semantic: false };

    const candidates = new Map<number, Candidate>();
    const candidate = (itemId: number): Candidate => {
      let current = candidates.get(itemId);
      if (!current) candidates.set(itemId, (current = { itemId, score: 0, keywordScore: 0, semanticScore: 0, covered: 0, confidence: 0, similar: false }));
      return current;
    };
    if (concepts.length) this.addKeywordHits(concepts, allowed, candidate);
    if (isUnspaced(asked.text)) {
      const titled = items.titled(asked.text, LIST_DEPTH).filter((id) => allowed.has(id));
      titled.forEach((id, i) => {
        const current = candidate(id);
        current.covered = 1;
        current.keywordScore = Math.max(current.keywordScore, LIST_WEIGHTS.item / (this.rrfK + i + 1));
      });
    }

    const similar = await this.vectors.searchVectors(asked.text, { limit: LIST_DEPTH, allow: allowed });
    similar?.forEach((hit, i) => {
      const current = candidate(hit.itemId);
      current.semanticScore = (LIST_WEIGHTS.vector * hit.confidence) / (this.rrfK + i + 1);
      current.confidence = hit.confidence;
      current.similar = !hit.tail;
      current.semanticChunk = hit.chunkId;
    });

    const kinds = asked.kinds.length ? new Map(items.kinds([...candidates.keys()]).map((row) => [row.id, row.kind])) : null;
    for (const current of candidates.values()) {
      current.score = current.keywordScore + current.semanticScore;
      if (kinds && asked.kinds.includes(kinds.get(current.itemId) as ItemKind)) current.score *= KIND_BOOST;
    }
    // a result needs one solid reason: it covers the query in words, or it means the same thing
    const ranked = [...candidates.values()]
      .filter((c) => c.covered >= KEYWORD_COVERAGE || c.similar)
      .sort((a, b) => b.score - a.score || b.itemId - a.itemId)
      .slice(0, limit);
    return { ranked, semantic: similar !== null };
  }

  /** Pages covering more of the query (by rare words) come first and count for more. */
  private addKeywordHits(concepts: Concept[], allowed: Set<number>, candidate: (id: number) => Candidate): void {
    const cover = coverage(concepts, this.ctx.repos.items.countByStatus().total, (fts) => this.matchingItems(fts));
    const fts = concepts.map((concept) => concept.fts).join(' OR ');
    const byCoverage = <T>(rows: T[], idOf: (row: T) => number) =>
      rows
        .filter((row) => allowed.has(idOf(row)))
        .map((row, bm25Rank) => ({ row, id: idOf(row), bm25Rank, covered: cover.of(idOf(row)) }))
        .sort((a, b) => b.covered - a.covered || a.bm25Rank - b.bm25Rank)
        .slice(0, LIST_DEPTH);

    const itemRows = this.fts<{ id: number }>(
      `SELECT rowid AS id FROM items_fts WHERE items_fts MATCH ? ORDER BY bm25(items_fts, ${ITEM_FTS_WEIGHTS}) LIMIT 400`,
      fts,
    );
    byCoverage(itemRows, (row) => row.id).forEach(({ id, covered }, i) => {
      const current = candidate(id);
      current.covered = covered;
      current.keywordScore = Math.max(current.keywordScore, (LIST_WEIGHTS.item * covered * covered) / (this.rrfK + i + 1));
    });

    const seen = new Set<number>();
    const chunkRows = this.fts<{ chunk_id: number; item_id: number }>(
      `SELECT f.rowid AS chunk_id, c.item_id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid
       WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts) LIMIT 800`,
      fts,
    ).filter((row) => !seen.has(row.item_id) && seen.add(row.item_id)); // the best chunk of each item
    byCoverage(chunkRows, (row) => row.item_id).forEach(({ row, id, covered }, i) => {
      const current = candidate(id);
      current.covered = covered;
      current.keywordScore = Math.max(current.keywordScore, (LIST_WEIGHTS.chunk * covered * covered) / (this.rrfK + i + 1));
      current.keywordChunk = row.chunk_id;
    });
  }

  /** Items whose metadata or text matches an FTS expression. */
  private matchingItems(fts: string): Set<number> {
    return new Set([
      ...this.fts<{ id: number }>('SELECT rowid AS id FROM items_fts WHERE items_fts MATCH ?', fts).map((r) => r.id),
      ...this.fts<{ id: number }>('SELECT DISTINCT c.item_id AS id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid WHERE chunks_fts MATCH ?', fts).map((r) => r.id),
    ]);
  }

  /** Pages seen in the browser that were never saved. Only when the filters can apply to them. */
  private findHistory(opts: SearchOptions, asked: Interpreted, filter: ItemFilterSpec): SearchResponse['history'] {
    if (opts.history === false || !this.historyService) return [];
    if (filter.tag?.length || filter.sessionId !== undefined || filter.topicId !== undefined || filter.status === 'archived' || opts.kind || opts.origin) return [];
    if (!asked.text && filter.from === undefined && !filter.domains?.length) return [];
    const scope = { from: filter.from, to: filter.to, domains: filter.domains, unsaved: true };
    if (asked.text || !asked.kinds.length) return this.historyService.search(asked.text, { ...scope, limit: HISTORY_LIMIT });
    // "last week's papers": of these pages only the address is known, which tells a paper or a video in most cases
    return this.historyService
      .search('', { ...scope, limit: 200 })
      .filter((entry) => asked.kinds.includes(guessKind(entry.url, entry.domain) ?? 'other'))
      .slice(0, HISTORY_LIMIT);
  }

  private toHits(ranked: Candidate[], terms: string[]): SearchHit[] {
    const { repos } = this.ctx;
    const items = new Map(repos.items.summaries(ranked.map((c) => c.itemId)).map((item) => [item.id, item]));
    const chunkOf = (c: Candidate) => (c.covered >= KEYWORD_COVERAGE ? (c.keywordChunk ?? c.semanticChunk) : (c.semanticChunk ?? c.keywordChunk));
    const chunks = new Map(repos.chunks.get(ranked.flatMap((c) => chunkOf(c) ?? [])).map((chunk) => [chunk.id, chunk]));
    return ranked.flatMap((candidate) => {
      const item = items.get(candidate.itemId);
      if (!item) return [];
      const chunk = chunks.get(chunkOf(candidate) ?? -1);
      // a card match (title + summary + tags) reads best as the summary
      let source = chunk && chunk.idx >= 0 ? chunk.text : undefined;
      if (!source) {
        const row = repos.items.getSummaryRow(candidate.itemId);
        source = item.summary ?? parseJson<ItemMeta>(row?.meta, {}).description ?? undefined;
      }
      const snippet = source ? makeSnippet(source, terms) : null;
      const matchedBy: SearchHit['matchedBy'] = [];
      if (terms.length && candidate.covered >= KEYWORD_COVERAGE) matchedBy.push('keyword');
      if (candidate.similar || !matchedBy.length) matchedBy.push('semantic');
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
  private fts<T>(sql: string, query: string, ...params: unknown[]): T[] {
    try {
      return this.ctx.repos.db.prepare(sql).all(query, ...params) as T[];
    } catch (error) {
      this.ctx.logger.debug('fts query failed', error);
      return [];
    }
  }
}

/** Good enough to be what the user meant: it contains the words, or is clearly about the same thing. */
function isSolid(candidate: Candidate): boolean {
  return candidate.covered >= KEYWORD_COVERAGE || (candidate.similar && candidate.confidence >= 0.6);
}
