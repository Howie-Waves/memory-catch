import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../test/chrome-mock';
import { AutoRemember, type AutoRememberDeps, type ReadingTab } from './auto-remember';
import { CaptureConfigCache } from './capture-config';
import { HistorySync, type HistoryVisit } from './history-sync';

const LYRICS: ReadingTab = { id: 1, url: 'https://www.kugou.com/mixsong/chengdu.html', title: '成都 - 赵雷 - 歌词' };
const OTHER: ReadingTab = { id: 2, url: 'https://example.org/b' };
const MAIL: ReadingTab = { id: 3, url: 'https://mail.google.com/mail/u/0' };

/** A browser with these tabs, a clock that is moved by hand, and what was remembered. */
function reader(...open: ReadingTab[]) {
  const tabs = new Map(open.map((tab) => [tab.id, tab]));
  const config = { autoRemember: true, dwellSeconds: 20, excludedDomains: ['mail.google.com'], pausedUntil: null as string | null };
  const storage = memoryStorage();
  const remembered: number[] = [];
  const known: number[] = [];
  let now = Date.UTC(2026, 10, 30);
  let timers: { due: number; fn: () => void }[] = [];
  const deps: AutoRememberDeps = {
    getTab: async (id) => tabs.get(id),
    remember: async (id) => void remembered.push(id),
    config: async () => config,
    onKnownPage: (id) => known.push(id),
    storage,
    now: () => now,
    schedule: (fn, ms) => void timers.push({ due: now + ms, fn }),
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    auto: new AutoRemember(deps),
    deps,
    tabs,
    config,
    remembered,
    known,
    now: () => now,
    /** Lets time pass; timers that are due go off unless the browser has stopped the worker. */
    async pass(seconds: number, { asleep = false } = {}) {
      now += seconds * 1000;
      const due = asleep ? [] : timers.filter((t) => t.due <= now);
      timers = asleep ? [] : timers.filter((t) => t.due > now);
      for (const t of due) t.fn();
      await settle();
    },
  };
}

describe('AutoRemember', () => {
  it('remembers a page after it has been read for a while, once', async () => {
    const { auto, remembered, pass } = reader(LYRICS);
    await auto.onFocus(1);
    await pass(5);
    expect(remembered).toEqual([]);
    await pass(16);
    expect(remembered).toEqual([1]);
    await pass(60);
    await auto.check();
    expect(remembered).toEqual([1]);
  });

  it('does not count a page glanced at, a page in another app, or an excluded site', async () => {
    const { auto, remembered, pass } = reader(LYRICS, OTHER, MAIL);
    await auto.onFocus(1);
    await pass(5);
    await auto.onFocus(2); // switched away after 5s
    await auto.onBlur(); // then left the browser
    await pass(60);
    expect(remembered).toEqual([]);
    await auto.onFocus(3);
    await pass(30);
    expect(remembered).toEqual([]);
  });

  it('adds up the time when the user goes back and forth between pages', async () => {
    const { auto, remembered, pass } = reader(LYRICS, OTHER);
    await auto.onFocus(1);
    await pass(12);
    await auto.onFocus(2);
    await pass(3);
    await auto.onFocus(1);
    await pass(7);
    expect(remembered).toEqual([]); // 19 seconds
    await pass(2);
    expect(remembered).toEqual([1]);
    // half an hour later the other page starts from the beginning
    await auto.onFocus(2);
    await auto.onBlur();
    await pass(31 * 60);
    await auto.onFocus(2);
    await pass(18);
    expect(remembered).toEqual([1]);
  });

  it('goes on after the browser has stopped the background worker', async () => {
    const { auto, deps, remembered, pass } = reader(LYRICS, OTHER);
    await auto.onFocus(1);
    await pass(45, { asleep: true });
    const woken = new AutoRemember(deps);
    await woken.check(); // the alarm that wakes it every minute
    expect(remembered).toEqual([1]);
    // and it still knows what is remembered
    expect(await woken.watch(LYRICS)).toEqual({ state: 'remembered', secondsLeft: null });
    await pass(10, { asleep: true });
    await new AutoRemember(deps).onFocus(1);
    await pass(60);
    expect(remembered).toEqual([1]);
  });

  it('notices a page read long enough when the user switches away from it', async () => {
    const { auto, remembered, pass } = reader(LYRICS, OTHER);
    await auto.onFocus(1);
    await pass(45, { asleep: true });
    await auto.onFocus(2);
    expect(remembered).toEqual([1]);
  });

  it('starts over when another page opens in the same tab', async () => {
    const { auto, remembered, tabs, pass } = reader({ id: 1, url: 'https://video.example/watch?v=1' });
    await auto.onFocus(1);
    await pass(15);
    tabs.set(1, { id: 1, url: 'https://video.example/watch?v=2' });
    await auto.onFocus(1);
    await pass(15);
    expect(remembered).toEqual([]);
    await pass(6);
    expect(remembered).toEqual([1]);
  });

  it('keeps apart events that come faster than they are handled', async () => {
    const { auto, remembered, deps, pass } = reader(LYRICS, OTHER);
    const { getTab } = deps;
    deps.getTab = async (id) => {
      if (id === 1) await new Promise((r) => setTimeout(r, 5)); // answers late
      return getTab(id);
    };
    await Promise.all([auto.onFocus(1), auto.onFocus(2)]);
    await pass(21);
    expect(remembered).toEqual([2]);
  });

  it('records nothing while paused, and does not count that time afterwards', async () => {
    const { auto, remembered, config, now, pass } = reader(LYRICS);
    await auto.onFocus(1);
    await pass(15);
    config.pausedUntil = new Date(now() + 3_600_000).toISOString();
    await auto.restart();
    expect(await auto.watch(LYRICS)).toEqual({ state: 'off', secondsLeft: null });
    await pass(30 * 60);
    expect(remembered).toEqual([]);
    config.pausedUntil = null;
    await auto.restart();
    expect(await auto.watch(LYRICS)).toEqual({ state: 'reading', secondsLeft: 20 });
    await pass(21);
    expect(remembered).toEqual([1]);
  });

  it('respects the switch in Settings', async () => {
    const { auto, remembered, pass, config } = reader(LYRICS);
    config.autoRemember = false;
    await auto.onFocus(1);
    await pass(60);
    expect(remembered).toEqual([]);
  });

  it('tells what is happening with a page', async () => {
    const { auto, known, pass } = reader(LYRICS, OTHER);
    await auto.onFocus(1);
    await pass(8);
    expect(await auto.watch(LYRICS)).toEqual({ state: 'reading', secondsLeft: 12 });
    expect(await auto.watch(OTHER)).toEqual({ state: 'reading', secondsLeft: null }); // not the one in front
    expect(await auto.watch(MAIL)).toEqual({ state: 'excluded', secondsLeft: null });
    expect(await auto.watch({ id: 5, url: 'https://www.google.com/search?q=x' })).toEqual({ state: 'excluded', secondsLeft: null });
    expect(await auto.watch({ id: 6, url: 'chrome://settings' })).toEqual({ state: 'unsupported', secondsLeft: null });
    expect(await auto.watch({ ...OTHER, incognito: true })).toEqual({ state: 'unsupported', secondsLeft: null });
    // the user saved it with a click
    await auto.saved([OTHER.url]);
    expect(await auto.watch(OTHER)).toEqual({ state: 'remembered', secondsLeft: null });
    expect(known).toEqual([]);
    await auto.onFocus(2);
    expect(known).toEqual([2]);
  });

  it('tries again when a page could not be saved', async () => {
    const { auto, deps, remembered, pass } = reader(LYRICS);
    const { remember } = deps;
    deps.remember = async () => {
      deps.remember = remember;
      throw new Error('not recorded');
    };
    await auto.onFocus(1);
    await pass(21);
    expect(await auto.watch(LYRICS)).toMatchObject({ state: 'reading' });
    await pass(60);
    await auto.check();
    expect(remembered).toEqual([1]);
  });
});

describe('CaptureConfigCache', () => {
  it('has the defaults until the service answers, keeps what it said, and tells when recording stops or goes on', async () => {
    let now = Date.UTC(2026, 10, 30);
    let answer: object | null = null;
    let switched = 0;
    const storage = memoryStorage();
    const make = () => new CaptureConfigCache({ storage, now: () => now, fetchConfig: async () => answer, onSwitch: () => switched++ });
    const cache = make();
    expect(await cache.get()).toMatchObject({ autoRemember: true, dwellSeconds: 20, pausedUntil: null });
    answer = { dwellSeconds: 45 };
    expect(await cache.get()).toMatchObject({ dwellSeconds: 20 }); // asked a moment ago
    now += 61_000;
    expect(await cache.get()).toMatchObject({ dwellSeconds: 45, autoRemember: true });
    expect(switched).toBe(0);
    answer = { dwellSeconds: 45, pausedUntil: new Date(now + 3_600_000).toISOString() };
    now += 5_000;
    expect(await cache.get(3_000)).toMatchObject({ pausedUntil: expect.any(String) });
    expect(switched).toBe(1);
    await cache.put({ dwellSeconds: 45, pausedUntil: null });
    expect(switched).toBe(2);
    answer = null; // the service is down when the browser starts again
    expect(await make().get()).toMatchObject({ dwellSeconds: 45 });
  });
});

describe('HistorySync', () => {
  const DAY = 24 * 60 * 60_000;
  const NOW = Date.UTC(2026, 10, 30);
  const visits: HistoryVisit[] = [
    { url: 'https://www.kugou.com/mixsong/chengdu.html', title: '成都 - 赵雷 - 歌词', lastVisitTime: NOW - 60_000, visitCount: 2 },
    { url: 'https://www.google.com/search?q=%E6%88%90%E9%83%BD', title: '成都 歌词 - Google 搜索', lastVisitTime: NOW - 90_000 },
    { url: 'https://mail.google.com/mail/u/0', title: 'Inbox', lastVisitTime: NOW - 120_000 },
    { url: 'http://localhost:7749/', title: 'Memory-Catch', lastVisitTime: NOW - 150_000 },
  ];

  function history(all: HistoryVisit[], config: Partial<{ syncHistory: boolean; excludedDomains: string[]; pausedUntil: string | null }> = {}) {
    const asked: [number, number][] = [];
    const sent: { url: string }[][] = [];
    const storage = memoryStorage();
    const state = { offline: false };
    const sync = new HistorySync({
      // like the browser: the newest first, and no more than asked for
      search: async (from, to, max) => {
        asked.push([from, to]);
        return all.filter((v) => v.lastVisitTime! >= from && v.lastVisitTime! < to).sort((a, b) => b.lastVisitTime! - a.lastVisitTime!).slice(0, max);
      },
      send: async (entries) => {
        if (state.offline) throw new Error('offline');
        sent.push(entries);
      },
      config: async () => ({ syncHistory: true, excludedDomains: ['mail.google.com'], pausedUntil: null, ...config }),
      storage,
      now: () => NOW,
    });
    return { sync, asked, sent, storage, state };
  }

  it('sends new visits (not search pages, excluded sites or local pages) and remembers where it got to', async () => {
    const { sync, asked, sent } = history(visits);
    expect(await sync.sync()).toBe(1);
    expect(sent[0]).toEqual([{ url: 'https://www.kugou.com/mixsong/chengdu.html', title: '成都 - 赵雷 - 歌词', lastVisitAt: NOW - 60_000, visitCount: 2 }]);
    expect(asked[0]![0]).toBe(NOW - 90 * DAY - 60_000); // 90 days back, with a minute of overlap
    await sync.sync();
    expect(asked[1]![0]).toBe(NOW - 60_000 - 60_000); // continues from the newest visit
  });

  it('misses nothing when there is more than one question to the browser can return', async () => {
    const busy = Array.from({ length: 12_000 }, (_, i) => ({ url: `https://example.org/${i}`, title: `Page ${i}`, lastVisitTime: NOW - 1000 - i * 60_000 }));
    const { sync, sent } = history(busy);
    expect(await sync.sync()).toBe(12_000);
    expect(new Set(sent.flat().map((entry) => entry.url)).size).toBe(12_000);
    expect(sent[0]![0]!.url).toBe('https://example.org/0'); // the newest pages are there first
    expect(Math.max(...sent.map((batch) => batch.length))).toBe(1000);
  });

  it('starts again from the same place when the service was down', async () => {
    const { sync, storage, state, sent } = history(visits);
    state.offline = true;
    await expect(sync.sync()).rejects.toThrow('offline');
    expect(await storage.get('historyCursor')).toEqual({});
    state.offline = false;
    expect(await sync.sync()).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it('does nothing when turned off or paused', async () => {
    expect(await history(visits, { syncHistory: false }).sync.sync()).toBe(0);
    expect(await history(visits, { pausedUntil: new Date(NOW + DAY).toISOString() }).sync.sync()).toBe(0);
    expect(await history(visits, { pausedUntil: new Date(NOW - 1).toISOString() }).sync.sync()).toBe(1);
  });
});
