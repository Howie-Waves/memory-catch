import { isAutoExcluded } from '@memory-catch/contract/rules';
import type { CaptureConfig } from './capture-config';

export interface ReadingTab {
  id: number;
  url: string;
  title?: string;
  incognito?: boolean;
}

interface Reading {
  tabId: number;
  url: string;
  since: number;
}

export interface AutoRememberDeps {
  getTab: (tabId: number) => Promise<ReadingTab | undefined>;
  /** Saves the page (source "auto", one session per day); resolves when handed to the capture engine. */
  remember: (tabId: number) => Promise<void>;
  config: () => Promise<Pick<CaptureConfig, 'autoRemember' | 'dwellSeconds' | 'excludedDomains'>>;
  now?: () => number;
  /** setTimeout, injectable for tests. */
  schedule?: (fn: () => void, ms: number) => void;
}

/** How long a page stays "already remembered" in this browser session (avoids re-reading on every visit). */
const REMEMBERED_FOR_MS = 6 * 60 * 60_000;

/**
 * Remembers pages the user actually reads: when the same page has been the active tab of a focused
 * window for `dwellSeconds`, it is saved quietly (the tab stays open). Closing tabs as usual is then safe.
 */
export class AutoRemember {
  private reading: Reading | null = null;
  private readonly remembered = new Map<string, number>();
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => void;

  constructor(private readonly deps: AutoRememberDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.schedule = deps.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
  }

  /** The user is now looking at this tab (activated, or its page finished loading while active). */
  async onFocus(tabId: number): Promise<void> {
    await this.check(); // a page read long enough before the switch still counts
    const tab = await this.deps.getTab(tabId);
    if (!tab || tab.incognito || !/^https?:\/\//.test(tab.url)) {
      this.reading = null;
      return;
    }
    if (this.reading?.tabId === tabId && this.reading.url === tab.url) return;
    this.reading = { tabId, url: tab.url, since: this.now() };
    const { dwellSeconds } = await this.deps.config();
    this.schedule(() => void this.check(), dwellSeconds * 1000 + 250);
  }

  /** The browser lost focus (another app, or no window): reading pauses. */
  async onBlur(): Promise<void> {
    await this.check();
    this.reading = null;
  }

  onRemoved(tabId: number): void {
    if (this.reading?.tabId === tabId) this.reading = null; // too late to read it
  }

  /** Saves the current page if it has been read long enough. Safe to call any time (timers, alarms, events). */
  async check(): Promise<void> {
    const reading = this.reading;
    if (!reading) return;
    const config = await this.deps.config();
    if (!config.autoRemember) return;
    if (this.now() - reading.since < config.dwellSeconds * 1000) return;
    const tab = await this.deps.getTab(reading.tabId);
    if (!tab || tab.url !== reading.url) return;
    if (isAutoExcluded(tab.url, config.excludedDomains)) return;
    const seen = this.remembered.get(tab.url);
    if (seen !== undefined && this.now() - seen < REMEMBERED_FOR_MS) return;
    this.remembered.set(tab.url, this.now());
    try {
      await this.deps.remember(reading.tabId);
    } catch {
      this.remembered.delete(tab.url); // try again next time
    }
  }
}
