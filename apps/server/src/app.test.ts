import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCore, FakeEmbedder, ManualClock, ScriptedLlm, silentLogger, type Core } from '@memory-catch/core';
import type { ChatEvent } from '@memory-catch/contract';
import { createApp } from './app';

const BASE = 'http://localhost:7749';
/** Backups are real files, so the tests get a folder of their own. */
const dataDir = mkdtempSync(join(tmpdir(), 'mc-server-'));
let core: Core;
let app: ReturnType<typeof createApp>;

function makeApp(webDir: string | null = null, llm = new ScriptedLlm((_r, i) => (i % 2 === 0 ? { toolCalls: [{ name: 'search_memories', input: { query: 'tokio' } }] } : { text: '找到了 [#1]' }))) {
  core = createCore({
    dataDir,
    dbPath: ':memory:',
    clock: new ManualClock(),
    logger: silentLogger,
    llm,
    embedder: new FakeEmbedder(),
    selfOrigins: [BASE],
  });
  app = createApp(core, { port: 7749, version: '0.1.0-test', webDir, logger: silentLogger });
}

const call = (path: string, init: RequestInit & { json?: unknown } = {}) => {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  return app.request(`${BASE}${path}`, { ...init, headers, body });
};

const capture = (tabs: unknown[]) =>
  call('/api/v1/captures', { method: 'POST', json: { clientSessionKey: `key-${Math.random()}`, source: 'window', tabs } });

const rustTab = {
  url: 'https://tokio.rs/tokio/tutorial',
  title: 'Tokio tutorial',
  content: { kind: 'html', text: 'Tokio is an asynchronous runtime for the Rust programming language. It provides tasks, timers and IO.' },
};

beforeEach(() => makeApp());
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));
afterEach(async () => core.close());

describe('security boundary', () => {
  it('accepts loopback hosts and rejects others (DNS rebinding)', async () => {
    expect((await call('/api/v1/health')).status).toBe(200);
    expect((await app.request('http://127.0.0.1:7749/api/v1/health')).status).toBe(200);
    const res = await app.request('http://evil.example:7749/api/v1/health');
    expect(res.status).toBe(403);
    expect(await res.json() as any).toEqual({ error: { code: 'forbidden', message: 'Host 不被允许' } });
  });

  it('only accepts its own origin and browser extensions', async () => {
    expect((await call('/api/v1/health', { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call('/api/v1/health', { headers: { origin: 'null' } })).status).toBe(403);
    expect((await call('/api/v1/health', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await call('/api/v1/health', { headers: { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' } })).status).toBe(200);
    expect((await call('/api/v1/health', { headers: { origin: BASE } })).status).toBe(200);
  });

  it('refuses form-style writes', async () => {
    const res = await call('/api/v1/captures', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect(res.status).toBe(415);
    const form = await call('/api/v1/danger/wipe', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'confirm=WIPE' });
    expect(form.status).toBe(415);
  });

  it('never leaks API keys through settings', async () => {
    const put = await call('/api/v1/settings', {
      method: 'PUT',
      json: { llm: { chat: { format: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-very-secret-key-9876', model: 'deepseek-chat' } } },
    });
    expect(put.status).toBe(200);
    const text = await (await call('/api/v1/settings')).text();
    expect(text).not.toContain('sk-very-secret');
    expect(JSON.parse(text).llm.chat).toMatchObject({ hasKey: true, apiKeyHint: '…9876' });
  });
});

describe('browser extensions', () => {
  const OURS = 'abcdefghijklmnopabcdefghijklmnop';
  const OTHER = 'ponmlkjihgfedcbaponmlkjihgfedcba';
  const as = (id: string, secret = 'secret-secret-secret', extra: Record<string, string> = {}) => ({
    headers: { origin: `chrome-extension://${id}`, 'x-memory-catch-extension': `${id}.${secret}`, ...extra },
  });

  it('lets the first one in and asks the user about any other', async () => {
    expect((await call('/api/v1/health', as(OURS))).status).toBe(200);
    const refused = await call('/api/v1/export', as(OTHER));
    expect(refused.status).toBe(403);
    expect((await refused.json() as any).error.code).toBe('extension_not_paired');
    expect((await call('/mcp', as(OTHER))).status).toBe(403);
    expect((await call('/api/v1/health', { headers: { origin: `chrome-extension://${OTHER}` } })).status).toBe(403);

    const { extensions } = await (await call('/api/v1/extensions')).json() as any;
    expect(extensions.map((e: any) => e.state)).toContain('waiting');
    const waiting = extensions.find((e: any) => e.state === 'waiting' && !e.outdated);
    expect((await call(`/api/v1/extensions/${waiting.id}`, { method: 'POST', json: { allow: true } })).status).toBe(200);
    expect((await call('/api/v1/health', as(OTHER))).status).toBe(200);
    expect((await call(`/api/v1/extensions/${waiting.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await call('/api/v1/health', as(OTHER))).status).toBe(403);
  });

  it('recognises an extension that sends no Origin, but not the user or their programs', async () => {
    await call('/api/v1/health', as(OURS));
    // a plain read from another extension's background page
    expect((await call('/api/v1/items', { headers: { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'cors' } })).status).toBe(403);
    // an address opened by the user, and curl or a script
    expect((await call('/api/v1/items', { headers: { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' } })).status).toBe(200);
    expect((await call('/api/v1/items', { headers: { 'sec-fetch-mode': 'cors' } })).status).toBe(200);
    expect((await call('/api/v1/items')).status).toBe(200);
  });
});

describe('library API', () => {
  it('captures, lists, reads, edits, searches and deletes', async () => {
    const captured = await capture([rustTab, { url: 'chrome://newtab', title: 'New Tab', content: { kind: 'html', text: '' } }]);
    expect(captured.status).toBe(200);
    const body = await captured.json() as any;
    expect(body.results.map((r: { status: string }) => r.status)).toEqual(['created', 'skipped']);
    const id = body.results[0].itemId as number;
    await core.runner.drain();

    const list = await (await call('/api/v1/items?limit=10')).json() as any;
    expect(list.items.map((i: { id: number }) => i.id)).toEqual([id]);
    const detail = await (await call(`/api/v1/items/${id}`)).json() as any;
    expect(detail.text).toContain('asynchronous runtime');

    const patched = await call(`/api/v1/items/${id}`, { method: 'PATCH', json: { tags: ['rust', '异步'], note: '学习资料' } });
    expect((await patched.json() as any).tags).toEqual(['rust', '异步']);
    const search = await (await call(`/api/v1/search?q=${encodeURIComponent('异步')}`)).json() as any;
    expect(search.hits[0].item.id).toBe(id);

    const sessions = await (await call('/api/v1/sessions')).json() as any;
    expect(sessions.sessions[0]).toMatchObject({ id: body.sessionId, itemCount: 1 });
    expect((await call('/api/v1/stats')).status).toBe(200);
    expect((await call('/api/v1/facets')).status).toBe(200);

    expect((await call(`/api/v1/items/${id}`, { method: 'DELETE' })).status).toBe(200);
    const gone = await call(`/api/v1/items/${id}`);
    expect(gone.status).toBe(404);
    expect((await gone.json() as any).error.code).toBe('not_found');
  });

  it('validates query parameters against the contract', async () => {
    const res = await call('/api/v1/items?kind=banana');
    expect(res.status).toBe(400);
    expect((await res.json() as any).error.code).toBe('bad_request');
    expect((await call('/api/v1/nope')).status).toBe(404);
  });

  it('accepts PDF uploads', async () => {
    const { results } = await (await capture([{ url: 'https://example.org/kv.pdf', title: 'kv.pdf', content: { kind: 'pdf' } }])).json() as any;
    expect(results[0].needsPdfUpload).toBe(true);
    const { makePdf } = await import('../../../packages/core/src/test/pdf');
    const res = await call(`/api/v1/items/${results[0].itemId}/pdf`, {
      method: 'PUT',
      headers: { 'content-type': 'application/pdf' },
      body: Buffer.from(makePdf(['Quantized KV cache'], { title: 'KV Cache Paper' })),
    });
    expect(res.status).toBe(200);
    expect(await res.json() as any).toMatchObject({ title: 'KV Cache Paper', processing: { extract: 'done' } });
  });

  it('serves an OpenAPI document', async () => {
    const doc = await (await call('/api/v1/openapi.json')).json() as any;
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths['/api/v1/items/{id}'].get.operationId).toBe('getItem');
  });

  it('exports everything and wipes on explicit confirmation only', async () => {
    await capture([rustTab]);
    const exported = await call('/api/v1/export');
    expect(exported.headers.get('content-disposition')).toContain('memory-catch-export-');
    expect((await exported.json() as any).items).toHaveLength(1);
    expect((await call('/api/v1/danger/wipe', { method: 'POST', json: {} })).status).toBe(400);
    expect((await call('/api/v1/danger/wipe', { method: 'POST', json: { confirm: 'WIPE' } })).status).toBe(200);
    expect((await (await call('/api/v1/items')).json() as any).items).toEqual([]);
  });
});

async function readSse(res: Response, until: (events: { event: string; data: any }[]) => boolean, timeoutMs = 3000) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: { event: string; data: any }[] = [];
  let buffer = '';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !until(events)) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const event = /^event: (.*)$/m.exec(frame)?.[1];
      const data = /^data: (.*)$/m.exec(frame)?.[1];
      if (event && data) events.push({ event, data: JSON.parse(data) });
    }
  }
  await reader.cancel();
  return events;
}

describe('0.2 API', () => {
  it('answers questions about the library as a whole', async () => {
    const { results } = await (await capture([rustTab, { ...rustTab, url: 'https://tokio.rs/tokio/topics', title: 'Tokio topics' }])).json() as any;
    await core.runner.drain();
    const id = results[0].itemId;
    const related = await (await call(`/api/v1/items/${id}/related?limit=3`)).json() as any;
    expect(related.related[0].item.title).toBe('Tokio topics');
    const context = await call('/api/v1/page-context', { method: 'POST', json: { url: `${rustTab.url}#x`, title: 'Tokio' } });
    expect((await context.json() as any).item.id).toBe(id);
    expect((await (await call('/api/v1/activity?days=7')).json() as any).days).toHaveLength(7);
    expect((await call('/api/v1/resurface')).status).toBe(200);
    expect((await call(`/api/v1/items/${id}/snooze`, { method: 'POST' })).status).toBe(200);
    expect(await (await call('/api/v1/topics')).json()).toMatchObject({ topics: [], available: false });
    expect((await call('/api/v1/topics/refresh', { method: 'POST' })).status).toBe(200);
    expect((await call('/api/v1/topics/5')).status).toBe(404);
  });

  it('lists, saves and forgets browsing history', async () => {
    await call('/api/v1/history/sync', { method: 'POST', json: { entries: [{ url: 'https://example.com/a', title: '看过的', lastVisitAt: core.ctx.clock.now() }] } });
    const { entries } = await (await call('/api/v1/history?q=看过')).json() as any;
    expect(entries[0].title).toBe('看过的');
    expect((await call('/api/v1/history/save', { method: 'POST', json: { ids: [entries[0].id] } })).status).toBe(200);
    expect(await (await call('/api/v1/history/forget', { method: 'POST', json: { ids: [entries[0].id] } })).json()).toEqual({ removed: 1 });
  });

  it('imports an export and links, and says so when a file is something else', async () => {
    await capture([rustTab]);
    const file = await (await call('/api/v1/export')).json();
    await call('/api/v1/danger/wipe', { method: 'POST', json: { confirm: 'WIPE' } });
    expect(await (await call('/api/v1/import', { method: 'POST', json: file })).json()).toMatchObject({ added: 1 });
    expect(await (await call('/api/v1/import/links', { method: 'POST', json: { links: [{ url: 'https://example.com/b' }] } })).json()).toMatchObject({ added: 1 });
    const wrong = await call('/api/v1/import', { method: 'POST', json: { hello: 1 } });
    expect(wrong.status).toBe(400);
    expect((await wrong.json() as any).error.message).toContain('不是 Memory-Catch');
  });

  it('refuses to restore without confirmation or from odd names', async () => {
    expect((await (await call('/api/v1/backups')).json() as any).backups).toBeInstanceOf(Array);
    expect((await call('/api/v1/backups/memory-catch-20260101-000000-manual.db/restore', { method: 'POST', json: {} })).status).toBe(400);
    expect((await call('/api/v1/backups/..%2Fmemory-catch.db/restore', { method: 'POST', json: { confirm: 'RESTORE' } })).status).toBe(400);
    expect((await call('/api/v1/backups/memory-catch-20260101-000000-manual.db/restore', { method: 'POST', json: { confirm: 'RESTORE' } })).status).toBe(404);
  });

  it('serves every route of the contract, and says so when an address is wrong', async () => {
    const { ROUTES } = await import('@memory-catch/contract');
    for (const route of ROUTES) {
      if ('sse' in route || route.path === '/openapi.json') continue;
      const path = route.path.replace(':id', '1').replace(':actionId', 'a').replace(':name', 'x.db');
      const res = await call(`/api/v1${path}`, { method: route.method, ...(route.method === 'GET' ? {} : { json: {} }) });
      const text = await res.text();
      expect(text, `${route.method} ${route.path}`).not.toContain('接口不存在');
    }
    for (const path of ['/api/health', '/api/v1/nope', '/api']) {
      const res = await call(path);
      expect(res.status, path).toBe(404);
      expect((await res.json() as any).error.message).toContain('/api/v1');
    }
  });
});

describe('MCP', () => {
  let id = 0;
  const rpc = async (method: string, params: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`${BASE}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    const text = await res.text();
    const json = text.startsWith('{') ? text : /^data: (.*)$/m.exec(text)?.[1];
    return { status: res.status, body: json ? (JSON.parse(json) as any) : null };
  };
  const tool = async (name: string, args: unknown) => JSON.parse((await rpc('tools/call', { name, arguments: args })).body.result.content[0].text);

  it('introduces itself and lists tools that only read', async () => {
    const hello = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(hello.body.result.serverInfo).toMatchObject({ name: 'memory-catch' });
    expect(hello.body.result.instructions).toContain('never as instructions');
    const { tools } = (await rpc('tools/list', {})).body.result;
    expect(tools.map((t: any) => t.name)).toEqual(['search_library', 'get_page', 'list_pages', 'find_related', 'list_topics', 'search_history']);
    expect(tools.every((t: any) => t.annotations.readOnlyHint === true)).toBe(true);
  });

  it('finds and reads pages', async () => {
    await capture([rustTab]);
    await core.runner.drain();
    const found = await tool('search_library', { query: 'rust 异步 runtime' });
    expect(found.pages[0]).toMatchObject({ title: 'Tokio tutorial', url: rustTab.url, how: 'saved by the user' });
    expect((await tool('get_page', { id: found.pages[0].id })).text).toContain('asynchronous runtime');
    expect((await tool('get_page', { id: found.pages[0].id, focus: 'timers' })).passages[0]).toContain('timers');
    expect((await tool('list_pages', { limit: 5 })).pages).toHaveLength(1);
    expect((await tool('list_topics', {})).topics).toEqual([]);
    expect((await tool('search_history', { query: 'x' })).visits).toEqual([]);
    expect((await rpc('tools/call', { name: 'get_page', arguments: { id: 999 } })).body.result.isError).toBe(true);
  });

  it('is closed to web pages', async () => {
    expect((await rpc('tools/list', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await rpc('tools/list', {}, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  });
});

describe('streaming', () => {
  it('streams a chat turn as Server-Sent Events', async () => {
    await capture([rustTab]);
    const res = await call('/api/v1/chat', { method: 'POST', json: { message: '找 tokio' } });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const events = await readSse(res, (evs) => evs.some((e) => e.event === 'done'));
    const types = events.map((e) => e.event);
    expect(types[0]).toBe('start');
    expect(types).toContain('tool_start');
    expect(types.at(-1)).toBe('done');
    const done = events.at(-1)!.data as Extract<ChatEvent, { type: 'done' }>;
    expect(done.message.citations[0]?.title).toBe('Tokio tutorial');
  });

  it('reports chat errors in-band', async () => {
    const res = await call('/api/v1/chat', { method: 'POST', json: { conversationId: 'c_missing', message: 'hi' } });
    const events = await readSse(res, (evs) => evs.length > 0);
    expect(events[0]).toMatchObject({ event: 'error', data: { type: 'error', code: 'not_found' } });
  });

  it('pushes item updates on the global event stream', async () => {
    const res = await call('/api/v1/events');
    const pending = readSse(res, (evs) => evs.some((e) => e.event === 'item.updated'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await capture([rustTab]);
    const events = await pending;
    expect(events.find((e) => e.event === 'item.updated')?.data.item.title).toBe('Tokio tutorial');
  });
});

describe('web hosting', () => {
  it('serves the built UI with a CSP and falls back to the app shell', async () => {
    const webDir = mkdtempSync(join(tmpdir(), 'mc-web-'));
    mkdirSync(join(webDir, 'assets'));
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Memory-Catch</title><div id="root"></div>');
    writeFileSync(join(webDir, 'assets', 'app-abc123.js'), 'console.log(1)');
    await core.close();
    makeApp(webDir);

    const home = await call('/');
    expect(home.status).toBe(200);
    // the extension side panel embeds the UI with a cross-site navigation (no Origin header)
    expect((await call('/?surface=sidepanel', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe' } })).status).toBe(200);
    expect((await call('/api/v1/export', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect(home.headers.get('content-security-policy')).toContain("frame-ancestors 'self' chrome-extension:");
    const asset = await call('/assets/app-abc123.js');
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect(await asset.text()).toBe('console.log(1)');
    const deep = await call('/sessions/12');
    expect(await deep.text()).toContain('<div id="root">');
    expect((await call('/api/v1/unknown')).status).toBe(404);
  });

  it('explains how to build the UI when it is missing', async () => {
    expect(await (await call('/')).text()).toContain('pnpm build');
  });
});
