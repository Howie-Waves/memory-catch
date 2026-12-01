/**
 * The way people actually browse: read a page, close the tab as usual, and later ask for it.
 * (Lyrics and recipe pages are placeholders served by the fixture site under made-up names.)
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { SERVER, SITE_PORT } from '../env';

const extensionPath = fileURLToPath(new URL('../../apps/extension/dist', import.meta.url));
// local addresses are never remembered automatically, so the pages get ordinary-looking names
const LYRICS = `http://lyrics.test:${SITE_PORT}/chengdu-lyrics.html`;
const RECIPE = `http://recipes.test:${SITE_PORT}/butter-cookies.html`;

let context: BrowserContext;
let worker: Worker;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'mc-e2e-remember-')), {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--lang=zh-CN',
      '--host-resolver-rules=MAP lyrics.test 127.0.0.1, MAP recipes.test 127.0.0.1',
      // a system proxy (e.g. Clash) would try to resolve the made-up names itself and fail
      '--no-proxy-server',
    ],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(async (url) => {
    await (globalThis as any).memoryCatch.saveSettings({ serverUrl: url });
  }, SERVER);
  // read for 3 seconds instead of 20, so the test is quick
  await fetch(`${SERVER}/api/v1/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ capture: { dwellSeconds: 3 } }) });
  await worker.evaluate(async () => (globalThis as any).memoryCatch.captureConfig.refresh());
});

test.afterAll(async () => {
  await context?.close();
});

async function openTab(url: string): Promise<number> {
  return worker.evaluate(async (url) => {
    const tab = await chrome.tabs.create({ url, active: true });
    await new Promise<void>((resolve) => {
      const listener = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
        if (id === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
    });
    return tab.id!;
  }, url);
}

const openUrls = () => worker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url ?? ''));

async function ask(page: Page, question: string): Promise<void> {
  await page.goto(`${SERVER}/chat`);
  const composer = page.getByRole('textbox', { name: '问我任何关于你收藏的问题…' });
  await composer.fill(question);
  await composer.press('Enter');
}

test('a page read and then closed as usual is found and reopened by asking', async () => {
  const tabId = await openTab(LYRICS);
  // the user reads the page (focus is driven directly: headless windows do not report focus reliably)
  await worker.evaluate(async (id) => (globalThis as any).memoryCatch.autoRemember.onFocus(id), tabId);
  await new Promise((r) => setTimeout(r, 3_500));
  await worker.evaluate(async () => (globalThis as any).memoryCatch.autoRemember.check());
  await worker.evaluate((id) => chrome.tabs.remove(id), tabId); // closed the normal way, no "catch"

  await expect
    .poll(async () => ((await (await fetch(`${SERVER}/api/v1/search?q=${encodeURIComponent('成都 歌词')}`)).json()) as { hits: { item: { url: string; origin: string } }[] }).hits.map((h) => `${h.item.origin} ${h.item.url}`))
    .toContain(`auto ${LYRICS}`);

  const page = await context.newPage();
  await ask(page, '我之前好像找了一首叫《成都》的歌的歌词，是吗？你把那个标签也给我打开。');
  const open = page.getByRole('button', { name: '打开这 1 个页面' });
  await expect(open).toBeVisible();
  await open.click();
  await expect.poll(async () => (await openUrls()).includes(LYRICS)).toBe(true);
  await page.close();
});

test('a page only glanced at is found in the browser history and reopened', async () => {
  const tabId = await openTab(RECIPE);
  await worker.evaluate((id) => chrome.tabs.remove(id), tabId); // a glance, far too short to be remembered
  await worker.evaluate(async () => (globalThis as any).memoryCatch.historySync.sync());

  const page = await context.newPage();
  await ask(page, '我刚才看了一眼黄油曲奇的做法，帮我重新打开');
  await expect(page.getByText('黄油曲奇的做法 - 下厨房（测试）').first()).toBeVisible();
  await expect(page.getByText('浏览历史', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '打开这 1 个页面' }).click();
  await expect.poll(async () => (await openUrls()).includes(RECIPE)).toBe(true);
  await page.close();
});
