import {
  ForgetHistoryRequest,
  HistorySyncRequest,
  isAutoExcluded,
  ListHistoryQuery,
  normalizeDomain,
  SaveHistoryRequest,
  type CaptureResponse,
  type ForgetHistoryResponse,
  type HistoryEntry,
  type HistorySyncResponse,
  type ListHistoryResponse,
} from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { parseDateBound } from '../repo/filters';
import type { HistoryCursor, HistoryFilter, HistoryRow } from '../repo/history.repo';
import { coverage, isUnspaced, queryConcepts } from '../search/concepts';
import { toIso } from '../util/clock';
import { badRequest, notFound } from '../util/errors';
import { newId } from '../util/ids';
import { normalizeUrl } from '../url/normalize';
import type { CaptureService } from './capture.service';
import type { SettingsService } from './settings.service';

/** How far back the history mirror reaches. */
export const HISTORY_KEEP_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * How much of the query a title or link must cover. Titles are short and there is no search by meaning here,
 * so one distinctive word out of two is enough ("成都那首歌" finds "成都 - 歌词"); common words are not.
 */
const MIN_COVERAGE = 0.4;

export type HistoryHit = HistoryEntry;

function toEntry(row: HistoryRow): HistoryEntry {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    domain: row.domain,
    lastVisitAt: toIso(row.last_visit_at),
    visitCount: row.visit_count,
    itemId: row.item_id,
  };
}

function decodeCursor(value: string | undefined): HistoryCursor | undefined {
  const [lastVisitAt, id] = (value ?? '').split('_').map(Number);
  return value && Number.isFinite(lastVisitAt) && Number.isFinite(id) ? { lastVisitAt: lastVisitAt!, id: id! } : undefined;
}

/**
 * The browser history, mirrored by the extension (titles and links only), so a page the user visited but
 * never saved can still be found — "那首《成都》的歌词页" after the tab was closed.
 */
export class HistoryService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly settings: SettingsService,
    private readonly capture: CaptureService,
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
        if (isAutoExcluded(entry.url, capture.excludedDomains) || this.settings.wasPaused(entry.lastVisitAt)) {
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

  /** Pages whose title or link match the query, best first; the latest visits when it has no words. */
  search(q: string, opts: HistoryFilter & { limit?: number } = {}): HistoryHit[] {
    const limit = Math.min(Math.max(opts.limit ?? 10, 1), 200);
    const { history } = this.ctx.repos;
    const concepts = queryConcepts(q);
    if (!concepts.length) return q.trim() ? [] : history.list(opts, undefined, limit).map(toEntry);
    const cover = coverage(concepts, history.count(), (fts) => history.matching(fts));
    const verbatim = isUnspaced(q) ? history.titled(q.trim(), opts, 50) : [];
    const exact = new Set(verbatim.map((row) => row.id));
    const seen = new Set<string>();
    return [...history.search(concepts.map((c) => c.fts).join(' OR '), opts, 400).filter((row) => !exact.has(row.id)), ...verbatim]
      .map((row, rank) => ({ row, rank, covered: exact.has(row.id) ? 1 : cover.of(row.id) }))
      .filter((hit) => hit.covered >= MIN_COVERAGE)
      .sort((a, b) => b.covered - a.covered || a.rank - b.rank)
      .filter(({ row }) => {
        // the same page under several links (session ids, anchors) is one result
        const key = `${row.domain}|${row.title}`;
        return !seen.has(key) && seen.add(key);
      })
      .slice(0, limit)
      .map(({ row }) => toEntry(row));
  }

  list(input: unknown): ListHistoryResponse {
    const query = ListHistoryQuery.parse(input);
    const { history } = this.ctx.repos;
    const filter: HistoryFilter = {
      from: parseDateBound(query.from, 'start'),
      to: parseDateBound(query.to, 'end'),
      domains: query.domain ? [query.domain] : undefined,
    };
    const total = history.count();
    const q = query.q?.trim();
    if (q) {
      // one character is too little to search for, but the first step of typing a filter
      const found = q.length === 1 ? history.titled(q, filter, query.limit).map(toEntry) : this.search(q, { ...filter, limit: query.limit });
      const entries = found.sort((a, b) => b.lastVisitAt.localeCompare(a.lastVisitAt)); // shown day by day
      return { entries, nextCursor: null, total };
    }
    const rows = history.list(filter, decodeCursor(query.cursor), query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      entries: page.map(toEntry),
      nextCursor: rows.length > query.limit && last ? `${last.last_visit_at}_${last.id}` : null,
      total,
    };
  }

  /** Puts pages from the history into the library; the service downloads their text in the background. */
  save(input: unknown): CaptureResponse {
    const { ids } = SaveHistoryRequest.parse(input);
    const rows = this.ctx.repos.history.get(ids);
    if (!rows.length) throw notFound('浏览记录');
    return this.capture.capture({
      clientSessionKey: newId('history'),
      source: 'history',
      tabs: rows.map((row) => ({ url: row.url, title: row.title, content: { kind: 'unavailable', reason: 'discarded' } })),
    });
  }

  /** Removes pages from the mirror, or a whole site (and optionally never records it again). */
  forget(input: unknown): ForgetHistoryResponse {
    const { ids, domain, exclude } = ForgetHistoryRequest.parse(input);
    const { repos } = this.ctx;
    let removed = 0;
    if (ids?.length) removed += repos.history.delete(ids);
    if (domain) {
      const site = normalizeDomain(domain);
      if (!/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u.test(site)) throw badRequest('网站地址不对');
      removed += repos.history.deleteSite(site);
      if (exclude) {
        const { excludedDomains } = this.settings.captureSettings();
        if (!excludedDomains.includes(site)) this.settings.update({ capture: { excludedDomains: [...excludedDomains, site] } });
      }
    }
    return { removed };
  }

  count(): number {
    return this.ctx.repos.history.count();
  }
}
