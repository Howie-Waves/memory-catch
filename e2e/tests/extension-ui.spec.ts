import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { SERVER, SITE } from '../env';

const extensionPath = fileURLToPath(new URL('../../apps/extension/dist', import.meta.url));

let context: BrowserContext;
let worker: Worker;
let extensionId: string;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'mc-e2e-ui-')), {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`, '--lang=zh-CN'],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  await worker.evaluate(async (url) => {
    await (globalThis as any).memoryCatch.saveSettings({ serverUrl: url });
  }, SERVER);
});

test.afterAll(async () => {
  await context?.close();
});

/** Opens fixture pages as background tabs in the same window as `page` (extension pages see "their" window). */
async function openFixturesBeside(page: Page, files: string[]): Promise<number> {
  const windowId = await page.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));
  await worker.evaluate(
    async ({ windowId, urls }) => {
      for (const url of urls) {
        const tab = await chrome.tabs.create({ windowId, url, active: false });
        // wait until the page has loaded so its content can be read
        await new Promise<void>((resolve) => {
          const listener = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
            if (id === tab.id && info.status === 'complete') {
              chrome.tabs.onUpdated.removeListener(listener);
              resolve();
            }
          };
          chrome.tabs.onUpdated.addListener(listener);
        });
      }
    },
    { windowId, urls: files.map((f) => `${SITE}/${f}`) },
  );
  return windowId;
}

const openTabUrls = () => worker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url ?? ''));

test('popup: catch the window, then undo', async () => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await openFixturesBeside(popup, ['article-en.html?popup=1', 'docs.html?popup=1']);
  await popup.reload();

  await expect(popup.locator('#status')).toHaveAttribute('data-state', 'online');
  await expect(popup.locator('#window-count')).toHaveText(/\d+/);
  await popup.locator('#catch-window').click();
  await expect(popup.locator('#result-text')).toContainText('已收纳 2 个');
  await expect.poll(async () => (await openTabUrls()).filter((u) => u.includes('popup=1')).length).toBe(0);

  // undo brings the tabs back (as a tab group)
  await popup.locator('#undo').click();
  await expect(popup.locator('#result-text')).toContainText('已重新打开 2 个标签页');
  await expect.poll(async () => (await openTabUrls()).filter((u) => u.includes('popup=1')).length).toBe(2);
  await popup.close();
});

test('side panel: the embedded app reaches the extension through the panel host', async () => {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);
  await openFixturesBeside(panel, ['article-zh.html?panel=1', 'docs.html?panel=1']);
  const app = panel.frameLocator('#app');

  // the catch tab lists the tabs of this window, read through the bridge
  await app.getByRole('tab', { name: '收纳' }).click();
  const row = app.locator('label', { hasText: 'Rust 异步编程入门' });
  await expect(row).toBeVisible();
  await row.locator('input[type=checkbox]').check();
  await app.getByRole('button', { name: '收纳选中（1）' }).click();
  await expect.poll(async () => (await openTabUrls()).some((u) => u.includes('article-zh.html?panel=1'))).toBe(false);
  expect((await openTabUrls()).some((u) => u.includes('docs.html?panel=1'))).toBe(true);
  await panel.close();
});

test('side panel chat: "catch the Rust tabs" proposes them and catches on confirmation', async () => {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);
  await openFixturesBeside(panel, ['article-zh.html?chat=1', 'article-en.html?chat=1']);
  const app = panel.frameLocator('#app');

  await app.getByRole('tab', { name: '对话' }).click();
  const composer = app.getByRole('textbox', { name: '问我任何关于你收藏的问题…' });
  await composer.fill('把关于 Rust 的标签都收起来');
  await composer.press('Enter');

  const confirm = app.getByRole('button', { name: '收纳选中的 1 个标签页' });
  await expect(confirm).toBeVisible();
  await expect(app.getByText('Rust 异步编程入门', { exact: false }).first()).toBeVisible();
  await confirm.click();
  await expect.poll(async () => (await openTabUrls()).some((u) => u.includes('article-zh.html?chat=1'))).toBe(false);
  // the unrelated tab stays open, and the decision is recorded in the conversation
  expect((await openTabUrls()).some((u) => u.includes('article-en.html?chat=1'))).toBe(true);
  await expect(app.getByText('已收纳 1 个标签页').first()).toBeVisible();
});
