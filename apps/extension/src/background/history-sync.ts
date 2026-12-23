import { isAutoExcluded } from '@memory-catch/contract/rules';
import type { HistoryEntryInput } from '@memory-catch/contract';
import { isPaused, type CaptureConfig } from './capture-config';

export interface HistoryVisit {
  url?: string;
  title?: string;
  lastVisitTime?: number;
  visitCount?: number;
}

export interface HistorySyncDeps {
  /** chrome.history.search({ text: '', startTime, endTime, maxResults }) */
  search: (startTime: number, endTime: number, maxResults: number) => Promise<HistoryVisit[]>;
  send: (entries: HistoryEntryInput[]) => Promise<unknown>;
  config: () => Promise<Pick<CaptureConfig, 'syncHistory' | 'excludedDomains' | 'pausedUntil'>>;
  storage: chrome.storage.StorageArea;
  now?: () => number;
}

/** First sync reaches this far back: about as long as Chrome itself keeps its history. */
export const HISTORY_BACKFILL_DAYS = 90;
const CURSOR_KEY = 'historyCursor';
const BATCH = 1000;
const MAX_RESULTS = 5000;
const SHORTEST_WINDOW_MS = 60_000;

/**
 * Mirrors the browser history (titles and links only) into Memory-Catch, so the assistant can find a page
 * the user visited and closed without saving it. Incremental: only visits since the last sync are sent.
 */
export class HistorySync {
  private running: Promise<number> | null = null;

  constructor(private readonly deps: HistorySyncDeps) {}

  /** Syncs new visits; returns how many were sent. Concurrent calls share one run. */
  sync(): Promise<number> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<number> {
    const config = await this.deps.config();
    const now = this.deps.now?.() ?? Date.now();
    // after a pause the service itself leaves out what was visited during it
    if (!config.syncHistory || isPaused(config, now)) return 0;
    const cursor = ((await this.deps.storage.get(CURSOR_KEY))[CURSOR_KEY] as number | undefined) ?? now - HISTORY_BACKFILL_DAYS * 24 * 60 * 60_000;
    // a minute of overlap: visits are upserts, so nothing is counted twice
    const visits = await this.collect(cursor - 60_000, now + 1);
    const entries = new Map<string, HistoryEntryInput>();
    for (const visit of visits) {
      if (!visit.url || entries.has(visit.url) || isAutoExcluded(visit.url, config.excludedDomains)) continue;
      entries.set(visit.url, { url: visit.url, title: (visit.title ?? '').slice(0, 1000), lastVisitAt: visit.lastVisitTime ?? now, visitCount: visit.visitCount ?? 1 });
    }
    const list = [...entries.values()].filter((entry) => entry.url.length <= 8192);
    for (let i = 0; i < list.length; i += BATCH) await this.deps.send(list.slice(i, i + BATCH));
    const newest = visits.reduce((max, visit) => Math.max(max, visit.lastVisitTime ?? 0), cursor);
    await this.deps.storage.set({ [CURSOR_KEY]: newest });
    return list.length;
  }

  /** Everything visited in a stretch of time, newest first. One question returns a limited number of pages, so a busy stretch is halved. */
  private async collect(from: number, to: number): Promise<HistoryVisit[]> {
    const found = await this.deps.search(from, to, MAX_RESULTS);
    if (found.length < MAX_RESULTS || to - from <= SHORTEST_WINDOW_MS) return found;
    const middle = Math.floor((from + to) / 2);
    return [...(await this.collect(middle, to)), ...(await this.collect(from, middle + 1))];
  }
}
