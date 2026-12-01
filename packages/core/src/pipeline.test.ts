import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestCore } from './test/core-harness';
import { captureRequest, htmlTab, SAMPLE_PAGES } from './test/fixtures';
import { ScriptedLlm } from './llm/fake';
import { LlmError } from './llm/errors';
import { makePdf } from './test/pdf';
import { openAiStream, startMockServer } from './test/mock-llm-server';
import { PDF_UPLOAD_GRACE_MS } from './services/capture.service';

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const enrichJson = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    title: 'Native Sparse Attention',
    summary: '提出原生可训练的稀疏注意力 NSA，兼顾长上下文效率与精度。',
    kind: 'paper',
    tags: ['稀疏注意力', '长上下文'],
    keywords: ['稀疏注意力', 'sparse attention', 'NSA', '长上下文', 'long context'],
    keyPoints: ['动态分层稀疏策略', '硬件对齐优化'],
    language: 'en',
    ...overrides,
  });

describe('enrichment', () => {
  it('stores summary, tags and bilingual keywords and makes them searchable', async () => {
    const llm = new ScriptedLlm(() => ({ text: '```json\n' + enrichJson() + '\n```' }));
    const { core } = createTestCore({ llm });
    const res = core.capture.capture(captureRequest([htmlTab(SAMPLE_PAGES.sparse.url, `${SAMPLE_PAGES.sparse.title} | arXiv`, SAMPLE_PAGES.sparse.text)]));
    const id = res.results[0]!.itemId!;
    await core.runner.drain();

    const item = core.items.get(id);
    expect(item.processing).toMatchObject({ enrich: 'done', embed: 'done', extract: 'done' });
    expect(item.summary).toContain('稀疏注意力');
    expect(item.tags).toEqual(['稀疏注意力', '长上下文']);
    expect(item.keyPoints).toHaveLength(2);
    expect(item.kind).toBe('paper');
    // the page text is English; the Chinese keyword comes from enrichment
    expect((await core.search.search({ q: '稀疏注意力' })).hits[0]?.item.id).toBe(id);
    // the model's title is accepted only because it is a cleanup of the original
    expect(item.title).toBe('Native Sparse Attention');
    const prompt = llm.requests[0]!;
    expect(prompt.system.startsWith('[任务: enrich]')).toBe(true);
    expect((prompt.messages[0] as { content: string }).content).toContain('Long-context modeling');
    await core.close();
  });

  it('rejects invented titles', async () => {
    const llm = new ScriptedLlm(() => ({ text: enrichJson({ title: 'Something Else Entirely' }) }));
    const { core } = createTestCore({ llm });
    const res = core.capture.capture(captureRequest([htmlTab(SAMPLE_PAGES.webhook.url, SAMPLE_PAGES.webhook.title, SAMPLE_PAGES.webhook.text)]));
    await core.runner.drain();
    expect(core.items.get(res.results[0]!.itemId!).title).toBe('Check the webhook signatures'); // cleaned at capture, never replaced
    await core.close();
  });

  it('repairs invalid JSON once, then fails with a readable error', async () => {
    const outputs = ['我认为这是一篇论文。', enrichJson(), '还是不对', '依然不是 JSON'];
    const llm = new ScriptedLlm(() => ({ text: outputs.shift()! }));
    // one model call at a time so the scripted outputs map to items deterministically
    const { core } = createTestCore({ llm, runner: { backoffMs: [1_000], concurrency: { llm: 1 } } });
    const res = core.capture.capture(
      captureRequest([
        htmlTab(SAMPLE_PAGES.sparse.url, SAMPLE_PAGES.sparse.title, SAMPLE_PAGES.sparse.text),
        htmlTab(SAMPLE_PAGES.rustAsync.url, SAMPLE_PAGES.rustAsync.title, SAMPLE_PAGES.rustAsync.text),
      ]),
    );
    await core.runner.drain();
    const [a, b] = res.results.map((r) => core.items.get(r.itemId!));
    expect(a!.processing.enrich).toBe('done');
    expect(b!.processing.enrich).toBe('failed');
    expect(b!.processing.error).toMatch(/无法解析/);
    expect(llm.requests[1]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('不是合法的 JSON') });
    await core.close();
  });

  it('fails fast on permanent model errors and retries transient ones', async () => {
    let calls = 0;
    const llm = new ScriptedLlm(() => {
      calls++;
      return calls === 1 ? { error: new LlmError('rate_limit') } : calls === 2 ? { text: enrichJson() } : { error: new LlmError('auth') };
    });
    const { core, clock } = createTestCore({ llm });
    const res = core.capture.capture(captureRequest([htmlTab(SAMPLE_PAGES.sparse.url, SAMPLE_PAGES.sparse.title, SAMPLE_PAGES.sparse.text)]));
    const id = res.results[0]!.itemId!;
    await core.runner.drain();
    expect(core.items.get(id).processing.enrich).toBe('pending'); // waiting for the model
    clock.advance(13_000); // first outage window (10s) plus jitter
    await core.runner.drain();
    expect(core.items.get(id).processing.enrich).toBe('done');

    core.items.reprocess(id);
    await core.runner.drain();
    const failed = core.items.get(id);
    expect(failed.processing.enrich).toBe('failed');
    expect(failed.processing.error).toMatch(/API Key/);
    expect(calls).toBe(3);
    await core.close();
  });

  it('waits out a model outage without failing pages, probing once per window, and resumes by itself', async () => {
    let down = true;
    let calls = 0;
    const llm = new ScriptedLlm(() => {
      calls++;
      return down ? { error: new LlmError('connection', 'ECONNREFUSED') } : { text: enrichJson() };
    });
    const { core, clock } = createTestCore({ llm });
    const pages = Object.values(SAMPLE_PAGES);
    const ids = core.capture.capture(captureRequest(pages.map((p) => htmlTab(p.url, p.title, p.text)))).results.map((r) => r.itemId!);
    await core.runner.drain();
    expect(calls).toBeLessThanOrEqual(2); // the first jobs probe; the rest wait without calling
    for (let hour = 0; hour < 5; hour++) {
      const before = calls;
      clock.advance(15 * 60_000);
      await core.runner.drain();
      expect(calls - before).toBeLessThanOrEqual(2);
    }
    for (const id of ids) {
      const item = core.items.get(id);
      expect(item.processing.enrich).toBe('pending'); // never "failed" just because the network is down
      expect(item.processing.error ?? '').not.toMatch(/最终/);
    }
    expect(core.items.get(ids[0]!).processing.error).toMatch(/暂时连不上模型/);

    down = false;
    clock.advance(15 * 60_000 + 5_000); // past the window and its jitter
    await core.runner.drain();
    for (const id of ids) expect(core.items.get(id).processing.enrich).toBe('done');
    await core.close();
  });

  it('retries pages that failed during an outage when the service starts again', async () => {
    const { core } = createTestCore({ llm: new ScriptedLlm(() => ({ text: enrichJson() })) });
    const id = core.capture.capture(captureRequest([htmlTab(SAMPLE_PAGES.sparse.url, SAMPLE_PAGES.sparse.title, SAMPLE_PAGES.sparse.text)])).results[0]!.itemId!;
    core.repos.jobs.cancelQueued('enrich', id);
    core.repos.items.update(id, { enrich_state: 'failed', last_error: '无法连接到模型服务，请检查地址、网络或代理（Connection error.）' });
    core.start();
    await core.runner.drain();
    expect(core.items.get(id).processing.enrich).toBe('done');
    await core.close();
  });

  it('does not ask the model about pages that never loaded', async () => {
    let calls = 0;
    const llm = new ScriptedLlm(() => {
      calls++;
      return { text: enrichJson() };
    });
    const { core } = createTestCore({ llm });
    const id = core.capture.capture(
      captureRequest([{ url: 'https://huggingface.co/papers/2502.11089', title: 'huggingface.co', content: { kind: 'unavailable', reason: 'loading' } }]),
    ).results[0]!.itemId!;
    core.repos.jobs.cancelQueued('extract', id);
    core.repos.items.update(id, { extract_state: 'failed', last_error: '抓取正文失败：huggingface.co 响应超时' });
    core.runner.schedule('enrich', { itemId: id });
    await core.runner.drain();
    expect(calls).toBe(0);
    expect(core.items.get(id).processing).toMatchObject({ enrich: 'skipped', error: '抓取正文失败：huggingface.co 响应超时' });
    await core.close();
  });

  it('retries with less text when the model context is too small', async () => {
    const longText = `${SAMPLE_PAGES.sparse.text} `.repeat(40);
    const llm = new ScriptedLlm((req) => {
      const content = (req.messages[0] as { content: string }).content;
      return content.length > 5_000
        ? { error: new LlmError('bad_request', "This model's maximum context length is 4096 tokens") }
        : { text: enrichJson() };
    });
    const { core } = createTestCore({ llm });
    const res = core.capture.capture(captureRequest([htmlTab(SAMPLE_PAGES.sparse.url, SAMPLE_PAGES.sparse.title, longText)]));
    await core.runner.drain();
    expect(core.items.get(res.results[0]!.itemId!).processing.enrich).toBe('done');
    expect((llm.requests[1]!.messages[0] as { content: string }).content).toContain('正文（前 3000 字）');
    await core.close();
  });

  it('skips understanding without a model and catches up once one is configured', async () => {
    const server = await startMockServer(() => ({ sse: openAiStream({ text: enrichJson(), finish: 'stop' }) }));
    closers.push(server.close);
    const { core } = createTestCore();
    const res = core.capture.capture(captureRequest([htmlTab(SAMPLE_PAGES.sparse.url, SAMPLE_PAGES.sparse.title, SAMPLE_PAGES.sparse.text)]));
    const id = res.results[0]!.itemId!;
    await core.runner.drain();
    expect(core.items.get(id).processing.enrich).toBe('skipped');
    expect(core.stats.health().llm.configured).toBe(false);

    core.settings.update({ llm: { chat: { format: 'openai', baseUrl: `${server.url}/v1`, apiKey: 'sk-test-123456', model: 'mock' } } });
    await core.runner.drain();
    expect(core.items.get(id).processing.enrich).toBe('done');
    expect(core.items.get(id).summary).toContain('稀疏注意力');
    expect(server.requests[0]!.headers.authorization).toBe('Bearer sk-test-123456');
    await core.close();
  });

  it('names multi-tab sessions once their items are understood', async () => {
    const llm = new ScriptedLlm((req) => ({ text: req.system.includes('session_name') ? '「LLM 推理与异步编程」\n' : enrichJson() }));
    const { core, clock } = createTestCore({ llm });
    const res = core.capture.capture(
      captureRequest([
        htmlTab(SAMPLE_PAGES.kvcache.url, SAMPLE_PAGES.kvcache.title, SAMPLE_PAGES.kvcache.text),
        htmlTab(SAMPLE_PAGES.rustAsync.url, SAMPLE_PAGES.rustAsync.title, SAMPLE_PAGES.rustAsync.text),
      ]),
    );
    await core.runner.drain();
    clock.advance(15_000);
    await core.runner.drain();
    const session = core.sessions.get(res.sessionId);
    expect(session.name).toBe('LLM 推理与异步编程');
    expect(session.nameSource).toBe('ai');
    await core.close();
  });
});

describe('server-side extraction', () => {
  async function site(routes: Record<string, { type: string; body: string | Uint8Array; status?: number }>) {
    const server = http.createServer((req, res) => {
      const route = routes[req.url ?? ''];
      if (!route) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(route.status ?? 200, { 'content-type': route.type });
      res.end(route.body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it('downloads discarded tabs and PDFs that were never uploaded', async () => {
    const base = await site({
      '/article': {
        type: 'text/html; charset=utf-8',
        body: `<html lang="zh"><head><title>Rust 异步编程</title></head><body><article><h1>Rust 异步编程</h1>${'<p>Future 是惰性的，只有被执行器轮询时才会推进。Tokio 是最常用的异步运行时。</p>'.repeat(8)}</article></body></html>`,
      },
      '/paper.pdf': { type: 'application/pdf', body: makePdf(['KV cache quantization keeps accuracy.'], { title: 'KV Cache Quantization' }) },
    });
    const { core, clock } = createTestCore({ llm: new ScriptedLlm(() => ({ text: enrichJson() })) });
    const res = core.capture.capture(
      captureRequest([
        { url: `${base}/article`, title: 'Rust 异步编程', content: { kind: 'unavailable', reason: 'discarded' } },
        { url: `${base}/paper.pdf`, title: 'paper.pdf', content: { kind: 'pdf' } },
      ]),
    );
    const [article, paper] = res.results.map((r) => r.itemId!);
    await core.runner.drain();
    const fetched = core.items.get(article!);
    expect(fetched.contentSource).toBe('server_fetch');
    expect(fetched.text).toContain('Tokio 是最常用的异步运行时');
    expect(fetched.lang).toBe('zh');
    expect(core.items.get(paper!).processing.extract).toBe('pending'); // still waiting for the extension's upload

    clock.advance(PDF_UPLOAD_GRACE_MS);
    await core.runner.drain();
    const pdf = core.items.get(paper!);
    expect(pdf.title).toBe('KV Cache Quantization');
    expect(pdf.text).toContain('KV cache quantization keeps accuracy.');
    expect(pdf.processing).toMatchObject({ extract: 'done', enrich: 'done', embed: 'done' });
    await core.close();
  });

  it('tries pages again later when the network keeps failing, and picks them up when it works', async () => {
    let online = false;
    const fetchImpl = (async () => {
      if (!online) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
      return new Response('<html><head><title>Transformer (deep learning)</title></head><body><article>' + '<p>The transformer uses positional encoding and multi-head attention.</p>'.repeat(8) + '</article></body></html>', { headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;
    const { core, clock } = createTestCore({ llm: new ScriptedLlm(() => ({ text: enrichJson({ title: undefined }) })), fetchOptions: { fetchImpl } });
    const url = 'https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)';
    const id = core.capture.capture(captureRequest([{ url, title: 'en.wikipedia.org', content: { kind: 'unavailable', reason: 'loading' } }])).results[0]!.itemId!;
    expect(core.items.get(id).title).toBe('Transformer (deep learning architecture)'); // readable until the page arrives
    for (const step of [0, 1_000, 2_000, 3_000]) {
      clock.advance(step);
      await core.runner.drain();
    }
    const waiting = core.items.get(id);
    expect(waiting.processing.extract).toBe('failed');
    expect(waiting.processing.error).toMatch(/en\.wikipedia\.org 响应超时.*10 分钟后自动再试/);

    online = true;
    clock.advance(10 * 60_000);
    await core.runner.drain();
    const fetched = core.items.get(id);
    expect(fetched.processing.extract).toBe('done');
    expect(fetched.title).toBe('Transformer (deep learning)');
    await core.close();
  });

  it('keeps an item findable by title when its page cannot be downloaded', async () => {
    const base = await site({});
    const { core } = createTestCore({ llm: new ScriptedLlm(() => ({ text: enrichJson({ summary: '无法访问的页面' }) })) });
    const res = core.capture.capture(
      captureRequest([{ url: `${base}/gone`, title: 'Tokio internals deep dive', content: { kind: 'unavailable', reason: 'discarded' } }]),
    );
    await core.runner.drain();
    const item = core.items.get(res.results[0]!.itemId!);
    expect(item.processing.extract).toBe('failed');
    expect(item.processing.error).toMatch(/HTTP 404/);
    expect(item.processing.embed).toBe('done');
    expect((await core.search.search({ q: 'tokio internals' })).hits[0]?.item.id).toBe(item.id);
    await core.close();
  });
});

describe('settings', () => {
  it('never returns keys, keeps them on partial updates and clears them on empty strings', async () => {
    const { core } = createTestCore();
    const endpoint = { format: 'openai' as const, baseUrl: 'https://api.stepfun.com/v1/', model: 'step-3.5-flash' };
    let settings = core.settings.update({ llm: { chat: { ...endpoint, apiKey: 'sk-abcdefgh12345678' } } });
    expect(settings.llm.chat).toMatchObject({ baseUrl: 'https://api.stepfun.com/v1', hasKey: true, apiKeyHint: '…5678' });
    expect(JSON.stringify(settings)).not.toContain('sk-abcdefgh');

    settings = core.settings.update({ llm: { chat: { ...endpoint, model: 'step-3.7-flash' } } });
    expect(settings.llm.chat).toMatchObject({ model: 'step-3.7-flash', hasKey: true });
    expect(core.settings.chatEndpoint()?.apiKey).toBe('sk-abcdefgh12345678');

    settings = core.settings.update({ llm: { chat: { ...endpoint, apiKey: '' } } });
    expect(settings.llm.chat?.hasKey).toBe(false);
    await core.close();
  });

  it('uses environment values only as a fallback', async () => {
    const { core } = createTestCore({
      env: { llm: { format: 'anthropic', baseUrl: 'http://127.0.0.1:15721', apiKey: 'PROXY_MANAGED', model: 'step-3.5-flash' } },
    });
    expect(core.settings.chatEndpoint()).toMatchObject({ format: 'anthropic', model: 'step-3.5-flash' });
    expect(core.settings.backgroundEndpoint()?.model).toBe('step-3.5-flash');
    core.settings.update({ llm: { chat: null } });
    expect(core.settings.chatEndpoint()).toBeNull();
    await core.close();
  });
});
