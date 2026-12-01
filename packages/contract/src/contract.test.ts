import { describe, expect, it } from 'vitest';
import {
  API_BASE,
  CaptureRequest,
  ChatEvent,
  ListItemsQuery,
  PROVIDER_PRESETS,
  ROUTES,
  SearchQuery,
  buildOpenApiDocument,
  BridgeMethods,
} from './index';

const html = { kind: 'html' as const, text: 'hello world' };

describe('CaptureRequest', () => {
  it('accepts html, pdf and unavailable tabs and defaults the title', () => {
    const parsed = CaptureRequest.parse({
      clientSessionKey: 'a1b2c3d4-key',
      source: 'window',
      tabs: [
        { url: 'https://a.com', title: 'A', content: html },
        { url: 'https://arxiv.org/pdf/2401.00001', content: { kind: 'pdf' } },
        { url: 'https://b.com', title: 'B', content: { kind: 'unavailable', reason: 'discarded' } },
      ],
    });
    expect(parsed.tabs).toHaveLength(3);
    expect(parsed.tabs[1]?.title).toBe('');
  });

  it('rejects more than 20 tabs per request', () => {
    const tabs = Array.from({ length: 21 }, (_, i) => ({ url: `https://a.com/${i}`, content: html }));
    expect(CaptureRequest.safeParse({ clientSessionKey: 'a1b2c3d4-key', source: 'window', tabs }).success).toBe(false);
  });

  it('rejects an unknown content kind', () => {
    const result = CaptureRequest.safeParse({
      clientSessionKey: 'a1b2c3d4-key',
      source: 'tab',
      tabs: [{ url: 'https://a.com', content: { kind: 'video' } }],
    });
    expect(result.success).toBe(false);
  });
});

describe('query schemas', () => {
  it('parses comma separated and repeated array params and coerces numbers', () => {
    const q = ListItemsQuery.parse({ kind: 'paper,docs', tag: ['rust', 'async'], limit: '10', sessionId: '3' });
    expect(q.kind).toEqual(['paper', 'docs']);
    expect(q.tag).toEqual(['rust', 'async']);
    expect(q.limit).toBe(10);
    expect(q.sessionId).toBe(3);
    expect(q.status).toBe('active');
  });

  it('rejects invalid kinds and dates', () => {
    expect(ListItemsQuery.safeParse({ kind: 'paper,banana' }).success).toBe(false);
    expect(ListItemsQuery.safeParse({ from: 'not-a-date' }).success).toBe(false);
  });

  it('requires a non-empty search query', () => {
    expect(SearchQuery.safeParse({ q: '   ' }).success).toBe(false);
    expect(SearchQuery.parse({ q: ' 稀疏注意力 ' }).q).toBe('稀疏注意力');
  });
});

describe('ChatEvent', () => {
  it('parses each event type', () => {
    const samples = [
      { type: 'start', conversationId: 'c', userMessageId: 'u', assistantMessageId: 'a' },
      { type: 'tool_start', id: 't1', name: 'search_memories', label: '搜索：RAG' },
      { type: 'tool_end', id: 't1', ok: true, summary: '找到 3 条' },
      { type: 'text_delta', delta: '你好' },
      { type: 'citations', items: [] },
      {
        type: 'action',
        action: { id: 'a1', type: 'open_items', itemIds: [1, 2], state: 'proposed' },
      },
      { type: 'error', code: 'llm_error', message: 'boom' },
    ];
    for (const sample of samples) {
      expect(ChatEvent.parse(sample).type).toBe(sample.type);
    }
  });
});

describe('route table and OpenAPI', () => {
  it('has unique route ids and unique method+path pairs', () => {
    const ids = ROUTES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keys = ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('documents every route', () => {
    const doc = buildOpenApiDocument({ version: '0.1.0' }) as { paths: Record<string, Record<string, unknown>> };
    for (const route of ROUTES) {
      const path = API_BASE + route.path.replace(/:(\w+)/g, '{$1}');
      expect(doc.paths[path]?.[route.method.toLowerCase()], `${route.method} ${path}`).toBeDefined();
    }
    expect(() => JSON.stringify(doc)).not.toThrow();
  });
});

describe('presets and bridge', () => {
  it('gives every preset at least one wire format', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(Object.keys(preset.baseUrls).length, preset.id).toBeGreaterThan(0);
    }
  });

  it('applies bridge param defaults', () => {
    expect(BridgeMethods.catchTabs.params.parse({ tabIds: [1] })).toEqual({ tabIds: [1], close: true, source: 'selection' });
    expect(BridgeMethods.openUrls.params.parse({ urls: ['https://a.com'] }).newWindow).toBe(false);
  });
});
