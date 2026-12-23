import { expect, test, type Page } from '@playwright/test';
import { SERVER, SITE, SITE_PORT } from '../env';
import { startBrowser, type Browser } from '../extension';

let browser: Browser;
const popupUrl = () => `chrome-extension://${browser.extensionId}/popup/popup.html`;
const panelUrl = () => `chrome-extension://${browser.extensionId}/sidepanel/sidepanel.html`;

test.beforeAll(async () => {
  // a page with an ordinary name: local addresses are never remembered on their own
  browser = await startBrowser(['--host-resolver-rules=MAP blog.test 127.0.0.1', '--no-proxy-server']);
});

test.afterAll(async () => {
  await browser?.context.close();
});

/** Opens fixture pages as background tabs in the same window as `page` (extension pages see "their" window). */
async function openFixturesBeside(page: Page, files: string[]): Promise<number> {
  const windowId = await page.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));
  await browser.worker.evaluate(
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

const openTabUrls = () => browser.worker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url ?? ''));

test('popup: catch the window, then undo', async () => {
  const popup = await browser.context.newPage();
  await popup.goto(popupUrl());
  await openFixturesBeside(popup, ['article-en.html?popup=1', 'docs.html?popup=1']);
  await popup.reload();

  await expect(popup.locator('#status')).toHaveAttribute('data-state', 'online');
  await expect(popup.locator('#window-count')).toHaveText('2 个标签页');
  await popup.locator('#catch-window').click();
  await expect(popup.locator('#result-text')).toContainText('已收纳 2 个');
  await expect.poll(async () => (await openTabUrls()).filter((u) => u.includes('popup=1')).length).toBe(0);

  // undo brings the tabs back (as a tab group)
  await popup.locator('#undo').click();
  await expect(popup.locator('#result-text')).toContainText('已重新打开 2 个标签页');
  await expect.poll(async () => (await openTabUrls()).filter((u) => u.includes('popup=1')).length).toBe(2);
  await popup.close();
});

test('popup: find a page by typing, and get to its tab', async () => {
  const popup = await browser.context.newPage();
  await popup.goto(popupUrl());
  await openFixturesBeside(popup, ['article-en.html?find=1']);
  await popup.reload();
  await popup.locator('#catch-window').click(); // saved, and closed
  await expect(popup.locator('#result-text')).toContainText(/已收纳 \d+ 个/);

  await popup.locator('#find').fill('sparse attention');
  const first = popup.getByRole('option').first();
  await expect(first).toContainText('Native Sparse Attention explained');
  await expect(first.locator('mark').first()).toBeVisible();
  await expect(popup.getByRole('option', { name: '在 Memory-Catch 里查看全部结果' })).toBeVisible();
  await Promise.all([popup.waitForEvent('close'), popup.locator('#find').press('Enter')]);
  await expect.poll(async () => (await openTabUrls()).some((u) => u.includes('article-en.html'))).toBe(true);

  // the address bar ("mc", space, …) finds the same
  const suggestions = await browser.worker.evaluate(() => (globalThis as any).memoryCatch.finder.suggest('sparse attention'));
  expect(suggestions[0].description).toContain('<match>Sparse Attention</match>');
});

test('popup: shows what happens with the page in front, pauses recording and leaves out a site', async () => {
  const page = await browser.context.newPage();
  await page.goto(`http://blog.test:${SITE_PORT}/article-zh.html?state=1`);
  const popup = await browser.context.newPage();
  await popup.goto(popupUrl());
  // here the popup is a tab itself: ask about the page as if the popup hung over it
  const ask = (message: object) => popup.evaluate((m) => chrome.runtime.sendMessage(m), message);
  await page.bringToFront();
  const windowId = await popup.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));
  const status = async () => (await ask({ kind: 'popup.status', windowId })) as { page: { host: string; state: string } | null; recording: string };
  await expect.poll(async () => (await status()).page).toMatchObject({ host: 'blog.test', state: 'reading' });

  await popup.locator('#pause').selectOption({ label: '暂停 1 小时' });
  await expect(popup.locator('#status')).toHaveAttribute('data-state', 'paused');
  expect(await status()).toMatchObject({ recording: 'paused', page: { state: 'off' } });
  expect(await browser.worker.evaluate(() => chrome.action.getBadgeText({}))).toBe('停');
  await popup.locator('#resume').click();
  await expect(popup.locator('#status')).toHaveAttribute('data-state', 'online');

  await expect(popup.locator('#exclude')).toHaveText('不再记录 blog.test');
  await popup.locator('#exclude').click();
  await expect(popup.locator('#result-text')).toContainText('以后不会自动记住 blog.test');
  expect((await status()).page).toMatchObject({ state: 'excluded' });
  const settings = (await (await fetch(`${SERVER}/api/v1/settings`)).json()) as { capture: { excludedDomains: string[] } };
  expect(settings.capture.excludedDomains).toContain('blog.test');
  await popup.locator('#undo').click();
  await expect(popup.locator('#exclude')).toHaveText('不再记录 blog.test');
  await page.close();
  await popup.close();
});

test('side panel: knows the page next to it', async () => {
  const panel = await browser.context.newPage();
  await panel.goto(panelUrl());
  const app = panel.frameLocator('#app');
  await expect(app.getByText('这里没有网页')).toBeVisible(); // here the panel is a tab itself
  const page = await browser.context.newPage();
  await page.goto(`http://blog.test:${SITE_PORT}/article-zh.html?panel=page`);
  await page.bringToFront();
  await expect(app.getByRole('heading', { name: /Rust 异步编程入门/ })).toBeVisible();
  await app.getByRole('button', { name: '现在保存' }).click();
  await expect(app.getByText(/已保存，.*看过/)).toBeVisible();
  // the toolbar icon says that the tab is safe to close
  const mark = await browser.worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: '*://blog.test/*' });
    return chrome.action.getBadgeText({ tabId: tab!.id });
  });
  expect(mark).toBe('✓');
  await page.close();
  await panel.close();
});

test('side panel: the embedded app reaches the extension through the panel host', async () => {
  const panel = await browser.context.newPage();
  await panel.goto(panelUrl());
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
  const panel = await browser.context.newPage();
  await panel.goto(panelUrl());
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

test('a second browser has to be allowed first', async () => {
  const second = await startBrowser([], { allowed: false });
  try {
    const popup = await second.context.newPage();
    await popup.goto(`chrome-extension://${second.extensionId}/popup/popup.html`);
    await expect(popup.locator('#status')).toHaveAttribute('data-state', 'waiting');
    await expect(popup.locator('#notice-text')).toContainText('点一次「允许」');
    const panel = await second.context.newPage();
    await panel.goto(`chrome-extension://${second.extensionId}/sidepanel/sidepanel.html`);
    await expect(panel.getByRole('heading', { name: '需要你允许一次' })).toBeVisible();

    // what is caught meanwhile waits in the browser
    const page = await second.context.newPage();
    await page.goto(`${SITE}/docs.html?second=1`);
    const outcome = await second.worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: '*://127.0.0.1/docs.html?second=1' });
      return (globalThis as any).memoryCatch.engine.captureTabs(tabs, { source: 'tab', close: true });
    });
    expect(outcome).toMatchObject({ captured: 1, queued: true });

    // the button leads to the place where it is allowed
    const [app] = await Promise.all([second.context.waitForEvent('page'), popup.locator('#notice-action').click()]);
    await expect(app).toHaveURL(`${SERVER}/settings/connections`);
    await app.getByRole('button', { name: '允许', exact: true }).click();
    // the open panel notices by itself, and what waited is sent
    await expect(panel.frameLocator('#app').getByRole('tab', { name: '对话' })).toBeVisible();
    await expect.poll(() => second.worker.evaluate(async () => (await (globalThis as any).memoryCatch.engine.flushPending(), (globalThis as any).memoryCatch.wal.count()))).toBe(0);
  } finally {
    await second.context.close();
  }
});

test('an open Memory-Catch page connects by itself when the extension arrives, and notices when it is gone', async () => {
  const useServer = (serverUrl: string) => browser.worker.evaluate((url) => (globalThis as any).memoryCatch.saveSettings({ serverUrl: url }), serverUrl);
  await useServer('http://127.0.0.1:9'); // for this page there is no extension yet
  const app = await browser.context.newPage();
  await app.goto(`${SERVER}/capture`);
  await expect(app.getByRole('heading', { name: '浏览器扩展还没连接' })).toBeVisible();
  await useServer(SERVER);
  await expect(app.getByRole('heading', { name: '收纳标签页' })).toBeVisible();

  // this browser drops an extension that restarts itself, like the user switching it off (so this test comes last)
  await browser.worker.evaluate(() => void setTimeout(() => chrome.runtime.reload(), 20));
  await app.waitForTimeout(300);
  await app.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // the user comes back to the page
  await expect(app.getByRole('heading', { name: '浏览器扩展还没连接' })).toBeVisible();
  await app.close();
});
