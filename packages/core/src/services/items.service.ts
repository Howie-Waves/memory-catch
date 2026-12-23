import {
  ListItemsQuery,
  type BulkItemsRequest,
  type BulkItemsResponse,
  type Facets,
  type ItemDetail,
  type ItemKind,
  type ItemSummary,
  type ListItemsResponse,
  type PatchItemRequest,
} from '@memory-catch/contract';
import type { CoreContext } from '../context';
import type { EmbeddingService } from '../embed/service';
import { decodeCursor, encodeCursor, type ItemPatch } from '../repo/items.repo';
import { toDetail } from '../repo/rows';
import { toFilterSpec } from '../search/search.service';
import { notFound } from '../util/errors';

export class ItemsService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly embeddings: EmbeddingService,
  ) {}

  list(input: unknown): ListItemsResponse {
    const query = ListItemsQuery.parse(input);
    const { repos } = this.ctx;
    const rows = repos.items.list(toFilterSpec(query), decodeCursor(query.cursor), query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: repos.items.toSummaries(page),
      nextCursor: rows.length > query.limit && last ? encodeCursor({ lastCapturedAt: last.last_captured_at, id: last.id }) : null,
    };
  }

  get(id: number): ItemDetail {
    const { repos, config } = this.ctx;
    const row = repos.items.getRow(id);
    if (!row) throw notFound('条目');
    const tags = repos.items.tags(id).map((t) => t.tag);
    return toDetail(row, tags, repos.captures.forItem(id), repos.items.topicOf(id), config.maxDetailTextChars);
  }

  summary(id: number): ItemSummary {
    const [item] = this.ctx.repos.items.summaries([id]);
    if (!item) throw notFound('条目');
    return item;
  }

  summaries(ids: number[]): ItemSummary[] {
    return this.ctx.repos.items.summaries(ids);
  }

  patch(id: number, body: PatchItemRequest): ItemDetail {
    const { repos, clock } = this.ctx;
    if (!repos.items.getSummaryRow(id)) throw notFound('条目');
    repos.db.transaction(() => {
      const patch: ItemPatch = { updated_at: clock.now() };
      if (body.title !== undefined) patch.title = body.title;
      if (body.note !== undefined) patch.note = body.note?.trim() || null;
      if (body.status !== undefined) patch.status = body.status;
      if (body.kind !== undefined) patch.kind = body.kind;
      repos.items.update(id, patch);
      if (body.tags !== undefined) repos.items.setUserTags(id, body.tags);
      repos.items.syncFts(id);
    })();
    if (body.title !== undefined || body.note !== undefined || body.tags !== undefined) this.ctx.scheduler.schedule('card', { itemId: id });
    this.emit([id]);
    return this.get(id);
  }

  delete(id: number): void {
    if (!this.ctx.repos.items.delete(id)) throw notFound('条目');
    this.embeddings.removeItem(id);
    this.ctx.bus.emit({ type: 'item.deleted', id });
  }

  bulk(req: BulkItemsRequest): BulkItemsResponse {
    const { repos, clock } = this.ctx;
    const ids = req.ids.filter((id) => repos.items.getSummaryRow(id));
    if (req.action === 'delete') {
      for (const id of ids) this.delete(id);
      return { affected: ids.length };
    }
    if (req.action === 'reprocess') {
      for (const id of ids) this.reprocess(id);
      return { affected: ids.length };
    }
    repos.db.transaction(() => {
      for (const id of ids) {
        if (req.action === 'archive' || req.action === 'unarchive') {
          repos.items.update(id, { status: req.action === 'archive' ? 'archived' : 'active', updated_at: clock.now() });
        } else if (req.action === 'add_tags') {
          repos.items.addTags(id, req.tags ?? []);
          repos.items.syncFts(id);
        } else if (req.action === 'remove_tags') {
          repos.items.removeTags(id, req.tags ?? []);
          repos.items.syncFts(id);
        }
      }
    })();
    this.emit(ids);
    return { affected: ids.length };
  }

  /** Re-runs extraction (when there is no text yet) or understanding + indexing. */
  reprocess(id: number): ItemSummary {
    const { repos, scheduler, clock } = this.ctx;
    const row = repos.items.getSummaryRow(id);
    if (!row) throw notFound('条目');
    for (const type of ['extract', 'enrich', 'embed']) repos.jobs.clearFailed(type, id);
    if (!row.text_hash && row.content_source !== 'extension') {
      repos.items.update(id, { extract_state: 'pending', last_error: null, updated_at: clock.now() });
      scheduler.schedule('extract', { itemId: id, payload: { mode: 'fetch' } });
    } else {
      repos.items.update(id, {
        enrich_state: 'pending',
        embed_state: 'pending',
        enriched_hash: null,
        last_error: null,
        updated_at: clock.now(),
      });
      scheduler.schedule('enrich', { itemId: id, payload: { force: true } });
      scheduler.schedule('embed', { itemId: id });
    }
    this.emit([id]);
    return this.summary(id);
  }

  markOpened(id: number): ItemSummary {
    const { repos, clock } = this.ctx;
    const row = repos.items.getSummaryRow(id);
    if (!row) throw notFound('条目');
    repos.items.update(id, { open_count: row.open_count + 1, last_opened_at: clock.now() });
    this.emit([id]);
    return this.summary(id);
  }

  facets(): Facets {
    const raw = this.ctx.repos.items.facets();
    return { kinds: raw.kinds.map((k) => ({ kind: k.kind as ItemKind, count: k.count })), tags: raw.tags, domains: raw.domains };
  }

  private emit(ids: number[]): void {
    for (const item of this.ctx.repos.items.summaries(ids)) this.ctx.bus.emit({ type: 'item.updated', item });
  }
}
