import { describe, expect, it, vi } from 'vitest';
import type { ChatEvent, ItemSummary, UIMessage } from '@memory-catch/contract';
import {
  ApiError,
  chatReducer,
  createApiClient,
  createBrowserBridge,
  initialChatState,
  overallState,
  parseSSE,
  splitCitations,
  subscribeServerEvents,
  toQueryString,
} from './index';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const value of iter) out.push(value);
  return out;
}

describe('parseSSE', () => {
  it('reassembles frames split across chunks and ignores comments', async () => {
    const messages = await collect(
      parseSSE(streamOf(['event: text_del', 'ta\ndata: {"a"', ':1}\n', '\n: ping\n\nevent: done\r\ndata: line1\r\ndata: line2\r\n\r\n', 'data: tail'])),
    );
    expect(messages).toEqual([
      { event: 'text_delta', data: '{"a":1}' },
      { event: 'done', data: 'line1\nline2' },
      { event: 'message', data: 'tail' },
    ]);
  });
});

const item = (id: number): ItemSummary => ({
  id,
  url: `https://a.com/${id}`,
  title: `Item ${id}`,
  domain: 'a.com',
  faviconUrl: null,
  kind: 'article',
  summary: null,
  tags: [],
  note: null,
  status: 'active',
  origin: 'manual',
  lang: null,
  wordCount: 0,
  contentSource: 'extension',
  processing: { extract: 'done', enrich: 'done', embed: 'done', error: null },
  firstCapturedAt: '2026-11-30T00:00:00.000Z',
  lastCapturedAt: '2026-11-30T00:00:00.000Z',
  captureCount: 1,
  lastSessionId: 1,
  openCount: 0,
  lastOpenedAt: null,
});

describe('chatReducer', () => {
  it('builds an assistant message from a streamed turn', () => {
    const events: ChatEvent[] = [
      { type: 'start', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1' },
      { type: 'tool_start', id: 't1', name: 'search_memories', label: '搜索：RAG' },
      { type: 'tool_end', id: 't1', ok: true, summary: '找到 2 条' },
      { type: 'text_delta', delta: '找到了 ' },
      { type: 'text_delta', delta: '[#1]' },
      { type: 'citations', items: [item(1)] },
      { type: 'action', action: { id: 'x', type: 'open_items', itemIds: [1], state: 'proposed' } },
    ];
    let state = chatReducer(initialChatState, { type: 'send', text: '找 RAG', localId: 'l1', createdAt: '2026-11-30T00:00:00Z' });
    expect(state.streaming).toBe(true);
    for (const event of events) state = chatReducer(state, { type: 'event', event });
    expect(state.conversationId).toBe('c1');
    expect(state.messages.map((m) => m.id)).toEqual(['u1', 'a1']);
    const assistant = state.messages[1]!;
    expect(assistant).toMatchObject({ text: '找到了 [#1]', status: 'streaming' });
    expect(assistant.toolTrace).toEqual([{ id: 't1', name: 'search_memories', label: '搜索：RAG', ok: true, summary: '找到 2 条' }]);
    expect(assistant.actions).toHaveLength(1);

    const final: UIMessage = { ...assistant, status: 'complete' };
    state = chatReducer(state, { type: 'event', event: { type: 'done', message: final } });
    expect(state.streaming).toBe(false);
    expect(state.messages[1]!.status).toBe('complete');

    state = chatReducer(state, { type: 'action_updated', action: { id: 'x', type: 'open_items', itemIds: [1], state: 'done' } });
    expect(state.messages[1]!.actions[0]!.state).toBe('done');
  });

  it('moves lookup narration from the answer into the trace', () => {
    const events: ChatEvent[] = [
      { type: 'start', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1' },
      { type: 'text_delta', delta: '找到了，' },
      { type: 'text_delta', delta: '我再看看细节：' },
      { type: 'narration', text: '找到了，我再看看细节：' },
      { type: 'tool_start', id: 't1', name: 'get_memory', label: '查看 [#1]' },
      { type: 'tool_end', id: 't1', ok: true, summary: 'NSA' },
      { type: 'text_delta', delta: '核心思路是 [#1]' },
    ];
    let state = chatReducer(initialChatState, { type: 'send', text: '稀疏注意力', localId: 'l1', createdAt: 'x' });
    for (const event of events) state = chatReducer(state, { type: 'event', event });
    const assistant = state.messages[1]!;
    expect(assistant.text).toBe('核心思路是 [#1]');
    expect(assistant.toolTrace.map((t) => [t.name, t.label])).toEqual([
      ['note', '找到了，我再看看细节：'],
      ['get_memory', '查看 [#1]'],
    ]);
  });

  it('marks errors and aborts on the pending assistant message', () => {
    let state = chatReducer(initialChatState, { type: 'send', text: 'hi', localId: 'l', createdAt: 'x' });
    state = chatReducer(state, { type: 'event', event: { type: 'error', code: 'llm_error', message: 'boom' } });
    expect(state.messages[1]).toMatchObject({ status: 'error', error: { code: 'llm_error', message: 'boom' } });
    expect(state.error?.message).toBe('boom');

    let aborted = chatReducer(initialChatState, { type: 'send', text: 'hi', localId: 'l', createdAt: 'x' });
    aborted = chatReducer(aborted, { type: 'abort' });
    expect(aborted).toMatchObject({ streaming: false });
    expect(aborted.messages[1]!.status).toBe('aborted');
  });
});

describe('display helpers', () => {
  it('splits citation markers', () => {
    expect(splitCitations('见 [#12] 和 [#3]。')).toEqual([
      { type: 'text', text: '见 ' },
      { type: 'citation', id: 12 },
      { type: 'text', text: ' 和 ' },
      { type: 'citation', id: 3 },
      { type: 'text', text: '。' },
    ]);
  });

  it('summarises pipeline state', () => {
    expect(overallState({ extract: 'done', enrich: 'running', embed: 'pending', error: null })).toBe('processing');
    expect(overallState({ extract: 'failed', enrich: 'done', embed: 'done', error: 'x' })).toBe('failed');
    expect(overallState({ extract: 'done', enrich: 'skipped', embed: 'done', error: null })).toBe('needs_model');
    expect(overallState({ extract: 'done', enrich: 'done', embed: 'skipped', error: null })).toBe('ready');
  });
});

describe('API client', () => {
  it('builds query strings and maps API errors', async () => {
    expect(toQueryString({ kind: ['paper', 'docs'], q: '稀疏', empty: '', none: undefined, limit: 5 })).toBe(
      '?kind=paper%2Cdocs&q=%E7%A8%80%E7%96%8F&limit=5',
    );
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe('http://localhost:7749/api/v1/items/9');
      return new Response(JSON.stringify({ error: { code: 'not_found', message: '条目不存在' } }), { status: 404 });
    });
    const api = createApiClient({ baseUrl: 'http://localhost:7749/', fetch: fetchMock as typeof fetch });
    const error = await api.getItem(9).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: 'not_found', message: '条目不存在' });
  });

  it('reports network failures as status 0', async () => {
    const api = createApiClient({ baseUrl: '', fetch: (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch });
    await expect(api.health()).rejects.toMatchObject({ status: 0, code: 'network', isNetwork: true });
  });

  it('streams chat events', async () => {
    const body = ['event: start\ndata: {"type":"start","conversationId":"c","userMessageId":"u","assistantMessageId":"a"}\n\n', 'event: text_delta\ndata: {"type":"text_delta","delta":"hi"}\n\n'];
    const api = createApiClient({
      baseUrl: '',
      fetch: (async (_url: unknown, init?: RequestInit) => {
        expect(JSON.parse(String(init?.body))).toEqual({ message: 'yo' });
        return new Response(streamOf(body), { headers: { 'content-type': 'text/event-stream' } });
      }) as typeof fetch,
    });
    const events = await collect(api.chat({ message: 'yo' }));
    expect(events.map((e) => e.type)).toEqual(['start', 'text_delta']);
  });
});

class FakeWindow extends EventTarget {
  parent: unknown = this;
  location = { origin: 'http://localhost:7749' };
  posted: { message: any; origin: string }[] = [];
  extension: ((message: any) => void) | null = null;
  postMessage(message: unknown, origin: string) {
    this.posted.push({ message, origin });
    queueMicrotask(() => this.extension?.(message));
  }
  deliver(data: unknown, source: unknown = this) {
    const event = new MessageEvent('message', { data });
    Object.defineProperty(event, 'source', { value: source });
    this.dispatchEvent(event);
  }
}

describe('browser bridge', () => {
  it('detects the extension and round-trips calls', async () => {
    const win = new FakeWindow();
    win.extension = (message) => {
      if (message.type === 'ping') win.deliver({ source: 'memory-catch-ext', type: 'hello', version: '0.1.0', protocol: 1 });
      if (message.method === 'openUrls') win.deliver({ source: 'memory-catch-ext', id: message.id, ok: true, result: { opened: message.params.urls.length } });
      if (message.method === 'getOpenTabs') win.deliver({ source: 'memory-catch-ext', id: message.id, ok: false, error: { code: 'denied', message: 'nope' } });
    };
    const bridge = createBrowserBridge({ window: win as never, detectTimeoutMs: 50 });
    expect(await bridge.ready()).toBe(true);
    expect(bridge.version).toBe('0.1.0');
    expect(win.posted[0]).toEqual({ message: { source: 'memory-catch-web', type: 'ping' }, origin: 'http://localhost:7749' });
    await expect(bridge.call('openUrls', { urls: ['https://a.com', 'https://b.com'] })).resolves.toEqual({ opened: 2 });
    await expect(bridge.call('getOpenTabs', { scope: 'window' })).rejects.toMatchObject({ code: 'denied' });
    bridge.dispose();
  });

  it('ignores messages from other sources and reports unavailability', async () => {
    const win = new FakeWindow();
    win.extension = () => win.deliver({ source: 'memory-catch-ext', type: 'hello', version: 'x' }, {});
    const bridge = createBrowserBridge({ window: win as never, detectTimeoutMs: 30 });
    expect(await bridge.ready()).toBe(false);
    await expect(bridge.call('getInfo', {})).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('notices when the extension is switched off, and when it is back', async () => {
    const win = new FakeWindow();
    const answer = (message: { type?: string }) => message.type === 'ping' && win.deliver({ source: 'memory-catch-ext', type: 'hello', version: '1', protocol: 1 });
    win.extension = answer;
    const bridge = createBrowserBridge({ window: win as never, detectTimeoutMs: 20 });
    const changes: boolean[] = [];
    bridge.onChange((available) => changes.push(available));
    await bridge.ready();
    expect(await bridge.check()).toBe(true);
    win.extension = null;
    expect(await bridge.check()).toBe(false);
    await expect(bridge.call('getInfo', {})).rejects.toMatchObject({ code: 'unavailable' }); // at once, not after a long wait
    win.extension = answer;
    expect(await bridge.check()).toBe(true);
    expect(changes).toEqual([true, false, true]);
  });

  it('talks to the parent frame when embedded in the side panel', async () => {
    const parent = new FakeWindow();
    const win = new FakeWindow();
    win.parent = parent;
    parent.extension = () => win.deliver({ source: 'memory-catch-ext', type: 'hello', version: '1', protocol: 1 }, parent);
    const bridge = createBrowserBridge({ window: win as never, detectTimeoutMs: 50 });
    expect(await bridge.ready()).toBe(true);
    expect(parent.posted[0]!.origin).toBe('*');
  });
});

describe('server events', () => {
  it('dispatches events and reconnects after errors', async () => {
    vi.useFakeTimers();
    const instances: FakeEventSource[] = [];
    class FakeEventSource extends EventTarget {
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      closed = false;
      constructor(readonly url: string) {
        super();
        instances.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    const onEvent = vi.fn();
    const onConnectionChange = vi.fn();
    const stop = subscribeServerEvents('/api/v1/events', { onEvent, onConnectionChange, EventSourceImpl: FakeEventSource as never });
    instances[0]!.onopen?.();
    instances[0]!.dispatchEvent(new MessageEvent('item.deleted', { data: JSON.stringify({ type: 'item.deleted', id: 3 }) }));
    expect(onEvent).toHaveBeenCalledWith({ type: 'item.deleted', id: 3 });
    instances[0]!.onerror?.();
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);
    vi.advanceTimersByTime(1_000);
    expect(instances).toHaveLength(2);
    stop();
    expect(instances[1]!.closed).toBe(true);
    vi.useRealTimers();
  });
});
