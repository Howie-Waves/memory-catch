import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { SERVER, SITE } from '../env';

const extensionPath = fileURLToPath(new URL('../../apps/extension/dist', import.meta.url));

let context: BrowserContext;
let worker: Worker;

interface ItemSummary {
  id: number;
  title: string;
  url: string;
  contentSource: string;
  processing: { extract: string; enrich: string; embed: string };
}

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`${SERVER}/api/v1${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as T;
}

const ready = (items: ItemSummary[]) =>
  items.filter((i) => i.processing.extract === 'done' && i.processing.enrich === 'done' && i.processing.embed === 'done');

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'mc-e2e-')), {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  // point the extension at the test service
  await worker.evaluate(async (url) => {
    await (globalThis as any).memoryCatch.saveSettings({ serverUrl: url });
  }, SERVER);
});

test.afterAll(async () => {
  await context?.close();
});

test('catch a window of tabs, find them again by search and chat, and reopen one', async () => {
  // 1. the user has a few research tabs open
  const pages = ['article-en.html', 'article-zh.html', 'docs.html'];
  for (const file of pages) {
    const page = await context.newPage();
    await page.goto(`${SITE}/${file}`);
  }

  // 2. "Catch this window" in the extension
  const outcome = await worker.evaluate(async (site) => {
    const tabs = (await chrome.tabs.query({})).filter((tab) => tab.url?.startsWith(site));
    return (globalThis as any).memoryCatch.engine.captureTabs(tabs, { source: 'window', close: true, openSessionPage: true });
  }, SITE);
  expect(outcome).toMatchObject({ captured: 3, closed: 3, queued: false, skipped: [] });

  // the tabs are gone and the new session is shown instead
  await expect.poll(() => context.pages().filter((p) => p.url().startsWith(SITE)).length).toBe(0);
  await expect.poll(() => context.pages().some((p) => p.url() === `${SERVER}/sessions/${outcome.sessionId}`)).toBe(true);

  // 3. a PDF that only exists as a link: the extension downloads and uploads it
  const pdfOutcome = await worker.evaluate(async (url) => {
    const fake = { id: -1, windowId: -1, url, title: 'paper.pdf', active: false, pinned: false } as chrome.tabs.Tab;
    return (globalThis as any).memoryCatch.engine.captureTabs([fake], { source: 'link', close: false });
  }, `${SITE}/paper.pdf`);
  expect(pdfOutcome).toMatchObject({ captured: 1, queued: false });

  // 4. background processing finishes (extraction, understanding, indexing)
  await expect
    .poll(async () => ready((await api<{ items: ItemSummary[] }>('/items')).items).length, { timeout: 30_000 })
    .toBe(4);
  const items = (await api<{ items: ItemSummary[] }>('/items')).items;
  const pdf = items.find((i) => i.url.endsWith('paper.pdf'))!;
  expect(pdf).toMatchObject({ title: 'KV Cache Quantization for Long-Context Inference', contentSource: 'pdf' });

  // 5. the library shows what was caught, and the web UI found the extension bridge
  const app = await context.newPage();
  await app.goto(SERVER);
  await expect(app.getByRole('link', { name: /^(收纳标签页|Catch tabs)$/ })).toBeVisible(); // nav entry only shown when the bridge answered
  const bridgeInfo = await app.evaluate(
    () =>
      new Promise((resolve) => {
        const id = 'probe-1';
        window.addEventListener('message', (event) => {
          if (event.data?.source === 'memory-catch-ext' && event.data.id === id) resolve(event.data);
        });
        window.postMessage({ source: 'memory-catch-web', id, method: 'getInfo', params: {} }, window.location.origin);
      }),
  );
  expect(bridgeInfo).toMatchObject({ ok: true, result: { serverUrl: SERVER, protocol: 1 } });
  await expect(app.getByRole('link', { name: 'Native Sparse Attention explained' })).toBeVisible();
  await expect(app.getByRole('link', { name: /Rust 异步编程入门/ })).toBeVisible();

  // 6. keyword + semantic search, in English and Chinese
  await app.goto(`${SERVER}/search?q=${encodeURIComponent('sparse attention')}`);
  await expect(app.getByRole('link', { name: 'Native Sparse Attention explained' })).toBeVisible();
  await app.goto(`${SERVER}/search?q=${encodeURIComponent('异步运行时')}`);
  await expect(app.getByRole('link', { name: /Rust 异步编程入门/ })).toBeVisible();

  // 7. ask in natural language; the answer cites the saved page
  await app.goto(`${SERVER}/chat`);
  const composer = app.getByRole('textbox', { name: /问我任何关于你收藏的问题|Ask anything/ });
  await composer.fill('帮我找一下 webhook signature 的文档');
  await composer.press('Enter');
  await expect(app.getByRole('link', { name: 'Check the webhook signatures' }).first()).toBeVisible();

  // 8. ask to reopen it: the assistant proposes, the user confirms, the extension opens the tab
  await composer.fill('重新打开 webhook signature 的文档');
  await composer.press('Enter');
  const openButton = app.getByRole('button', { name: /打开这 1 个页面|Open these 1 pages/ });
  await expect(openButton).toBeVisible();
  await openButton.click();
  await expect.poll(() => context.pages().some((p) => p.url() === `${SITE}/docs.html`)).toBe(true);

  // the reopen is counted for the "times recalled" metric
  const stats = await api<{ opens: number; tabsClosed: number }>('/stats');
  expect(stats.opens).toBeGreaterThanOrEqual(1);
  expect(stats.tabsClosed).toBe(3);
});

test('keeps captures safe while the service is down', async () => {
  const page = await context.newPage();
  await page.goto(`${SITE}/docs.html?offline=1`);
  // point the extension at a dead port, capture, then bring it back
  await worker.evaluate(async () => {
    await (globalThis as any).memoryCatch.saveSettings({ serverUrl: 'http://127.0.0.1:9' });
  });
  const queued = await worker.evaluate(async (site) => {
    const tabs = (await chrome.tabs.query({})).filter((tab) => tab.url?.startsWith(`${site}/docs.html?offline=1`));
    return (globalThis as any).memoryCatch.engine.captureTabs(tabs, { source: 'tab', close: true });
  }, SITE);
  expect(queued).toMatchObject({ captured: 1, closed: 1, queued: true });
  await expect.poll(() => context.pages().some((p) => p.url().includes('offline=1'))).toBe(false);

  await worker.evaluate(async (url) => {
    await (globalThis as any).memoryCatch.saveSettings({ serverUrl: url });
  }, SERVER);
  const flushed = await worker.evaluate(() => (globalThis as any).memoryCatch.engine.flushPending());
  expect(flushed).toEqual({ flushed: 1, failed: 0 });
  const after = (await api<{ items: ItemSummary[] }>('/items')).items;
  expect(after.some((i) => i.url.includes('offline=1'))).toBe(true);
});
