import type { EmbedderStatus, ItemMeta } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { parseJson } from '../repo/rows';
import { chunkText } from '../text/chunk';
import { errorMessage } from '../util/errors';
import type { Embedder } from './types';
import { OFF_STATUS } from './types';
import { VectorIndex, type VectorHit } from './vector-index';

const BATCH_SIZE = 16;

export interface VectorSearchProvider {
  /** Returns null when semantic search is unavailable (embeddings off or failing). */
  searchVectors(text: string, opts: { topK: number; allow?: Set<number> }): Promise<VectorHit[] | null>;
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
    for (const itemId of ids) {
      repos.items.update(itemId, { embed_state: 'pending' });
      scheduler.schedule('embed', { itemId });
    }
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
    for (const itemId of ids) scheduler.schedule('card', { itemId });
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
    let texts = chunkText(source, { targetTokens: 350, overlapTokens: 50, maxChunks: 400 });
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

  async searchVectors(text: string, opts: { topK: number; allow?: Set<number> }): Promise<VectorHit[] | null> {
    const embedder = this.embedder;
    if (!embedder) return null;
    try {
      this.ensureIndex(embedder.id);
      if (!this.index.size) return [];
      const [query] = await embedder.embed([text], 'query');
      if (!query) return [];
      const hits = this.index.search(query, opts);
      const top = hits[0]?.score ?? 0;
      // drop chunks that are not related at all, and long tails far below the best match
      return hits.filter((hit) => hit.score >= embedder.minSimilarity && hit.score >= top - embedder.similarityWindow);
    } catch (error) {
      this.ctx.logger.warn('语义检索不可用，已退回关键词检索', error);
      return null;
    }
  }

  removeItem(itemId: number): void {
    this.index.removeItem(itemId);
  }

  async dispose(): Promise<void> {
    this.unsubscribe?.();
    await this.embedder?.dispose?.();
  }

  private ensureIndex(model: string): void {
    if (this.indexLoaded && this.index.model === model) return;
    this.index.load(model, this.ctx.repos.chunks.embeddings(model));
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
