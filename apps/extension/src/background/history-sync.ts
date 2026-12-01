import { isAutoExcluded } from '@memory-catch/contract/rules';
import type { HistoryEntryInput } from '@memory-catch/contract';
import type { CaptureConfig } from './capture-config';

export interface HistoryVisit {
  url?: string;
  title?: string;
  lastVisitTime?: number;
  visitCount?: number;
}

export interface HistorySyncDeps {
  /** chrome.history.search({ text: '', startTime, maxResults }) */
  search: (startTime: number, maxResults: number) => Promise<HistoryVisit[]>;
  send: (entries: HistoryEntryInput[]) => Promise<unknown>;
  config: () => Promise<Pick<CaptureConfig, 'syncHistory' | 'excludedDomains'>>;
  storage: chrome.storage.StorageArea;
  now?: () => number;
}

/** First sync reaches this far back. */
export const HISTORY_BACKFILL_DAYS = 90;
const CURSOR_KEY = 'historyCursor';
const BATCH = 1000;
const MAX_RESULTS = 5000;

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
    if (!config.syncHistory) return 0;
    const now = this.deps.now?.() ?? Date.now();
    const cursor = ((await this.deps.storage.get(CURSOR_KEY))[CURSOR_KEY] as number | undefined) ?? now - HISTORY_BACKFILL_DAYS * 24 * 60 * 60_000;
    // a minute of overlap: visits are upserts, so nothing is counted twice
    const visits = await this.deps.search(cursor - 60_000, MAX_RESULTS);
    const entries: HistoryEntryInput[] = visits
      .filter((v): v is HistoryVisit & { url: string } => Boolean(v.url) && !isAutoExcluded(v.url!, config.excludedDomains))
      .map((v) => ({ url: v.url, title: (v.title ?? '').slice(0, 1000), lastVisitAt: v.lastVisitTime ?? now, visitCount: v.visitCount ?? 1 }));
    for (let i = 0; i < entries.length; i += BATCH) await this.deps.send(entries.slice(i, i + BATCH));
    const newest = visits.reduce((max, v) => Math.max(max, v.lastVisitTime ?? 0), cursor);
    await this.deps.storage.set({ [CURSOR_KEY]: newest });
    return entries.length;
  }
}
