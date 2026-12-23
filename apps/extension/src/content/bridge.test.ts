import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../test/chrome-mock';

const ORIGIN = 'http://localhost:7749';

/** A page of this origin, with a way to put the content script into it. */
function page(origin = ORIGIN) {
  const listeners = new Set<(event: unknown) => void>();
  const posted: { type?: string; id?: string; ok?: boolean }[] = [];
  const window = {
    addEventListener: (_: string, fn: (event: unknown) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (event: unknown) => void) => listeners.delete(fn),
    postMessage: (message: object) => posted.push(message),
  };
  const calls: string[] = [];
  const chrome = {
    storage: { local: memoryStorage() },
    runtime: {
      id: 'ext-id' as string | undefined,
      getManifest: () => ({ version: '0.2.0' }),
      sendMessage: async (message: { method: string }) => {
        calls.push(message.method);
        return { ok: true, result: null };
      },
    },
  };
  vi.stubGlobal('window', window);
  vi.stubGlobal('location', { origin });
  vi.stubGlobal('chrome', chrome);
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    chrome,
    calls,
    posted,
    listeners,
    async inject() {
      vi.resetModules();
      await import('./bridge');
      await settle();
    },
    async say(data: object, from: object = window) {
      for (const listener of [...listeners]) listener({ source: from, origin, data: { source: 'memory-catch-web', ...data } });
      await settle();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { __memoryCatchBridge?: symbol }).__memoryCatchBridge;
});

describe('page bridge', () => {
  it('announces the extension and passes on requests, on Memory-Catch pages only', async () => {
    const p = page();
    await p.inject();
    expect(p.posted).toMatchObject([{ type: 'hello', version: '0.2.0' }]);
    await p.say({ id: 'a', method: 'getInfo' });
    expect(p.calls).toEqual(['getInfo']);
    expect(p.posted.at(-1)).toMatchObject({ id: 'a', ok: true });
    await p.say({ id: 'b', method: 'getInfo' }, {}); // from another frame
    expect(p.calls).toHaveLength(1);

    const other = page('http://localhost:3000');
    await other.inject();
    expect(other.listeners.size).toBe(0);
    expect(other.posted).toEqual([]);
  });

  it('carries out a request once when the page has an older copy of the script', async () => {
    const p = page();
    await p.inject();
    await p.inject(); // the extension was installed again while the page was open
    await p.say({ id: 'a', method: 'catchTabs' });
    expect(p.calls).toEqual(['catchTabs']);
    expect(p.listeners.size).toBe(1);
  });

  it('goes quiet when the extension has been removed', async () => {
    const p = page();
    await p.inject();
    p.chrome.runtime.id = undefined;
    const before = p.posted.length;
    await p.say({ id: 'a', method: 'getInfo' });
    expect(p.calls).toEqual([]);
    expect(p.posted).toHaveLength(before);
  });
});
