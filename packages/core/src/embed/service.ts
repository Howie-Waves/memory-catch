import type { EmbedderStatus, ItemMeta } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { parseJson } from '../repo/rows';
import { chunkText } from '../text/chunk';
import { errorMessage } from '../util/errors';
import type { Embedder } from './types';
import { OFF_STATUS } from './types';
import { VectorIndex, type VectorHit } from './vector-index';

const BATCH_SIZE = 16;
/** Semantic hits must be within this cosine distance of the best hit. */
const SIMILARITY_WINDOW = 0.15;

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

  /** Chunks an item's text and (if enabled) embeds the chunks. */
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
    const chunks = repos.db.transaction(() => repos.chunks.replaceForItem(itemId, texts))();

    const embedder = this.embedder;
    if (!embedder) {
      this.index.removeItem(itemId);
      repos.items.update(itemId, { embed_state: 'skipped', updated_at: clock.now() });
      return 'skipped';
    }
    repos.items.update(itemId, { embed_state: 'running' });
    try {
      const inputs = chunks.map((chunk) => `${row.title}\n${chunk.text}`);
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
      return hits.filter((hit) => hit.score >= embedder.minSimilarity && hit.score >= top - SIMILARITY_WINDOW);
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
