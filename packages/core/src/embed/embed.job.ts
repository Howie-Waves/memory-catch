import type { CoreContext } from '../context';
import type { JobHandler } from '../jobs/types';
import type { CaptureService } from '../services/capture.service';
import { errorMessage } from '../util/errors';
import type { EmbeddingService } from './service';

/** Chunks an item for keyword search and, when enabled, embeds the chunks for semantic search. */
export function createEmbedHandler(ctx: CoreContext, embeddings: EmbeddingService, capture: CaptureService): JobHandler {
  return {
    type: 'embed',
    lane: 'embed',
    async run({ job }) {
      if (job.item_id === null) return;
      const row = ctx.repos.items.getSummaryRow(job.item_id);
      if (!row) return;
      try {
        await embeddings.indexItem(job.item_id);
      } catch (error) {
        // will be retried (or fail via onFailed): show it as waiting, not as running
        ctx.repos.items.update(job.item_id, { embed_state: 'pending' });
        capture.emitItems([job.item_id]);
        throw error;
      }
      capture.emitItems([job.item_id]);
    },
    onFailed(job, error) {
      const itemId = job.item_id;
      if (itemId === null || !ctx.repos.items.getSummaryRow(itemId)) return;
      ctx.repos.items.update(itemId, { embed_state: 'failed', last_error: `语义索引失败：${errorMessage(error)}` });
      capture.emitItems([itemId]);
    },
  };
}

/** Keeps an item's card vector in step with its summary, tags and note. */
export function createCardHandler(embeddings: EmbeddingService): JobHandler {
  return {
    type: 'card',
    lane: 'embed',
    async run({ job }) {
      if (job.item_id !== null) await embeddings.indexCard(job.item_id);
    },
  };
}
