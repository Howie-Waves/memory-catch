import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@memory-catch/client';
import type { CaptureRequestInput, PageWatchState, SettingsUpdateInput } from '@memory-catch/contract';
import { createChromeMock, type MockTab } from '../test/chrome-mock';
import type { FoundPage, PopupStatus } from '../shared/messages';
import { DEFAULT_SETTINGS } from '../shared/settings';
import { CaptureEngine } from './capture';
import { DEFAULT_CAPTURE_CONFIG } from './capture-config';
import { Finder } from './find';
import { MessageRouter } from './router';
import { isIdleTab, looksLikePdfUrl } from './tabs';
import { Wal } from './wal';

const SERVER = DEFAULT_SETTINGS.serverUrl;

function fakeApi() {
  const state = {
    online: true,
    /** What the service says instead of taking a page. */
    refuse: (_url: string): ApiError | string | null => null,
    requests: [] as CaptureRequestInput[],
    uploads: [] as { itemId: number; size: number }[],
  };
  const api = {
    async capture(request: CaptureRequestInput) {
      if (!state.online) throw new ApiError(0, 'network', '无法连接到 Memory-Catch 服务');
      const answers = request.tabs.map((tab) => state.refuse(tab.url));
      const error = answers.find((answer) => answer instanceof ApiError);
      if (error) throw error;
      state.requests.push(structuredClone(request));
      return {
        sessionId: 42,
        results: request.tabs.map((tab, index) => {
          const reason = answers[index] as string | null;
          if (reason) return { index, itemId: null, status: 'skipped' as const, needsPdfUpload: false, reason };
          return { index, itemId: 100 + index, status: 'created' as const, needsPdfUpload: tab.content.kind === 'pdf' };
        }),
      };
    },
    async uploadPdf(itemId: number, bytes: ArrayBuffer | Blob | Uint8Array) {
      state.uploads.push({ itemId, size: (bytes as Uint8Array).byteLength });
      return {} as never;
    },
  };
  return { api, state };
}

function setup(tabs: MockTab[], extract?: Parameters<typeof createChromeMock>[0]['extract']) {
  const mock = createChromeMock({ tabs, extract, groups: { 5: 'Thesis' } });
  const wal = new Wal(mock.storage);
  const { api, state } = fakeApi();
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
    init?.method === 'HEAD'
      ? new Response(null, { headers: { 'content-type': 'text/html' } })
      : new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]), { headers: { 'content-type': 'application/pdf' } }),
  );
  let n = 0;
  const safe: number[] = [];
  const engine = new CaptureEngine({
    chrome: mock.chrome,
    wal,
    getSettings: async () => DEFAULT_SETTINGS,
    apiFor: () => api,
    fetchImpl: fetchImpl as typeof fetch,
    extractTimeoutMs: 30,
    uuid: () => `uuid-${++n}`,
    onSafe: (tabs) => safe.push(...tabs.map((tab) => tab.id!)),
  });
  const config = { ...DEFAULT_CAPTURE_CONFIG };
  const watched = { state: 'reading' as PageWatchState, secondsLeft: 12 as number | null };
  const opened: number[] = [];
  const found = { hits: [] as { item: object }[], history: [] as object[], terms: [] as string[] };
  const fullApi = {
    getSession: async (id: number) =>
      ({ id, name: '论文', items: state.requests.flatMap((r) => r.tabs).map((t, i) => ({ id: 100 + i, url: t.url })) }) as never,
    pageContext: async ({ url }: { url: string }) => ({ item: url.includes('saved') ? { id: 7, lastCapturedAt: '2026-11-28T08:00:00.000Z' } : null, related: [], excluded: false }) as never,
    getSettings: async () => ({ capture: config }) as never,
    updateSettings: async (update: SettingsUpdateInput) => ({ capture: { ...config, ...update.capture } }) as never,
    search: async () => found as never,
    markOpened: async (id: number) => {
      opened.push(id);
      return {} as never;
    },
  };
  const router = new MessageRouter({
    chrome: mock.chrome,
    engine,
    wal,
    reading: { watch: async () => watched },
    config: {
      get: async () => config,
      put: async (fresh) => void Object.assign(config, fresh),
    },
    finder: new Finder({ chrome: mock.chrome, serverUrl: async () => SERVER, apiFor: () => fullApi }),
    rememberedToday: async () => 8,
    getSettings: async () => DEFAULT_SETTINGS,
    checkServer: async () => ({ state: state.online ? 'online' : 'offline', llmConfigured: true }),
    apiFor: () => fullApi,
    now: () => Date.UTC(2026, 10, 30),
  });
  return { mock, wal, state, engine, router, fetchImpl, safe, config, watched, opened, found };
}

const tab = (id: number, url: string, extra: Partial<MockTab> = {}): MockTab => ({ id, windowId: 1, url, title: `Tab ${id}`, ...extra });

describe('CaptureEngine', () => {
  it('captures web tabs, skips internal and own pages, and closes what it saved', async () => {
    const { mock, engine, state } = setup([
      tab(1, 'https://example.com/a', { groupId: 5 }),
      tab(2, 'chrome://settings'),
      tab(3, `${SERVER}/sessions/1`),
      tab(4, 'https://example.com/b'),
    ]);
    const outcome = await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: true });
    expect(outcome).toMatchObject({ sessionId: 42, captured: 2, closed: 2, queued: false });
    expect(outcome.skipped.map((s) => s.reason)).toEqual(['restricted', 'self']);
    expect(state.requests[0]!.tabs.map((t) => t.url)).toEqual(['https://example.com/a', 'https://example.com/b']);
    expect(state.requests[0]!.tabs[0]!.tabMeta).toMatchObject({ groupTitle: 'Thesis', closed: true, windowId: 1 });
    expect(state.requests[0]!.tabs[0]!.content).toMatchObject({ kind: 'html', text: 'content of 1' });
    expect(mock.openTabs().map((t) => t.id)).toEqual([2, 3]);
  });

  it('opens the session page before closing the last tabs of a window', async () => {
    const { mock, engine } = setup([tab(1, 'https://example.com/a'), tab(2, 'https://example.com/b')]);
    await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: true });
    expect(mock.created).toEqual([{ windowId: 1, url: `${SERVER}/sessions/42`, active: true }]);
    expect(mock.openTabs().map((t) => t.url)).toEqual([`${SERVER}/sessions/42`]);
  });

  it('keeps captures in the local log while the service is down and still frees the tabs', async () => {
    const { mock, engine, state, wal } = setup([tab(1, 'https://example.com/a'), tab(9, 'https://keep.me')]);
    state.online = false;
    const outcome = await engine.captureTabs([mock.openTabs()[0]!], { source: 'tab', close: true });
    expect(outcome).toMatchObject({ queued: true, sessionId: null, closed: 1 });
    const [pending] = await wal.list();
    expect(pending).toMatchObject({ key: 'uuid-1', attempts: 1, source: 'tab' });
    expect(pending!.tabs[0]!.content).toMatchObject({ kind: 'html' });

    state.online = true;
    expect(await engine.flushPending()).toEqual({ flushed: 1, failed: 0 });
    expect(state.requests[0]!.clientSessionKey).toBe('uuid-1');
    expect(await wal.count()).toBe(0);
  });

  it('closes only what the service took', async () => {
    const { mock, engine, state, safe } = setup([tab(1, 'https://example.com/a'), tab(2, 'https://example.com/odd'), tab(3, 'https://keep.me')]);
    state.refuse = (url) => (url.endsWith('/odd') ? 'restricted' : null);
    const outcome = await engine.captureTabs(mock.openTabs().slice(0, 2), { source: 'window', close: true });
    expect(outcome).toMatchObject({ captured: 1, closed: 1, skipped: [{ url: 'https://example.com/odd', reason: 'restricted' }] });
    expect(mock.openTabs().map((t) => t.id)).toEqual([2, 3]);
    expect(safe).toEqual([1]);
  });

  it('keeps the link of a page the service cannot read, and does not let it hold up the others', async () => {
    const { mock, engine, state, wal } = setup([tab(1, 'https://example.com/a'), tab(2, 'https://example.com/broken'), tab(3, 'https://example.com/c')]);
    // a page whose text the service does not accept; its bare link is fine
    state.refuse = (url) => (url.endsWith('/broken') && state.requests.length < 2 ? new ApiError(400, 'bad_request', '内容不对') : null);
    expect(await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: true })).toMatchObject({ queued: true, closed: 3 });
    await engine.flushPending(); // one by one from now on
    expect(await wal.count()).toBe(3);
    await engine.flushPending();
    expect(state.requests.map((r) => r.tabs.map((t) => t.url))).toEqual([['https://example.com/a'], ['https://example.com/c']]);
    await engine.flushPending();
    expect(state.requests[2]).toMatchObject({ clientSessionKey: 'uuid-1', tabs: [{ url: 'https://example.com/broken', content: { kind: 'unavailable' } }] });
    expect(await wal.count()).toBe(0);
  });

  it('waits until the extension has been allowed, and does not collect pages without end meanwhile', async () => {
    const { mock, engine, state, wal } = setup([tab(1, 'https://example.com/a')]);
    let asked = 0;
    state.refuse = () => (asked++, new ApiError(403, 'extension_not_paired', '还没有得到允许'));
    await engine.captureTabs(mock.openTabs().slice(), { source: 'tab', close: false });
    for (let i = 0; i < 302; i++) await engine.captureTabs(mock.openTabs().slice(), { source: 'auto', close: false });
    const waiting = await wal.list();
    expect(waiting).toHaveLength(301);
    expect(waiting.filter((entry) => entry.source === 'tab')).toHaveLength(1); // what the user asked for is never let go
    asked = 0;
    expect(await engine.flushPending()).toEqual({ flushed: 0, failed: 1 });
    expect(asked).toBe(1);
  });

  it('splits large captures into batches under one session key', async () => {
    const tabs = Array.from({ length: 25 }, (_, i) => tab(i + 1, `https://example.com/${i}`));
    const { mock, engine, state } = setup(tabs);
    await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: false });
    expect(state.requests.map((r) => r.tabs.length)).toEqual([10, 10, 5]);
    expect(new Set(state.requests.map((r) => r.clientSessionKey)).size).toBe(1);
  });

  it('marks PDFs, uploads their bytes and treats discarded tabs as unavailable', async () => {
    const { mock, engine, state } = setup([
      tab(1, 'https://arxiv.org/pdf/2502.11089'),
      tab(2, 'https://example.com/slept', { discarded: true }),
    ]);
    await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: false });
    expect(state.requests[0]!.tabs.map((t) => t.content)).toEqual([{ kind: 'pdf' }, { kind: 'unavailable', reason: 'discarded' }]);
    expect(state.uploads).toEqual([{ itemId: 100, size: 6 }]);
  });

  it('captures tabs whose first page is still loading by where they are going', async () => {
    const { mock, engine, state } = setup([tab(1, '', { pendingUrl: 'https://slow.example.org/paper', status: 'loading', title: 'slow.example.org' })]);
    const outcome = await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: true });
    expect(outcome).toMatchObject({ captured: 1, closed: 1, skipped: [] });
    expect(state.requests[0]!.tabs[0]).toMatchObject({ url: 'https://slow.example.org/paper', content: { kind: 'unavailable', reason: 'loading' } });
  });

  it('degrades gracefully when the page cannot be read', async () => {
    const { mock, engine, state } = setup([tab(1, 'https://example.com/locked'), tab(2, 'https://example.com/slow')], (id) =>
      id === 1 ? new Error('Cannot access contents of the page') : 'hang',
    );
    await engine.captureTabs(mock.openTabs().slice(), { source: 'window', close: false });
    expect(state.requests[0]!.tabs.map((t) => t.content)).toEqual([
      { kind: 'unavailable', reason: 'error', message: 'Cannot access contents of the page' },
      { kind: 'unavailable', reason: 'timeout', message: 'timeout' },
    ]);
  });
});

describe('MessageRouter', () => {
  const trusted = { id: 'ext-id', url: `${SERVER}/chat`, tab: { windowId: 1 } as chrome.tabs.Tab };
  const popup = { id: 'ext-id', url: 'chrome-extension://ext-id/popup/popup.html' };

  it('rejects bridge calls from other pages', async () => {
    const { router } = setup([]);
    const reply = await router.handle({ kind: 'bridge', method: 'getInfo', params: {} }, { id: 'ext-id', url: 'https://evil.example/' });
    expect(reply).toMatchObject({ ok: false, error: { code: 'forbidden' } });
  });

  it('takes what the popup may do from the extension only, not from a page', async () => {
    const { router, state } = setup([tab(1, 'https://example.com/a', { active: true })]);
    for (const sender of [trusted, { id: 'ext-id', url: 'https://evil.example/' }, { id: 'other', url: 'chrome-extension://ext-id/popup/popup.html' }]) {
      expect(await router.handle({ kind: 'popup.catch', scope: 'window', close: true, windowId: 1 }, sender)).toEqual({ ok: false, error: 'forbidden' });
    }
    expect(state.requests).toEqual([]);
  });

  it('tells the side panel about the page next to it', async () => {
    const { router, mock } = setup([tab(1, 'https://example.com/a', { active: true }), tab(2, `${SERVER}/`), tab(3, 'https://secret.example', { incognito: true })]);
    const ask = async () => (await router.handle({ kind: 'bridge', method: 'getActiveTab', params: {}, windowId: 1 }, popup)) as { result: object };
    expect((await ask()).result).toMatchObject({ tab: { tabId: 1, url: 'https://example.com/a' }, state: 'reading', secondsLeft: 12 });
    for (const id of [2, 3]) {
      await mock.chrome.tabs.update(id, { active: true });
      expect((await ask()).result).toEqual({ tab: null, state: 'unsupported', secondsLeft: null });
    }
    expect(await router.handle({ kind: 'panel.status' }, popup)).toEqual({ server: 'online', serverUrl: SERVER });
  });

  it('shows the popup the page in front, what is recorded, and lets it pause and leave out sites', async () => {
    const { router, config } = setup([tab(1, 'https://www.bank.example/account', { active: true })]);
    const status = async () => (await router.handle({ kind: 'popup.status', windowId: 1 }, popup)) as PopupStatus;
    expect(await status()).toMatchObject({ server: 'online', recording: 'on', rememberedToday: 8, page: { host: 'bank.example', state: 'reading', secondsLeft: 12 } });

    expect(await router.handle({ kind: 'popup.pause', until: '2026-11-30T09:00:00.000Z' }, popup)).toEqual({ ok: true });
    expect(await status()).toMatchObject({ recording: 'paused', pausedUntil: '2026-11-30T09:00:00.000Z' });
    await router.handle({ kind: 'popup.pause', until: null }, popup);
    expect(await status()).toMatchObject({ recording: 'on', pausedUntil: null });

    const before = [...config.excludedDomains];
    await router.handle({ kind: 'popup.exclude', host: 'www.bank.example', exclude: true }, popup);
    expect(config.excludedDomains).toEqual([...before, 'bank.example']);
    await router.handle({ kind: 'popup.exclude', host: 'bank.example', exclude: false }, popup);
    expect(config.excludedDomains).toEqual(before);
  });

  it('knows whether the page in front is saved', async () => {
    const { router } = setup([]);
    expect(await router.handle({ kind: 'popup.known', url: 'https://example.com/saved', title: '' }, popup)).toEqual({ ok: true, item: { id: 7, at: '2026-11-28T08:00:00.000Z' } });
    expect(await router.handle({ kind: 'popup.known', url: 'https://example.com/new', title: '' }, popup)).toEqual({ ok: true, item: null });
  });

  it('finds pages, and shows one in the tab where it is still open', async () => {
    const { router, found, mock, opened } = setup([tab(1, 'https://x.com', { active: true }), tab(2, 'https://example.com/a#part-2', { windowId: 2 })]);
    found.hits = [{ item: { id: 5, url: 'https://example.com/a', title: 'A', domain: 'example.com', lastCapturedAt: '2026-11-29T08:00:00.000Z' } }];
    found.history = [
      { itemId: null, url: 'https://example.com/b', title: '', domain: 'example.com', lastVisitAt: '2026-11-28T08:00:00.000Z' },
      { itemId: 5, url: 'https://example.com/a', title: 'A', domain: 'example.com', lastVisitAt: '2026-11-28T08:00:00.000Z' }, // saved: listed already
      { itemId: null, url: 'javascript:alert(1)', title: 'x', domain: '', lastVisitAt: '2026-11-28T08:00:00.000Z' },
    ];
    const reply = (await router.handle({ kind: 'popup.find', q: 'a' }, popup)) as { ok: true; pages: FoundPage[] };
    expect(reply.pages.map((page) => [page.itemId, page.title])).toEqual([[5, 'A'], [null, 'https://example.com/b']]);

    await router.handle({ kind: 'popup.open', url: 'https://example.com/a', itemId: 5, windowId: 1 }, popup);
    expect(mock.created).toEqual([]);
    expect(mock.focused).toEqual([2]);
    expect(opened).toEqual([5]);
    await router.handle({ kind: 'popup.open', url: 'https://example.com/b', itemId: null, windowId: 1 }, popup);
    expect(mock.created).toEqual([{ windowId: 1, url: 'https://example.com/b', active: true }]);
    expect(opened).toEqual([5]);
  });

  it('answers getInfo and lists only capturable tabs of the window', async () => {
    const { router } = setup([tab(1, 'https://example.com/a', { groupId: 5 }), tab(2, 'chrome://newtab'), tab(3, `${SERVER}/`), tab(4, 'https://x.com', { windowId: 2 })]);
    expect(await router.handle({ kind: 'bridge', method: 'getInfo', params: {} }, trusted)).toMatchObject({
      ok: true,
      result: { version: '0.1.0', serverUrl: SERVER, queue: { pending: 0 } },
    });
    const listed = (await router.handle({ kind: 'bridge', method: 'getOpenTabs', params: { scope: 'window' } }, trusted)) as { result: { tabs: { tabId: number; groupTitle: string | null }[] } };
    expect(listed.result.tabs.map((t) => [t.tabId, t.groupTitle])).toEqual([[1, 'Thesis']]);
  });

  it('validates params and catches or opens tabs on request', async () => {
    const { router, mock, state } = setup([tab(1, 'https://example.com/a'), tab(2, 'https://example.com/b')]);
    expect(await router.handle({ kind: 'bridge', method: 'catchTabs', params: { tabIds: [] } }, trusted)).toMatchObject({ ok: false, error: { code: 'bad_params' } });
    const caught = await router.handle({ kind: 'bridge', method: 'catchTabs', params: { tabIds: [1, 404], sessionName: 'Rust' } }, trusted);
    expect(caught).toMatchObject({ ok: true, result: { captured: 1, closed: 1 } });
    expect(state.requests[0]).toMatchObject({ source: 'selection', sessionName: 'Rust' });

    const opened = await router.handle({ kind: 'bridge', method: 'openUrls', params: { urls: ['https://a.com', 'https://b.com', 'javascript:alert(1)'], groupTitle: '论文' } }, trusted);
    expect(opened).toMatchObject({ ok: true, result: { opened: 2 } });
    expect(mock.grouped.at(-1)).toMatchObject({ title: '论文' });
  });

  it('catches the window without pinned tabs and reports status', async () => {
    const day = 24 * 3_600_000;
    const now = Date.UTC(2026, 10, 30);
    const { router, state } = setup([
      tab(1, 'https://pinned.example', { pinned: true }),
      tab(2, 'https://old.example', { lastAccessed: now - 3 * day }),
      tab(3, 'https://fresh.example', { lastAccessed: now - 1_000, active: true }),
    ]);
    const status = await router.handle({ kind: 'popup.status', windowId: 1 }, { id: 'ext-id' });
    expect(status).toMatchObject({ server: 'online', windowTabs: 2, idleTabs: 1, pendingSync: 0 });
    const idle = await router.handle({ kind: 'popup.catch', scope: 'idle', close: false }, { id: 'ext-id' });
    expect(idle).toMatchObject({ ok: true, outcome: { captured: 1 } });
    expect(state.requests[0]!.tabs.map((t) => t.url)).toEqual(['https://old.example']);
    await router.handle({ kind: 'popup.catch', scope: 'window', close: true, windowId: 1 }, { id: 'ext-id' });
    expect(state.requests[1]!.tabs.map((t) => t.url)).toEqual(['https://old.example', 'https://fresh.example']);
  });
});

describe('undo', () => {
  it('reopens the tabs of a session that was just caught', async () => {
    const { mock, router, engine } = setup([tab(1, 'https://example.com/a'), tab(2, 'https://example.com/b'), tab(3, 'https://keep.example')]);
    const outcome = await engine.captureTabs(mock.openTabs().slice(0, 2), { source: 'selection', close: true });
    expect(mock.openTabs().map((t) => t.url)).toEqual(['https://keep.example']);
    const reply = await router.handle({ kind: 'popup.reopen', sessionId: outcome.sessionId!, windowId: 1 }, { id: 'ext-id' });
    expect(reply).toEqual({ ok: true, opened: 2 });
    expect(mock.openTabs().map((t) => t.url)).toEqual(['https://keep.example', 'https://example.com/a', 'https://example.com/b']);
    expect(mock.grouped.at(-1)).toMatchObject({ title: '论文' });
  });
});

describe('tab helpers', () => {
  it('detects idle tabs and PDF urls', () => {
    const now = Date.UTC(2026, 10, 30);
    const base = { id: 1, windowId: 1, index: 0, highlighted: false, incognito: false, selected: false, discarded: false, autoDiscardable: true, groupId: -1, frozen: false } as unknown as chrome.tabs.Tab;
    expect(isIdleTab({ ...base, lastAccessed: now - 25 * 3_600_000 }, now, 24)).toBe(true);
    expect(isIdleTab({ ...base, lastAccessed: now - 25 * 3_600_000, pinned: true }, now, 24)).toBe(false);
    expect(isIdleTab({ ...base, lastAccessed: now - 25 * 3_600_000, audible: true }, now, 24)).toBe(false);
    expect(isIdleTab({ ...base, lastAccessed: now - 3_600_000 }, now, 24)).toBe(false);
    expect(looksLikePdfUrl('https://arxiv.org/pdf/2401.00001')).toBe(true);
    expect(looksLikePdfUrl('https://example.com/files/paper.PDF?dl=1')).toBe(true);
    expect(looksLikePdfUrl('https://example.com/pdf-guide')).toBe(false);
  });
});
