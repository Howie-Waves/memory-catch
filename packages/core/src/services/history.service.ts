import { HistorySyncRequest, isAutoExcluded, type HistorySyncResponse } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { buildFtsQuery } from '../search/fts-query';
import { queryTerms } from '../text/segment';
import { toIso } from '../util/clock';
import { normalizeUrl } from '../url/normalize';
import type { SettingsService } from './settings.service';

/** How far back the history mirror reaches. */
export const HISTORY_KEEP_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface HistoryHit {
  id: number;
  title: string;
  url: string;
  domain: string;
  lastVisitAt: string;
  visitCount: number;
  /** The library item for this page, when it was saved too. */
  itemId: number | null;
}

/**
 * The browser history, mirrored by the extension (titles and links only), so the assistant can find a
 * page the user visited but never saved — "那首《成都》的歌词页" after the tab was closed.
 */
export class HistoryService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly settings: SettingsService,
  ) {}

  sync(input: unknown): HistorySyncResponse {
    const { entries } = HistorySyncRequest.parse(input);
    const capture = this.settings.captureSettings();
    if (!capture.syncHistory) return { stored: 0, skipped: entries.length };
    const { repos, clock } = this.ctx;
    let stored = 0;
    let skipped = 0;
    repos.db.transaction(() => {
      for (const entry of entries) {
        if (isAutoExcluded(entry.url, capture.excludedDomains)) {
          skipped++;
          continue;
        }
        const { urlKey, domain } = normalizeUrl(entry.url);
        repos.history.upsert({ urlKey, url: entry.url, title: entry.title, domain, lastVisitAt: entry.lastVisitAt, visitCount: entry.visitCount });
        stored++;
      }
      repos.history.prune(clock.now() - HISTORY_KEEP_DAYS * DAY_MS);
    })();
    return { stored, skipped };
  }

  /** Pages whose title or link match the query (or the latest visits when it has no words), newest first among equals. */
  search(q: string, opts: { from?: number; to?: number; limit?: number } = {}): HistoryHit[] {
    const { repos } = this.ctx;
    const limit = Math.min(Math.max(opts.limit ?? 10, 1), 30);
    const fts = buildFtsQuery(queryTerms(q), { prefixLast: true });
    const rows = fts ? repos.history.search(fts, { ...opts, limit }) : repos.history.recent({ ...opts, limit });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      url: row.url,
      domain: row.domain,
      lastVisitAt: toIso(row.last_visit_at),
      visitCount: row.visit_count,
      itemId: repos.items.findByUrlKey(row.url_key)?.id ?? null,
    }));
  }

  count(): number {
    return this.ctx.repos.history.count();
  }
}
