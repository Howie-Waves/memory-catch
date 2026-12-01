/**
 * Real-world shakedown: real pages → the real extension → your model → search and chat.
 * Writes a readable report to e2e/.tmp/real/report.md (plus screenshots) for a human to judge quality;
 * the assertions only catch outright breakage, since real pages and model answers vary.
 */
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import type { ChatEvent, ItemDetail, ItemSummary, SearchResponse } from '@memory-catch/contract';
import { REAL_SERVER, REAL_TMP } from './env';

const extensionPath = fileURLToPath(new URL('../../apps/extension/dist', import.meta.url));
const reportFile = join(REAL_TMP, 'report.md');
const report = (...lines: string[]) => appendFileSync(reportFile, `${lines.join('\n')}\n`);

const PAGES = [
  'https://arxiv.org/abs/2502.11089',
  'https://arxiv.org/pdf/2502.11089', // merges into the abs page
  'https://github.com/tokio-rs/tokio',
  'https://developer.mozilla.org/zh-CN/docs/Web/API/Fetch_API/Using_Fetch',
  'https://docs.python.org/3/library/asyncio-task.html',
  'https://kaisery.github.io/trpl-zh-cn/ch17-00-async-await.html',
  'https://www.ruanyifeng.com/blog/2019/09/react-hooks.html',
  'https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)',
  'https://docs.stripe.com/webhooks',
  'https://news.ycombinator.com/',
  'https://huggingface.co/papers/2502.11089',
];

const SEARCHES = ['稀疏注意力', '协程 并发 超时', 'tokio 运行时', 'webhook 签名校验', '位置编码', 'react 状态管理', 'how to cancel a fetch request'];

const QUESTIONS: { q: string; expectDomain?: string }[] = [
  { q: '我收藏过一篇讲稀疏注意力的论文，它的核心思路是什么？', expectDomain: 'arxiv.org' },
  { q: 'Python 里怎么同时跑多个协程，并且给它们设超时？', expectDomain: 'docs.python.org' },
  { q: '我存过一个讲怎么验证 webhook 请求真伪的文档吗？', expectDomain: 'docs.stripe.com' },
  { q: '今天收藏的东西里，哪些和 Rust 有关？' },
  { q: 'Which of my saved pages explains how to abort a fetch request?', expectDomain: 'developer.mozilla.org' },
];

let context: BrowserContext;
let worker: Worker;
let extensionId: string;

const api = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(`${REAL_SERVER}/api/v1${path}`, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};

async function chat(message: string): Promise<{ events: ChatEvent[]; ms: number }> {
  const started = Date.now();
  const res = await fetch(`${REAL_SERVER}/api/v1/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ message, context: { surface: 'app', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }),
  });
  const body = await res.text();
  const events = body
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => JSON.parse(line.slice(5).trim()) as ChatEvent);
  return { events, ms: Date.now() - started };
}

/** Opens urls in a new window and waits (bounded) until they have loaded; reports the ones that did not. */
async function openWindow(urls: string[]): Promise<{ windowId: number; notLoaded: string[] }> {
  return worker.evaluate(async (urls) => {
    const win = await chrome.windows.create({ url: urls, focused: false });
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const tabs = await chrome.tabs.query({ windowId: win!.id });
      if (tabs.length >= urls.length && tabs.every((t) => t.status === 'complete')) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    await new Promise((r) => setTimeout(r, 2000)); // let client-rendered pages settle
    const tabs = await chrome.tabs.query({ windowId: win!.id });
    return { windowId: win!.id!, notLoaded: tabs.filter((t) => t.status !== 'complete').map((t) => t.url || t.pendingUrl || '?') };
  }, urls);
}

test.describe.serial('real world', () => {
  test.beforeAll(async () => {
    writeFileSync(reportFile, `# 真实网页实测报告\n\n${new Date().toLocaleString('zh-CN')}\n\n`);
    context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'mc-real-')), {
      channel: 'chromium',
      headless: true,
      locale: 'zh-CN',
      viewport: { width: 1280, height: 860 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`, '--lang=zh-CN'],
    });
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    extensionId = new URL(worker.url()).host;
    await worker.evaluate(async (url) => {
      await (globalThis as any).memoryCatch.saveSettings({ serverUrl: url });
    }, REAL_SERVER);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('catch real pages and understand them', async () => {
    const { windowId, notLoaded } = await openWindow(PAGES);
    const started = Date.now();
    const result = await worker.evaluate(async (id) => (globalThis as any).memoryCatch.catchWindow(id, true), windowId);
    report('## 1. 收纳', '', `收纳 ${result.captured} 个，关闭 ${result.closed} 个，跳过 ${result.skipped.length} 个${result.queued ? '（进了本地队列！）' : ''}`);
    if (notLoaded.length) report(`- 60 秒内没加载完（网络问题，服务端会自己去抓）：${notLoaded.join('、')}`);
    for (const s of result.skipped) report(`- 跳过：${s.title} ${s.url}（${s.reason}）`);
    expect(result.queued).toBe(false);

    // wait for extraction, understanding and indexing to settle
    const settled = (p: ItemSummary['processing']) => [p.extract, p.enrich, p.embed].every((s) => s === 'done' || s === 'failed' || s === 'skipped');
    let items: ItemSummary[] = [];
    await expect
      .poll(
        async () => {
          items = (await api<{ items: ItemSummary[] }>('/items?limit=100&status=all')).items;
          const outage = items.find((i) => /暂时连不上模型/.test(i.processing.error ?? ''));
          if (outage) throw new Error(`后台理解连不上模型：${outage.processing.error}`);
          return items.length > 0 && items.every((i) => settled(i.processing));
        },
        { timeout: 10 * 60_000, intervals: [3000] },
      )
      .toBe(true);
    report('', `全部处理完用时 ${Math.round((Date.now() - started) / 1000)} 秒，共 ${items.length} 条`, '');

    for (const summary of items) {
      const item = await api<ItemDetail>(`/items/${summary.id}`);
      const p = item.processing;
      report(
        `### #${item.id} ${item.title}`,
        `- ${item.url}`,
        `- 类型 ${item.kind ?? '—'} · 语言 ${item.lang ?? '—'} · ${item.wordCount} 字/词 · 来源 ${item.contentSource} · 状态 ${p.extract}/${p.enrich}/${p.embed}${p.error ? ` · 错误：${p.error}` : ''}`,
        `- 标签：${item.tags.join('、') || '—'}`,
        `- 摘要：${item.summary ?? '—'}`,
        `- 要点：${item.keyPoints.join(' / ') || '—'}`,
        `- 元数据：${[item.meta.authors?.slice(0, 3).join(', '), item.meta.arxivId && `arXiv ${item.meta.arxivId}`, item.meta.siteName, item.meta.publishedAt].filter(Boolean).join(' · ') || '—'}`,
        `- 正文开头：${(item.text ?? '').replace(/\s+/g, ' ').slice(0, 160)}`,
        '',
      );
    }
    // quality goes into the report (a flaky network loses a few pages); only outright breakage fails the run,
    // because in serial mode a failure here would skip the search and chat sections
    const extracted = items.filter((i) => i.processing.extract === 'done').length;
    const understood = items.filter((i) => i.processing.enrich === 'done').length;
    report(`**正文抓到 ${extracted}/${items.length} 条，理解完成 ${understood}/${items.length} 条**`, '');
    expect(items.length).toBeGreaterThan(0);
    expect(extracted).toBeGreaterThanOrEqual(Math.ceil((PAGES.length - notLoaded.length) / 2));
  });

  test('search real content', async () => {
    report('## 2. 搜索（不调用模型）', '');
    for (const q of SEARCHES) {
      const res = await api<SearchResponse>(`/search?q=${encodeURIComponent(q)}&limit=5`);
      report(`- **${q}**（${res.tookMs} ms）→ ${res.hits.slice(0, 3).map((h) => `${h.item.title.slice(0, 40)} [${h.matchedBy.join('+')}]`).join(' | ') || '（无结果）'}`);
    }
    report('');
  });

  test('chat answers with citations', async () => {
    report('## 3. 对话', '');
    let cited = 0;
    for (const { q, expectDomain } of QUESTIONS) {
      const { events, ms } = await chat(q);
      const tools = events.filter((e): e is Extract<ChatEvent, { type: 'tool_start' }> => e.type === 'tool_start').map((e) => e.label);
      // the answer as the user sees it: narration between lookups is moved into the steps
      const done = events.find((e): e is Extract<ChatEvent, { type: 'done' }> => e.type === 'done');
      const text = done?.message.text ?? events.filter((e): e is Extract<ChatEvent, { type: 'text_delta' }> => e.type === 'text_delta').map((e) => e.delta).join('');
      const notes = done?.message.toolTrace.filter((t) => t.name === 'note').map((t) => t.label) ?? [];
      const citations = events.filter((e): e is Extract<ChatEvent, { type: 'citations' }> => e.type === 'citations').flatMap((e) => e.items);
      const error = events.find((e): e is Extract<ChatEvent, { type: 'error' }> => e.type === 'error');
      const hit = !expectDomain || citations.some((c) => c.domain.endsWith(expectDomain));
      if (expectDomain && hit) cited += 1;
      report(
        `### ${q}`,
        `- 用时 ${(ms / 1000).toFixed(1)} 秒 · 工具：${tools.join(' → ') || '无'}${error ? ` · 错误：${error.message}` : ''}`,
        ...(notes.length ? [`- 过程中的说明（显示在步骤里）：${notes.join(' / ')}`] : []),
        `- 引用：${citations.map((c) => `[#${c.id}] ${c.title.slice(0, 40)}`).join('；') || '无'}${expectDomain ? (hit ? ' ✓' : ` ✗ 应引用 ${expectDomain}`) : ''}`,
        '',
        text.trim().replace(/^/gm, '> '),
        '',
      );
      expect(error).toBeUndefined();
    }
    report(`**引用命中 ${cited}/${QUESTIONS.filter((x) => x.expectDomain).length}**`, '');
  });

  test('side panel: catch the non-paper tabs by asking', async () => {
    const panel: Page = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);
    const windowId = await panel.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));
    await worker.evaluate(
      async ({ windowId, urls }) => {
        for (const url of urls) await chrome.tabs.create({ windowId, url, active: false });
        await new Promise((r) => setTimeout(r, 6000));
      },
      { windowId, urls: ['https://arxiv.org/abs/1706.03762', 'https://www.rust-lang.org/', 'https://docs.python.org/3/tutorial/index.html'] },
    );
    const app = panel.frameLocator('#app');
    await app.getByRole('tab', { name: '对话' }).click();
    const composer = app.getByRole('textbox', { name: '问我任何关于你收藏的问题…' });
    await composer.fill('把当前窗口里和论文无关的标签页都收起来');
    await composer.press('Enter');
    const confirm = app.getByRole('button', { name: /收纳选中的 \d+ 个标签页/ });
    await expect(confirm).toBeVisible({ timeout: 120_000 });
    await panel.screenshot({ path: join(REAL_TMP, 'sidepanel-proposal.png') });
    const proposal = await app.locator('label').allInnerTexts();
    report('## 4. 侧边栏对话收纳', '', `提议：${(await confirm.innerText()).trim()}`, ...proposal.map((t) => `- ${t.replace(/\s+/g, ' ').trim()}`), '');
    await confirm.click();
    await expect
      .poll(async () => (await worker.evaluate(() => chrome.tabs.query({}))).some((t) => t.url?.includes('rust-lang.org')), { timeout: 30_000 })
      .toBe(false);
    const stillOpen = (await worker.evaluate(() => chrome.tabs.query({}))).map((t) => t.url ?? '');
    report(`收纳后论文标签页${stillOpen.some((u) => u.includes('1706.03762')) ? '仍然开着 ✓' : '也被关了 ✗'}`, '');
    await panel.close();
  });

  test('screens for a human look', async () => {
    const page = await context.newPage();
    for (const [name, path] of [
      ['library', '/'],
      ['search', '/search?q=%E7%A8%80%E7%96%8F%E6%B3%A8%E6%84%8F%E5%8A%9B'],
      ['chat', '/chat'],
    ] as const) {
      await page.goto(`${REAL_SERVER}${path}`);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(REAL_TMP, `${name}.png`), fullPage: false });
    }
    const conversations = await api<{ conversations: { id: string }[] }>('/conversations');
    if (conversations.conversations[0]) {
      await page.goto(`${REAL_SERVER}/chat/${conversations.conversations[0].id}`);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(REAL_TMP, 'chat-answer.png'), fullPage: true });
    }
    const first = (await api<{ items: ItemSummary[] }>('/items?limit=1')).items[0];
    if (first) {
      await page.goto(`${REAL_SERVER}/items/${first.id}`);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(REAL_TMP, 'item.png'), fullPage: true });
    }
    await page.close();
  });
});
