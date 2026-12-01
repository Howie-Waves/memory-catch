import { describe, expect, it } from 'vitest';
import { AutoRemember, type ReadingTab } from './auto-remember';
import { HistorySync, type HistoryVisit } from './history-sync';

function memoryStorage() {
  const data = new Map<string, unknown>();
  return {
    async get(key: string | null) {
      if (key === null) return Object.fromEntries(data);
      return data.has(key) ? { [key]: data.get(key) } : {};
    },
    async set(values: Record<string, unknown>) {
      for (const [k, v] of Object.entries(values)) data.set(k, v);
    },
    async remove(key: string) {
      data.delete(key);
    },
  } as unknown as chrome.storage.StorageArea;
}

function reader(tabs: Record<number, ReadingTab>, config = { autoRemember: true, dwellSeconds: 20, excludedDomains: ['mail.google.com'] }) {
  let now = 0;
  const remembered: number[] = [];
  let timers: { due: number; fn: () => void }[] = [];
  const auto = new AutoRemember({
    getTab: async (id) => tabs[id],
    remember: async (id) => {
      remembered.push(id);
    },
    config: async () => config,
    now: () => now,
    schedule: (fn, ms) => void timers.push({ due: now + ms, fn }),
  });
  const advance = async (ms: number) => {
    now += ms;
    const due = timers.filter((t) => t.due <= now);
    timers = timers.filter((t) => t.due > now);
    for (const t of due) t.fn();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { auto, remembered, advance, config };
}

describe('AutoRemember', () => {
  const lyrics: ReadingTab = { id: 1, url: 'https://www.kugou.com/mixsong/chengdu.html', title: '成都 - 赵雷 - 歌词' };

  it('remembers a page after it has been read for a while', async () => {
    const { auto, remembered, advance } = reader({ 1: lyrics });
    await auto.onFocus(1);
    await advance(5_000);
    expect(remembered).toEqual([]);
    await advance(16_000);
    expect(remembered).toEqual([1]);
    await advance(60_000);
    await auto.check();
    expect(remembered).toEqual([1]); // once
  });

  it('does not count a page glanced at, a page in another app, or an excluded site', async () => {
    const tabs = { 1: lyrics, 2: { id: 2, url: 'https://example.org/b' }, 3: { id: 3, url: 'https://mail.google.com/mail/u/0' } };
    const { auto, remembered, advance } = reader(tabs);
    await auto.onFocus(1);
    await advance(5_000);
    await auto.onFocus(2); // switched away after 5s
    await auto.onBlur(); // then left the browser
    await advance(60_000);
    expect(remembered).toEqual([]);
    await auto.onFocus(3);
    await advance(30_000);
    expect(remembered).toEqual([]);
  });

  it('still counts a page read long enough when the timer was missed (worker asleep)', async () => {
    const tabs = { 1: lyrics, 2: { id: 2, url: 'https://example.org/b' } };
    let now = 0;
    const remembered: number[] = [];
    const auto = new AutoRemember({ getTab: async (id) => tabs[id as 1 | 2], remember: async (id) => void remembered.push(id), config: async () => ({ autoRemember: true, dwellSeconds: 20, excludedDomains: [] }), now: () => now, schedule: () => undefined });
    await auto.onFocus(1);
    now = 45_000;
    await auto.onFocus(2); // the switch itself notices the 45s on the lyrics page
    expect(remembered).toEqual([1]);
  });

  it('respects the switch in Settings', async () => {
    const { auto, remembered, advance, config } = reader({ 1: lyrics });
    config.autoRemember = false;
    await auto.onFocus(1);
    await advance(60_000);
    expect(remembered).toEqual([]);
  });
});

describe('HistorySync', () => {
  const DAY = 24 * 60 * 60_000;
  const NOW = 100 * DAY;
  const visits: HistoryVisit[] = [
    { url: 'https://www.kugou.com/mixsong/chengdu.html', title: '成都 - 赵雷 - 歌词', lastVisitTime: NOW - 60_000, visitCount: 2 },
    { url: 'https://www.google.com/search?q=%E6%88%90%E9%83%BD', title: '成都 歌词 - Google 搜索', lastVisitTime: NOW - 90_000 },
    { url: 'https://mail.google.com/mail/u/0', title: 'Inbox', lastVisitTime: NOW - 120_000 },
    { url: 'http://localhost:7749/', title: 'Memory-Catch', lastVisitTime: NOW - 150_000 },
  ];

  it('sends new visits (not search pages, excluded sites or local pages) and remembers where it got to', async () => {
    const storage = memoryStorage();
    const starts: number[] = [];
    const sent: unknown[][] = [];
    const sync = new HistorySync({
      search: async (start) => {
        starts.push(start);
        return visits.filter((v) => (v.lastVisitTime ?? 0) >= start);
      },
      send: async (entries) => void sent.push(entries),
      config: async () => ({ syncHistory: true, excludedDomains: ['mail.google.com'] }),
      storage,
      now: () => NOW,
    });
    expect(await sync.sync()).toBe(1);
    expect(sent[0]).toEqual([{ url: 'https://www.kugou.com/mixsong/chengdu.html', title: '成都 - 赵雷 - 歌词', lastVisitAt: NOW - 60_000, visitCount: 2 }]);
    expect(starts[0]).toBe(NOW - 90 * DAY - 60_000); // 90 days back, with a minute of overlap
    await sync.sync();
    expect(starts[1]).toBe(NOW - 60_000 - 60_000); // continues from the newest visit
  });

  it('keeps the cursor when the service is down, and does nothing when turned off', async () => {
    const storage = memoryStorage();
    const failing = new HistorySync({
      search: async () => visits,
      send: async () => {
        throw new Error('offline');
      },
      config: async () => ({ syncHistory: true, excludedDomains: [] }),
      storage,
    });
    await expect(failing.sync()).rejects.toThrow('offline');
    expect(await storage.get('historyCursor')).toEqual({});
    const off = new HistorySync({ search: async () => visits, send: async () => undefined, config: async () => ({ syncHistory: false, excludedDomains: [] }), storage });
    expect(await off.sync()).toBe(0);
  });
});
