import { vi } from 'vitest';
import type { ApiClient, BrowserBridge } from '@memory-catch/client';
import type { BridgeMethod, Health, HistoryEntry, ItemDetail, ItemSummary, SearchResponse, Settings, Stats, Topic } from '@memory-catch/contract';

export const hoursAgo = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();
/** Noon of a day in the past: far away from midnight, whenever the tests run. */
export function daysAgo(days: number): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12).toISOString();
}

export function makeItem(id: number, overrides: Partial<ItemSummary> = {}): ItemSummary {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `收藏 ${id}`,
    domain: 'example.com',
    faviconUrl: null,
    kind: 'article',
    summary: `第 ${id} 条的摘要`,
    tags: ['rust'],
    note: null,
    status: 'active',
    origin: 'manual',
    lang: 'zh',
    wordCount: 100,
    contentSource: 'extension',
    processing: { extract: 'done', enrich: 'done', embed: 'done', error: null },
    firstCapturedAt: '2026-11-30T05:00:00.000Z',
    lastCapturedAt: '2026-11-30T05:00:00.000Z',
    captureCount: 1,
    lastSessionId: 1,
    openCount: 0,
    lastOpenedAt: null,
    ...overrides,
  };
}

export const makeDetail = (id: number, overrides: Partial<ItemDetail> = {}): ItemDetail => ({
  ...makeItem(id),
  keyPoints: [],
  keywords: [],
  meta: {},
  text: '正文',
  textFormat: 'plain',
  textTruncated: false,
  captures: [],
  topic: null,
  ...overrides,
});

export const makeVisit = (id: number, overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  url: `https://news.example.com/${id}`,
  title: `看过的页面 ${id}`,
  domain: 'news.example.com',
  lastVisitAt: hoursAgo(2),
  visitCount: 1,
  itemId: null,
  ...overrides,
});

export const makeTopic = (id: number, overrides: Partial<Topic> = {}): Topic => ({
  id,
  name: `主题 ${id}`,
  nameSource: 'auto',
  keywords: ['tokio', 'async'],
  itemCount: 5,
  firstAt: daysAgo(20),
  lastAt: daysAgo(1),
  weekly: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2],
  preview: [],
  ...overrides,
});

export const makeStats = (total: number, overrides: Partial<Stats> = {}): Stats => ({
  items: { total, active: total, archived: 0 },
  sessions: total ? 1 : 0,
  capturedThisWeek: total,
  tabsClosed: total,
  opens: 0,
  jobs: { queued: 0, running: 0, failed: 0 },
  llmConfigured: true,
  embedder: { mode: 'local', state: 'ready', model: 'm', progress: null, message: null },
  history: 0,
  topics: 0,
  extensionSeenAt: null,
  ...overrides,
});

export const health: Health = {
  ok: true,
  name: 'memory-catch',
  version: '0.2.0',
  apiVersion: 'v1',
  llm: { configured: true, model: 'step-3.5-flash', fake: false, reachable: true },
  embedder: makeStats(0).embedder,
  items: 2,
};

export const settings: Settings = {
  llm: {
    chat: { format: 'openai', baseUrl: 'https://api.stepfun.com/v1', model: 'step-3.5-flash', preset: 'stepfun', hasKey: true, apiKeyHint: '…9f2a' },
    background: null,
    backgroundUsesChat: true,
    outputLanguage: 'zh',
  },
  embedding: { mode: 'local', localModel: 'Xenova/multilingual-e5-small', openai: null },
  capture: { autoRemember: true, dwellSeconds: 20, understandAuto: false, syncHistory: true, excludedDomains: ['mail.google.com'], pausedUntil: null },
  security: { keyStorage: 'database', keychainAvailable: false },
  runtime: { dataDir: '/Users/me/.memory-catch', version: '0.2.0', fakeLlm: false, extensionDir: '/Users/me/memory-catch/apps/extension/dist', mcpUrl: null },
};

export const makeResults = (overrides: Partial<SearchResponse> = {}): SearchResponse => ({
  hits: [],
  history: [],
  interpretation: { text: '', from: null, to: null, kinds: [], domain: null, tags: [], parts: [] },
  relaxed: false,
  loose: false,
  terms: [],
  tookMs: 1,
  semantic: true,
  ...overrides,
});

const noTokens = { calls: 0, inputTokens: 0, outputTokens: 0 };
const noUsage = { chat: noTokens, background: noTokens };

/** A service with an empty library; a test replaces the answers it is about. */
export function fakeApi(answers: Partial<ApiClient> = {}): ApiClient {
  const empty: Partial<ApiClient> = {
    health: vi.fn(async () => health),
    stats: vi.fn(async () => makeStats(0)),
    usage: vi.fn(async () => ({ today: noUsage, last7Days: noUsage, last30Days: noUsage, byModel: [] })),
    facets: vi.fn(async () => ({ kinds: [], tags: [], domains: [] })),
    listItems: vi.fn(async () => ({ items: [], nextCursor: null })),
    listSessions: vi.fn(async () => ({ sessions: [], nextCursor: null })),
    listHistory: vi.fn(async () => ({ entries: [], nextCursor: null, total: 0 })),
    listTopics: vi.fn(async () => ({ topics: [], unsorted: 0, available: true, updatedAt: null })),
    listConversations: vi.fn(async () => ({ conversations: [] })),
    listExtensions: vi.fn(async () => ({ extensions: [] })),
    listBackups: vi.fn(async () => ({ backups: [], dir: '/Users/me/.memory-catch/backups' })),
    activity: vi.fn(async () => ({ days: [] })),
    resurface: vi.fn(async () => ({ items: [] })),
    related: vi.fn(async () => ({ related: [] })),
    pageContext: vi.fn(async () => ({ item: null, related: [], excluded: false })),
    search: vi.fn(async () => makeResults()),
    getSettings: vi.fn(async () => settings),
    markOpened: vi.fn(async (id: number) => makeItem(id)),
    exportUrl: () => '/api/v1/export',
    openApiUrl: () => '/api/v1/openapi.json',
    eventsUrl: () => '/api/v1/events',
  };
  return { ...empty, ...answers } as ApiClient;
}

/** The browser extension, as far as the UI can tell; unknown calls are answered with an error. */
export function fakeBridge(answers: Partial<Record<BridgeMethod, (params: never) => unknown>>): BrowserBridge {
  return {
    available: true,
    version: '0.2.0',
    ready: async () => true,
    check: async () => true,
    call: async (method, params) => {
      const answer = answers[method];
      if (!answer) throw new Error(`no answer for ${method}`);
      return (await answer(params as never)) as never;
    },
    onChange: () => () => undefined,
    onEvent: () => () => undefined,
    dispose: () => undefined,
  };
}
