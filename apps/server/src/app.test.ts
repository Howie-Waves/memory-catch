import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCore, FakeEmbedder, ManualClock, ScriptedLlm, silentLogger, type Core } from '@memory-catch/core';
import type { ChatEvent } from '@memory-catch/contract';
import { createApp } from './app';

const BASE = 'http://localhost:7749';
let core: Core;
let app: ReturnType<typeof createApp>;

function makeApp(webDir: string | null = null, llm = new ScriptedLlm((_r, i) => (i % 2 === 0 ? { toolCalls: [{ name: 'search_memories', input: { query: 'tokio' } }] } : { text: '找到了 [#1]' }))) {
  core = createCore({
    dataDir: '/tmp/memory-catch-server-test',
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
    expect((await call('/api/v1/health', { headers: { origin: 'chrome-extension://abcdefghijklmnop' } })).status).toBe(200);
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
