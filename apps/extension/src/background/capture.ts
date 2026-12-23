import { ApiError, type ApiClient } from '@memory-catch/client';
import { MAX_PDF_BYTES, type CaptureTabInput, type CatchTabsResult, type SessionSource } from '@memory-catch/contract';
import type { ExtensionSettings } from '../shared/settings';
import { extractTabContent } from './extract';
import { groupTitleOf, isWebUrl, isSelfUrl, tabUrl } from './tabs';
import type { Wal, WalEntry } from './wal';

/** Tabs per request; large captures are split into several requests under one session key. */
const BATCH = 10;
const EXTRACT_CONCURRENCY = 4;
const MAX_URL_CHARS = 8192;
/** Pages remembered on their own that wait for the service; beyond this the oldest are let go. */
const MAX_WAITING_AUTO = 300;

interface Sent {
  sessionId: number | null;
  /** Tabs the service did not take (position in the entry, and why). */
  refused: Map<number, string>;
}

export interface EngineDeps {
  chrome: typeof chrome;
  wal: Wal;
  getSettings: () => Promise<ExtensionSettings>;
  apiFor: (serverUrl: string) => Pick<ApiClient, 'capture' | 'uploadPdf'>;
  fetchImpl?: typeof fetch;
  extractTimeoutMs?: number;
  uuid?: () => string;
  /** Called whenever the pending queue may have changed (badge refresh). */
  onQueueChange?: () => void;
  /** These tabs are safe to close: saved by the service, or kept here until it is back. */
  onSafe?: (tabs: chrome.tabs.Tab[]) => void;
}

export interface CaptureOptions {
  source: SessionSource;
  close: boolean;
  /** Add to this server session instead of starting a new one (pages remembered on the same day). */
  sessionKey?: string;
  sessionName?: string;
  note?: string;
  /** Show the new session in Memory-Catch afterwards (used for "catch window"). */
  openSessionPage?: boolean;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Captures tabs: extract content → persist to the local WAL → send to the
 * server → close tabs. Tabs are only ever closed after their content is
 * persisted (server acknowledgement or local WAL), so nothing is lost when the
 * service is down.
 */
export class CaptureEngine {
  private readonly fetchImpl: typeof fetch;
  private flushing: Promise<{ flushed: number; failed: number }> | null = null;

  constructor(private readonly deps: EngineDeps) {
    this.fetchImpl = deps.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async captureTabs(tabs: chrome.tabs.Tab[], opts: CaptureOptions): Promise<CatchTabsResult> {
    const settings = await this.deps.getSettings();
    const skipped: CatchTabsResult['skipped'] = [];
    const candidates: chrome.tabs.Tab[] = [];
    for (const tab of tabs) {
      const url = tabUrl(tab);
      if (tab.id === undefined || !isWebUrl(url) || url.length > MAX_URL_CHARS) skipped.push({ title: tab.title ?? url, url, reason: 'restricted' });
      else if (isSelfUrl(url, settings.serverUrl)) skipped.push({ title: tab.title ?? url, url, reason: 'self' });
      else candidates.push(tab);
    }
    if (!candidates.length) return { sessionId: null, captured: 0, skipped, closed: 0, queued: false };

    const captureTabs = await mapLimit(candidates, EXTRACT_CONCURRENCY, (tab) => this.toCaptureTab(tab, opts));
    const entry: WalEntry = {
      key: this.deps.uuid?.() ?? crypto.randomUUID(),
      ...(opts.sessionKey ? { sessionKey: opts.sessionKey } : {}),
      source: opts.source,
      sessionName: opts.sessionName,
      tabs: captureTabs,
      createdAt: Date.now(),
      attempts: 0,
    };
    await this.deps.wal.put(entry);

    let sent: Sent = { sessionId: null, refused: new Map() };
    let queued = false;
    try {
      sent = await this.send(entry, settings.serverUrl);
    } catch (error) {
      queued = true;
      await this.deps.wal.put({ ...entry, attempts: 1, lastError: error instanceof Error ? error.message : String(error) });
      if (opts.source === 'auto') await this.deps.wal.trim('auto', MAX_WAITING_AUTO);
    }
    this.deps.onQueueChange?.();

    const { sessionId, refused } = sent;
    for (const [index, reason] of refused) skipped.push({ title: captureTabs[index]!.title ?? '', url: captureTabs[index]!.url, reason });
    const saved = candidates.filter((_, index) => !refused.has(index));
    if (saved.length) this.deps.onSafe?.(saved);
    const closed = opts.close && saved.length ? await this.closeTabs(saved, sessionId, settings.serverUrl, Boolean(opts.openSessionPage)) : 0;
    if (!opts.close && opts.openSessionPage && sessionId !== null) {
      await this.deps.chrome.tabs.create({ url: `${settings.serverUrl}/sessions/${sessionId}` });
    }
    return { sessionId, captured: saved.length, skipped, closed, queued };
  }

  /** Retries every capture still waiting in the WAL. Safe to call concurrently. */
  flushPending(): Promise<{ flushed: number; failed: number }> {
    this.flushing ??= this.doFlush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async doFlush(): Promise<{ flushed: number; failed: number }> {
    const { serverUrl } = await this.deps.getSettings();
    let flushed = 0;
    let failed = 0;
    for (const entry of await this.deps.wal.list()) {
      try {
        await this.send(entry, serverUrl);
        flushed++;
      } catch (error) {
        failed++;
        const failedEntry = { ...entry, attempts: entry.attempts + 1, lastError: error instanceof Error ? error.message : String(error) };
        if (error instanceof ApiError && [400, 413, 422].includes(error.status)) await this.simplify(failedEntry);
        else await this.deps.wal.put(failedEntry);
        // the service is still down, or does not know this extension yet: the rest would fail as well
        if (error instanceof ApiError && (error.isNetwork || error.status === 403)) break;
      }
    }
    if (flushed || failed) this.deps.onQueueChange?.();
    return { flushed, failed };
  }

  private async toCaptureTab(tab: chrome.tabs.Tab, opts: CaptureOptions): Promise<CaptureTabInput> {
    const { content, title } = await extractTabContent(this.deps.chrome, tab, this.fetchImpl, this.deps.extractTimeoutMs);
    const url = tabUrl(tab);
    return {
      url,
      title: (tab.title || title || url).slice(0, 1000),
      ...(tab.favIconUrl && tab.favIconUrl.length < 20_000 ? { favIconUrl: tab.favIconUrl } : {}),
      ...(opts.note ? { note: opts.note.slice(0, 2000) } : {}),
      tabMeta: {
        tabId: tab.id,
        windowId: tab.windowId,
        pinned: Boolean(tab.pinned),
        ...(tab.lastAccessed ? { lastAccessed: tab.lastAccessed } : {}),
        groupTitle: await groupTitleOf(this.deps.chrome, tab.groupId),
        closed: opts.close,
      },
      content,
    };
  }

  /**
   * The service cannot read an entry, and will not on the next try either. A page that is the matter must not
   * hold up the others, and its link must not get lost: tabs go one by one, then without their text.
   */
  private async simplify(entry: WalEntry): Promise<void> {
    if (entry.tabs.length > 1) {
      for (const [i, tab] of entry.tabs.entries()) await this.deps.wal.put({ ...entry, key: `${entry.key}-${i}`, sessionKey: entry.sessionKey ?? entry.key, tabs: [tab] });
      await this.deps.wal.delete(entry.key);
      return;
    }
    const [tab] = entry.tabs;
    await this.deps.wal.put({ ...entry, tabs: tab ? [{ url: tab.url, title: tab.title, content: { kind: 'unavailable', reason: 'error' } }] : [] });
  }

  /** Sends one WAL entry (in batches), uploads PDFs, then removes the entry. */
  private async send(entry: WalEntry, serverUrl: string): Promise<Sent> {
    const api = this.deps.apiFor(serverUrl);
    let sessionId: number | null = null;
    const refused = new Map<number, string>();
    const pdfUploads: { itemId: number; url: string }[] = [];
    for (let i = 0; i < entry.tabs.length; i += BATCH) {
      const batch = entry.tabs.slice(i, i + BATCH);
      const response = await api.capture({ clientSessionKey: entry.sessionKey ?? entry.key, source: entry.source, sessionName: entry.sessionName, tabs: batch });
      sessionId = response.sessionId;
      for (const result of response.results) {
        if (result.status === 'skipped') refused.set(i + result.index, result.reason ?? 'restricted');
        if (result.needsPdfUpload && result.itemId !== null) pdfUploads.push({ itemId: result.itemId, url: batch[result.index]!.url });
      }
    }
    await this.deps.wal.delete(entry.key);
    for (const upload of pdfUploads) await this.uploadPdf(api, upload.itemId, upload.url);
    return { sessionId, refused };
  }

  /** Best effort: the server downloads the PDF itself if this fails. */
  private async uploadPdf(api: Pick<ApiClient, 'uploadPdf'>, itemId: number, url: string): Promise<void> {
    try {
      const response = await this.fetchImpl(url, { credentials: 'include', signal: AbortSignal.timeout(60_000) });
      if (!response.ok) return;
      const length = Number(response.headers.get('content-length') ?? 0);
      if (length > MAX_PDF_BYTES) return;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > MAX_PDF_BYTES || bytes[0] !== 0x25) return; // not "%PDF"
      await api.uploadPdf(itemId, bytes);
    } catch {
      // ignore
    }
  }

  private async closeTabs(tabs: chrome.tabs.Tab[], sessionId: number | null, serverUrl: string, openSessionPage: boolean): Promise<number> {
    const chromeApi = this.deps.chrome;
    const ids = tabs.map((t) => t.id!);
    const byWindow = new Map<number, number[]>();
    for (const tab of tabs) byWindow.set(tab.windowId, [...(byWindow.get(tab.windowId) ?? []), tab.id!]);
    const sessionUrl = sessionId !== null ? `${serverUrl}/sessions/${sessionId}` : null;

    for (const [windowId, closing] of byWindow) {
      const all = await chromeApi.tabs.query({ windowId });
      const emptiesWindow = all.every((tab) => closing.includes(tab.id!));
      // never let Chrome close the whole window; show the result instead
      if (emptiesWindow || (openSessionPage && sessionUrl)) {
        await chromeApi.tabs.create({ windowId, url: sessionUrl ?? 'chrome://newtab/', active: true });
      }
    }
    try {
      await chromeApi.tabs.remove(ids);
      return ids.length;
    } catch {
      // some tabs may have been closed by the user meanwhile; close the rest one by one
      let closed = 0;
      for (const id of ids) {
        try {
          await chromeApi.tabs.remove(id);
          closed++;
        } catch {
          // already gone
        }
      }
      return closed;
    }
  }
}
