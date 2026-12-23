import {
  ActivityQuery,
  isAutoExcluded,
  PageContextRequest,
  RelatedQuery,
  ResurfaceQuery,
  type ActivityResponse,
  type PageContextResponse,
  type RelatedItem,
  type RelatedResponse,
  type ResurfacedItem,
  type ResurfaceResponse,
} from '@memory-catch/contract';
import type { CoreContext } from '../context';
import type { EmbeddingService, SimilarItem } from '../embed/service';
import type { SettingsService } from '../services/settings.service';
import { isCapturableUrl, normalizeUrl } from '../url/normalize';
import { localDay, startOfLocalDay } from '../util/day';
import { notFound } from '../util/errors';
import { sha1 } from '../util/text';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A page counts as "maybe forgotten" when it was saved at least this long ago … */
const OLD_AFTER_MS = 14 * DAY_MS;
/** … and has not been opened from here for this long. */
const UNOPENED_FOR_MS = 45 * DAY_MS;
/** What the user has been reading: pages of the last days. */
const RECENT_MS = 3 * DAY_MS;
const SNOOZE_MS = 30 * DAY_MS;
/** How closely an old page must fit a recent one to be brought up for it (0..1). */
const BECAUSE_SCORE = 0.4;

/** Things the library can say without being asked: what was read when, what belongs together, what was forgotten. */
export class InsightsService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly embeddings: EmbeddingService,
    private readonly settings: Pick<SettingsService, 'captureSettings'>,
  ) {}

  activity(input: unknown): ActivityResponse {
    const { days } = ActivityQuery.parse(input);
    const now = this.ctx.clock.now();
    const counts = new Map(Array.from({ length: days }, (_, i) => [localDay(startOfLocalDay(now, i + 1 - days)), { read: 0, saved: 0 }]));
    for (const { captured_at: at, source } of this.ctx.repos.captures.since(startOfLocalDay(now, 1 - days))) {
      const day = counts.get(localDay(at));
      // an import brings years of pages in at once: that is not reading
      if (day && source !== 'import') day[source === 'auto' ? 'read' : 'saved']++;
    }
    return { days: [...counts].map(([day, count]) => ({ day, ...count })) };
  }

  related(id: number, input: unknown): RelatedResponse {
    const { limit } = RelatedQuery.parse(input);
    if (!this.ctx.repos.items.getSummaryRow(id)) throw notFound('条目');
    return { related: this.toRelated(this.closeTo(id, limit)) };
  }

  /** What the library knows about the page that is open in the browser. */
  async pageContext(input: unknown): Promise<PageContextResponse> {
    const { url, title, limit } = PageContextRequest.parse(input);
    if (!isCapturableUrl(url)) return { item: null, related: [], excluded: true };
    const { repos } = this.ctx;
    const excluded = isAutoExcluded(url, this.settings.captureSettings().excludedDomains);
    const saved = repos.items.findByUrlKey(normalizeUrl(url).urlKey);
    let close = saved ? this.closeTo(saved.id, limit) : [];
    // on excluded sites (mail, banks) not even the title is looked at
    if (!close.length && !excluded && title.trim()) {
      const inactive = this.inactive();
      close = await this.embeddings.similarToText(title.trim(), limit, (id) => id === saved?.id || inactive.has(id));
    }
    return { item: saved ? (repos.items.summaries([saved.id])[0] ?? null) : null, related: this.toRelated(close), excluded };
  }

  /**
   * Old pages worth a second look: first those that fit what the user has been reading lately, then pages
   * saved on purpose and never opened again (a few each day, the same ones all day).
   */
  resurface(input: unknown): ResurfaceResponse {
    const { limit } = ResurfaceQuery.parse(input);
    const { repos, clock } = this.ctx;
    const now = clock.now();
    const forgotten = repos.items.forgotten({ savedBefore: now - OLD_AFTER_MS, openedBefore: now - UNOPENED_FOR_MS, now });
    const candidates = new Set(forgotten.map((row) => row.id));
    if (!candidates.size) return { items: [] };

    const picked = new Map<number, { score: number; because: number }>();
    for (const recent of repos.items.recentIds(now - RECENT_MS, 24)) {
      for (const { itemId, score } of this.embeddings.similarItems(recent, 2, (id) => !candidates.has(id))) {
        if (score >= BECAUSE_SCORE && score > (picked.get(itemId)?.score ?? 0)) picked.set(itemId, { score, because: recent });
      }
    }
    const chosen = [...picked].sort((a, b) => b[1].score - a[1].score).slice(0, limit).map(([id, { because }]) => ({ id, because: because as number | null }));
    const today = localDay(now);
    const byChance = forgotten
      .filter((row) => row.origin === 'manual' && !picked.has(row.id))
      .map((row) => ({ id: row.id, order: sha1(`${today}|${row.id}`) }))
      .sort((a, b) => a.order.localeCompare(b.order));
    for (const { id } of byChance.slice(0, limit - chosen.length)) chosen.push({ id, because: null });

    const items = new Map(repos.items.summaries(chosen.flatMap(({ id, because }) => (because === null ? [id] : [id, because]))).map((item) => [item.id, item]));
    return {
      items: chosen.flatMap(({ id, because }): ResurfacedItem[] => {
        const item = items.get(id);
        const reason = because === null ? undefined : items.get(because);
        return item ? [{ item, because: reason ? { id: reason.id, title: reason.title } : null }] : [];
      }),
    };
  }

  /** "Not now": the page is left alone for a month. */
  snooze(id: number): void {
    const { repos, clock } = this.ctx;
    if (!repos.items.getSummaryRow(id)) throw notFound('条目');
    repos.items.update(id, { snoozed_until: clock.now() + SNOOZE_MS });
  }

  /** Pages close in meaning, or, without semantic search, pages that share tags. */
  private closeTo(id: number, limit: number): SimilarItem[] {
    const inactive = this.inactive();
    if (this.embeddings.current) return this.embeddings.similarItems(id, limit, (other) => inactive.has(other));
    return this.ctx.repos.items
      .sharingTags(id, limit)
      .map((row) => ({ itemId: row.id, score: row.shared / row.total }));
  }

  private inactive(): Set<number> {
    return new Set(this.ctx.repos.items.idsWhere("status != 'active'"));
  }

  private toRelated(close: SimilarItem[]): RelatedItem[] {
    const items = new Map(this.ctx.repos.items.summaries(close.map((c) => c.itemId)).map((item) => [item.id, item]));
    return close.flatMap(({ itemId, score }) => {
      const item = items.get(itemId);
      return item ? [{ item, score: Number(score.toFixed(3)) }] : [];
    });
  }
}
