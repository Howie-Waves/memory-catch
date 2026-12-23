import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Worker } from '@playwright/test';
import { SERVER } from './env';

const extensionPath = fileURLToPath(new URL('../apps/extension/dist', import.meta.url));

export interface Browser {
  context: BrowserContext;
  /** The extension's background worker. */
  worker: Worker;
  extensionId: string;
}

/** A new browser with the extension, pointed at the test service and (unless told otherwise) allowed there. */
export async function startBrowser(args: string[] = [], { allowed = true } = {}): Promise<Browser> {
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'mc-e2e-')), {
    channel: 'chromium',
    headless: true,
    locale: 'zh-CN',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`, '--lang=zh-CN', ...args],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const browser = { context, worker, extensionId: new URL(worker.url()).host };
  await worker.evaluate(async (url) => {
    await (globalThis as any).memoryCatch.saveSettings({ serverUrl: url });
  }, SERVER);
  if (allowed) await allow(browser);
  return browser;
}

/** What the extension thinks of the service. */
export const serverState = ({ worker }: Browser) =>
  worker.evaluate(async () => {
    const { router } = (globalThis as any).memoryCatch;
    return (await router.handle({ kind: 'panel.status' }, { id: chrome.runtime.id })).server as string;
  });

/** Every new browser is another extension to the service: after the first, the user has to allow it (Settings → Connections). */
export async function allow(browser: Browser): Promise<void> {
  if ((await serverState(browser)) === 'waiting') {
    const { extensions } = (await (await fetch(`${SERVER}/api/v1/extensions`)).json()) as { extensions: { id: string; state: string }[] };
    for (const { id } of extensions.filter((extension) => extension.state === 'waiting')) {
      await fetch(`${SERVER}/api/v1/extensions/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allow: true }) });
    }
  }
  const state = await serverState(browser);
  if (state !== 'online') throw new Error(`the extension cannot use the service: ${state}`);
}
