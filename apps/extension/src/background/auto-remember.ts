import type { PageWatchState } from '@memory-catch/contract';
import { isAutoExcluded } from '@memory-catch/contract/rules';
import { isPaused, type CaptureConfig } from './capture-config';

export interface ReadingTab {
  id: number;
  url: string;
  title?: string;
  incognito?: boolean;
}

interface State {
  /** The page in front of the user, and since when. */
  reading: { tabId: number; url: string; since: number } | null;
  /** Time already spent on pages the user left again: coming back to one continues the count. */
  spent: Record<string, { ms: number; at: number }>;
  /** When pages were remembered. */
  remembered: Record<string, number>;
}

export interface AutoRememberDeps {
  getTab: (tabId: number) => Promise<ReadingTab | undefined>;
  /** Saves the page (source "auto", one session per day); resolves when handed to the capture engine. */
  remember: (tabId: number) => Promise<void>;
  config: () => Promise<Pick<CaptureConfig, 'autoRemember' | 'dwellSeconds' | 'excludedDomains' | 'pausedUntil'>>;
  /** The user came back to a page that is remembered already. */
  onKnownPage?: (tabId: number) => void;
  /** chrome.storage.session: in memory only, but it outlives the background worker, which the browser stops when idle. */
  storage: chrome.storage.StorageArea;
  now?: () => number;
  /** setTimeout, injectable for tests. */
  schedule?: (fn: () => void, ms: number) => void;
}

const KEY = 'reading';
/** How long a page stays "already remembered" in this browser session (avoids re-reading on every visit). */
const REMEMBERED_FOR_MS = 6 * 60 * 60_000;
/** Reading time of a page is forgotten when the user has not been back for this long. */
const SPENT_FOR_MS = 30 * 60_000;
const MAX_PAGES = 400;

const isWeb = (tab: ReadingTab | undefined): tab is ReadingTab => Boolean(tab && !tab.incognito && /^https?:\/\//.test(tab.url));

/** Keeps the newest entries that are younger than `maxAge`. */
function recent<T>(entries: Record<string, T>, at: (value: T) => number, now: number, maxAge: number): Record<string, T> {
  const kept = Object.entries(entries).filter(([, value]) => now - at(value) < maxAge);
  return Object.fromEntries(kept.length > MAX_PAGES ? kept.sort((a, b) => at(b[1]) - at(a[1])).slice(0, MAX_PAGES) : kept);
}

/**
 * Remembers pages the user actually reads: when the same page has been the active tab of a focused
 * window for `dwellSeconds` altogether, it is saved quietly (the tab stays open). Closing tabs as usual is then safe.
 */
export class AutoRemember {
  private state: State | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => void;

  constructor(private readonly deps: AutoRememberDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.schedule = deps.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
  }

  /** The user is now looking at this tab (switched to it, or another page opened in it). */
  onFocus(tabId: number): Promise<void> {
    return this.inTurn(async (state, at) => {
      const tab = await this.deps.getTab(tabId);
      const page = isWeb(tab) ? tab : null;
      if (page && state.reading?.tabId === tabId && state.reading.url === page.url) return;
      await this.count(state, at); // a page read long enough before the switch still counts
      state.reading = page ? { tabId, url: page.url, since: at } : null;
      if (!page) return;
      if (this.isRemembered(state, page.url, at)) this.deps.onKnownPage?.(tabId);
      else await this.checkWhenDue(state, page.url, at);
    });
  }

  /** The browser lost focus (another app, or no window): reading pauses. */
  onBlur(): Promise<void> {
    return this.inTurn(async (state, at) => {
      await this.count(state, at);
      state.reading = null;
    });
  }

  onRemoved(tabId: number): Promise<void> {
    return this.inTurn(async (state) => {
      if (state.reading?.tabId === tabId) state.reading = null; // too late to read it
    });
  }

  /** Saves the current page if it has been read long enough. Safe to call any time (timers, alarms, events). */
  check(): Promise<void> {
    return this.inTurn((state, at) => this.count(state, at));
  }

  /** Recording was paused, switched off or resumed: what was read until now does not count. */
  restart(): Promise<void> {
    return this.inTurn(async (state, at) => {
      state.spent = {};
      if (!state.reading) return;
      state.reading.since = at;
      await this.checkWhenDue(state, state.reading.url, at);
    });
  }

  /** These pages have been saved some other way (the user asked for it). */
  saved(urls: string[]): Promise<void> {
    return this.inTurn(async (state, at) => {
      for (const url of urls) state.remembered[url] = at;
    });
  }

  /** What is happening with this page, for the popup and the side panel. */
  watch(tab: ReadingTab | undefined): Promise<{ state: PageWatchState; secondsLeft: number | null }> {
    return this.inTurn(async (state, at) => {
      if (!isWeb(tab)) return { state: 'unsupported', secondsLeft: null };
      if (this.isRemembered(state, tab.url, at)) return { state: 'remembered', secondsLeft: null };
      const config = await this.deps.config();
      if (isAutoExcluded(tab.url, config.excludedDomains)) return { state: 'excluded', secondsLeft: null };
      if (!config.autoRemember || isPaused(config, at)) return { state: 'off', secondsLeft: null };
      const counting = state.reading?.tabId === tab.id && state.reading.url === tab.url;
      const left = config.dwellSeconds - this.spentOn(state, tab.url, at) / 1000;
      return { state: 'reading', secondsLeft: counting ? Math.max(0, left) : null };
    });
  }

  /** Adds the time since the last look to the page being read, and remembers it when that is enough. */
  private async count(state: State, at: number): Promise<void> {
    const { reading } = state;
    if (!reading) return;
    const config = await this.deps.config();
    if (!config.autoRemember || isPaused(config, at)) {
      reading.since = at;
      return;
    }
    const spent = this.spentOn(state, reading.url, at);
    state.spent[reading.url] = { ms: spent, at };
    reading.since = at;
    if (spent < config.dwellSeconds * 1000 || this.isRemembered(state, reading.url, at) || isAutoExcluded(reading.url, config.excludedDomains)) return;
    const tab = await this.deps.getTab(reading.tabId);
    if (!tab || tab.url !== reading.url) return; // another page has been opened in this tab
    state.remembered[tab.url] = at;
    // not waited for: reading a big page takes a while, and the user moves on meanwhile
    this.deps.remember(reading.tabId).catch(() => this.inTurn(async (now) => void delete now.remembered[tab.url])); // try again next time
  }

  private async checkWhenDue(state: State, url: string, at: number): Promise<void> {
    const left = (await this.deps.config()).dwellSeconds * 1000 - this.spentOn(state, url, at);
    this.schedule(() => void this.check(), Math.max(0, left) + 250);
  }

  /** Milliseconds spent on a page until now. */
  private spentOn(state: State, url: string, at: number): number {
    const before = state.spent[url];
    const now = state.reading?.url === url ? at - state.reading.since : 0;
    return (before && at - before.at < SPENT_FOR_MS ? before.ms : 0) + Math.max(0, now);
  }

  private isRemembered(state: State, url: string, at: number): boolean {
    const since = state.remembered[url];
    return since !== undefined && at - since < REMEMBERED_FOR_MS;
  }

  /** One step after another, each with the moment it was asked for: browser events arrive faster than they are handled. */
  private inTurn<T>(step: (state: State, at: number) => Promise<T>): Promise<T> {
    const at = this.now();
    const result = this.queue.then(async () => {
      this.state ??= ((await this.deps.storage.get(KEY))[KEY] as State | undefined) ?? { reading: null, spent: {}, remembered: {} };
      const state = this.state;
      const before = JSON.stringify(state);
      try {
        return await step(state, at);
      } finally {
        state.spent = recent(state.spent, (page) => page.at, at, SPENT_FOR_MS);
        state.remembered = recent(state.remembered, (since) => since, at, REMEMBERED_FOR_MS);
        if (JSON.stringify(state) !== before) await this.deps.storage.set({ [KEY]: state });
      }
    });
    this.queue = result.catch(() => undefined);
    return result;
  }
}
