import type { EmbedderStatus, ItemMeta, TextFormat } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { parseJson } from '../repo/rows';
import { chunkText } from '../text/chunk';
import { errorMessage } from '../util/errors';
import type { Embedder } from './types';
import { OFF_STATUS } from './types';
import { VectorIndex, type ItemVectors, type VectorHit } from './vector-index';

const BATCH_SIZE = 16;
/** Recent queries keep their vector: typing in the search box repeats them a lot. */
const QUERY_CACHE_SIZE = 200;

/** Two pages are "related" from this share of the way between "not related" and "certainly the same subject". */
const RELATED_FROM = 0.25;

export interface SimilarItem {
  itemId: number;
  /** 0..1 */
  score: number;
}

/** An item found by meaning, with its best passage. */
export interface SemanticHit extends VectorHit {
  /** How sure we are that it is about the same thing, 0..1. */
  confidence: number;
  /** Far below the best match: supports a page found by its words, but is no reason to show one. */
  tail: boolean;
}

export interface VectorSearchProvider {
  /** Returns null when semantic search is unavailable (embeddings off or failing). */
  searchVectors(text: string, opts: { limit: number; allow?: Set<number> }): Promise<SemanticHit[] | null>;
  /** Passages of one item, most similar first; empty when semantic search is unavailable. */
  searchPassages?(text: string, itemId: number, limit: number): Promise<{ chunkId: number; confidence: number }[]>;
}

/**
 * Owns the current embedder and the in-memory vector index. "Indexing" an item
 * always produces text chunks (used by keyword search and snippets); vectors are
 * added only when an embedder is configured.
 */
export class EmbeddingService implements VectorSearchProvider {
  private embedder: Embedder | null = null;
  private readonly index = new VectorIndex();
  private indexLoaded = false;
  private unsubscribe: (() => void) | undefined;
  private lastError: string | null = null;
  private readonly queryCache = new Map<string, Float32Array>();

  constructor(
    private readonly ctx: CoreContext,
    private readonly factory: () => Embedder | null,
  ) {
    this.setEmbedder(factory());
  }

  get current(): Embedder | null {
    return this.embedder;
  }

  status(): EmbedderStatus {
    if (!this.embedder) return OFF_STATUS;
    const status = this.embedder.status();
    if (this.lastError && status.state !== 'loading') return { ...status, state: 'error', message: this.lastError };
    return status;
  }

  /** Re-creates the embedder from settings; queues re-embedding when the vector space changed. */
  reload(): void {
    const previous = this.embedder?.id ?? null;
    const next = this.factory();
    this.setEmbedder(next);
    if ((next?.id ?? null) !== previous) {
      this.indexLoaded = false;
      this.reindexMissing();
    }
  }

  /** Forgets the vectors held in memory: the data they came from has been replaced or deleted. */
  dropIndex(): void {
    this.index.reset(null);
    this.indexLoaded = false;
  }

  /** Queues an index job for every item without vectors for the current model. Returns how many. */
  reindexMissing(force = false): number {
    const { repos, scheduler } = this.ctx;
    const model = this.embedder?.id;
    const ids = force || !model
      ? repos.items.idsWhere('1 = 1')
      : repos.items.idsWhere(
          'NOT EXISTS (SELECT 1 FROM chunks c WHERE c.item_id = items.id AND c.embed_model = ? AND c.embedding IS NOT NULL)',
          model,
        );
    repos.db.transaction(() => {
      for (const itemId of ids) {
        repos.items.update(itemId, { embed_state: 'pending' });
        scheduler.schedule('embed', { itemId });
      }
    })();
    return ids.length;
  }

  /**
   * A few lines that say what the item is: title, the model's summary, tags, keywords and the user's note.
   * Embedded as one extra vector, it lets a Chinese question reach an English page through its Chinese
   * summary (and vice versa), which the page's own passages cannot.
   */
  private cardText(itemId: number): string | null {
    const { repos } = this.ctx;
    const row = repos.items.getRow(itemId);
    if (!row || (!row.summary && !row.note)) return null;
    const tags = repos.items.tags(itemId).map((t) => t.tag);
    const keywords = parseJson<string[]>(row.keywords, []);
    return [row.title, row.summary, tags.join('、'), keywords.join(', '), row.note]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join('\n');
  }

  /** Re-embeds only the item's card (after understanding, or when the user edits tags, note or title). */
  async indexCard(itemId: number): Promise<void> {
    const { repos } = this.ctx;
    if (!repos.items.getRow(itemId)) return;
    const card = repos.chunks.setCard(itemId, this.cardText(itemId));
    const embedder = this.embedder;
    if (!embedder) return;
    if (card) {
      const [vector] = await embedder.embed([card.text], 'passage');
      // the card may have been replaced while embedding
      if (vector && repos.chunks.get([card.id]).length) repos.chunks.setEmbedding(card.id, vector, embedder.id);
    }
    if (this.indexLoaded && this.index.model === embedder.id) {
      this.index.upsertItem(itemId, repos.chunks.embeddingsForItem(itemId, embedder.id));
    }
  }

  /** Items understood before cards existed (or whose card was lost) get one. Returns how many were queued. */
  backfillCards(): number {
    const { repos, scheduler } = this.ctx;
    const ids = repos.items.idsWhere(
      '(summary IS NOT NULL OR note IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM chunks c WHERE c.item_id = items.id AND c.idx = -1)',
    );
    repos.db.transaction(() => ids.forEach((itemId) => scheduler.schedule('card', { itemId })))();
    return ids.length;
  }

  /** Chunks an item's text and (if enabled) embeds the chunks and the item's card. */
  async indexItem(itemId: number): Promise<'done' | 'skipped'> {
    const { repos, clock } = this.ctx;
    const row = repos.items.getRow(itemId);
    if (!row) return 'skipped';
    const meta = parseJson<ItemMeta>(row.meta, {});
    const source = row.text?.trim()
      ? row.text
      : [row.title, row.summary, meta.description].filter((part) => part && part.trim()).join('\n\n');
    const format = row.text?.trim() ? (row.text_format as TextFormat) : 'plain';
    let texts = chunkText(source, { targetTokens: 350, overlapTokens: 50, maxChunks: 400, format });
    if (!texts.length) texts = [row.title];
    const cardText = row.text?.trim() ? this.cardText(itemId) : null; // title-only items: the passage already is the card
    const chunks = repos.db.transaction(() => {
      const passages = repos.chunks.replaceForItem(itemId, texts);
      const card = repos.chunks.setCard(itemId, cardText);
      return card ? [...passages, card] : passages;
    })();

    const embedder = this.embedder;
    if (!embedder) {
      this.index.removeItem(itemId);
      repos.items.update(itemId, { embed_state: 'skipped', updated_at: clock.now() });
      return 'skipped';
    }
    repos.items.update(itemId, { embed_state: 'running' });
    try {
      const inputs = chunks.map((chunk) => (chunk.idx < 0 ? chunk.text : `${row.title}\n${chunk.text}`));
      const vectors: Float32Array[] = [];
      for (let i = 0; i < inputs.length; i += BATCH_SIZE) {
        vectors.push(...(await embedder.embed(inputs.slice(i, i + BATCH_SIZE), 'passage')));
      }
      repos.db.transaction(() => {
        chunks.forEach((chunk, i) => repos.chunks.setEmbedding(chunk.id, vectors[i]!, embedder.id));
      })();
      if (this.indexLoaded && this.index.model === embedder.id) {
        this.index.upsertItem(itemId, repos.chunks.embeddingsForItem(itemId, embedder.id));
      }
      this.lastError = null;
      repos.items.update(itemId, { embed_state: 'done', updated_at: clock.now() });
      return 'done';
    } catch (error) {
      this.lastError = errorMessage(error);
      throw error;
    }
  }

  async searchVectors(text: string, opts: { limit: number; allow?: Set<number> }): Promise<SemanticHit[] | null> {
    const embedder = this.embedder;
    if (!embedder) return null;
    try {
      this.ensureIndex(embedder);
      if (!this.index.size) return [];
      const query = await this.queryVector(embedder, text);
      if (!query) return [];
      // drop pages that are not related at all, and mark the long tail far below the best match
      const hits = this.index.search(query, { ...opts, minScore: embedder.minSimilarity });
      const floor = (hits[0]?.score ?? 0) - embedder.similarityWindow;
      const range = embedder.strongSimilarity - embedder.minSimilarity;
      return hits.map((hit) => ({
        ...hit,
        confidence: 0.2 + 0.8 * Math.min(1, Math.max(0, (hit.score - embedder.minSimilarity) / range)),
        tail: hit.score < floor,
      }));
    } catch (error) {
      this.ctx.logger.warn('语义检索不可用，已退回关键词检索', error);
      return null;
    }
  }

  async searchPassages(text: string, itemId: number, limit: number): Promise<{ chunkId: number; confidence: number }[]> {
    const embedder = this.embedder;
    if (!embedder) return [];
    try {
      this.ensureIndex(embedder);
      const query = await this.queryVector(embedder, text);
      const range = embedder.strongSimilarity - embedder.minSimilarity;
      return (query ? this.index.searchItem(query, itemId, limit) : [])
        .map((hit) => ({ chunkId: hit.chunkId, confidence: Math.min(1, (hit.score - embedder.minSimilarity) / range) }))
        .filter((hit) => hit.confidence > 0);
    } catch (error) {
      this.ctx.logger.warn('语义检索不可用', error);
      return [];
    }
  }

  /** One vector per item for comparing whole pages with each other; null when semantic search is off. */
  itemVectors(): ItemVectors | null {
    if (!this.embedder) return null;
    this.ensureIndex(this.embedder);
    return this.index.itemVectors();
  }

  /** From which similarity on two whole pages are worth mentioning together; null when semantic search is off. */
  get relatedFrom(): number | null {
    return this.embedder ? this.embedder.minSimilarity + RELATED_FROM * (this.embedder.strongSimilarity - this.embedder.minSimilarity) : null;
  }

  /** Keeps the pages that really belong together; the score becomes 0..1. */
  private onlyRelated(hits: { itemId: number; score: number }[]): SimilarItem[] {
    const { embedder, relatedFrom } = this;
    if (!embedder || relatedFrom === null) return [];
    const range = embedder.strongSimilarity - embedder.minSimilarity;
    return hits
      .filter((hit) => hit.score >= relatedFrom)
      .map((hit) => ({ itemId: hit.itemId, score: Math.min(1, (hit.score - embedder.minSimilarity) / range) }));
  }

  /** Items whose content is closest to this one. */
  similarItems(itemId: number, limit: number, skip?: (itemId: number) => boolean): SimilarItem[] {
    if (!this.embedder) return [];
    this.ensureIndex(this.embedder);
    const vector = this.index.itemVector(itemId);
    return vector ? this.onlyRelated(this.index.nearestItems(vector, limit, (id) => id === itemId || Boolean(skip?.(id)))) : [];
  }

  /** Items closest to a text that is not saved (e.g. the title of the page open in the browser). */
  async similarToText(text: string, limit: number, skip?: (itemId: number) => boolean): Promise<SimilarItem[]> {
    const embedder = this.embedder;
    if (!embedder) return [];
    try {
      this.ensureIndex(embedder);
      if (!this.index.size) return [];
      const key = `passage|${embedder.id}|${text}`;
      let vector = this.queryCache.get(key);
      if (!vector) {
        [vector] = await embedder.embed([text], 'passage');
        if (!vector) return [];
        this.remember(key, vector);
      }
      return this.onlyRelated(this.index.nearestItems(this.index.relativePassage(vector), limit, skip));
    } catch (error) {
      this.ctx.logger.warn('语义检索不可用', error);
      return [];
    }
  }

  /** Loads the model and the index ahead of the first search, when there is something to search. */
  async warmUp(): Promise<void> {
    const embedder = this.embedder;
    if (!embedder) return;
    try {
      this.ensureIndex(embedder);
      if (this.index.size) await this.queryVector(embedder, '预热');
    } catch (error) {
      this.ctx.logger.debug('语义模型预热失败', error);
    }
  }

  private async queryVector(embedder: Embedder, text: string): Promise<Float32Array | undefined> {
    const key = `query|${embedder.id}|${text}`;
    const cached = this.queryCache.get(key);
    if (cached) {
      this.queryCache.delete(key); // most recently used goes last
      this.queryCache.set(key, cached);
      return cached;
    }
    const [vector] = await embedder.embed([text], 'query');
    if (vector) this.remember(key, vector);
    return vector;
  }

  private remember(key: string, vector: Float32Array): void {
    this.queryCache.set(key, vector);
    if (this.queryCache.size > QUERY_CACHE_SIZE) this.queryCache.delete(this.queryCache.keys().next().value!);
  }

  removeItem(itemId: number): void {
    this.index.removeItem(itemId);
  }

  async dispose(): Promise<void> {
    this.unsubscribe?.();
    await this.embedder?.dispose?.();
  }

  private ensureIndex(embedder: Embedder): void {
    if (this.indexLoaded && this.index.model === embedder.id) return;
    this.index.load(embedder.id, this.ctx.repos.chunks.embeddings(embedder.id), embedder.centres);
    this.indexLoaded = true;
  }

  private setEmbedder(embedder: Embedder | null): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    const old = this.embedder;
    this.embedder = embedder;
    this.lastError = null;
    if (old && old !== embedder) void old.dispose?.();
    if (embedder?.onStatus) {
      this.unsubscribe = embedder.onStatus(() => {
        this.ctx.bus.emit({ type: 'embedder.status', embedder: this.status() });
      });
    }
    this.ctx.bus.emit({ type: 'embedder.status', embedder: this.status() });
  }
}
