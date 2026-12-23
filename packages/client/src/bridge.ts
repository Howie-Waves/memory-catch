import { BRIDGE_EXT_SOURCE, BRIDGE_WEB_SOURCE } from '@memory-catch/contract/constants';
import type { BridgeEventName, BridgeMethod, BridgeParams, BridgeResult } from '@memory-catch/contract';

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}

export interface BrowserBridge {
  /** True once the extension has announced itself. */
  readonly available: boolean;
  /** Extension version, when available. */
  readonly version: string | null;
  /** Resolves once detection finished (true = extension present). */
  ready(): Promise<boolean>;
  /** Asks again: the extension may have been installed, updated, switched off or removed since. */
  check(): Promise<boolean>;
  call<M extends BridgeMethod>(method: M, params: BridgeParams<M>, timeoutMs?: number): Promise<BridgeResult<M>>;
  onChange(listener: (available: boolean) => void): () => void;
  /** Something the extension reports by itself, e.g. that the user switched to another tab (side panel only). */
  onEvent(name: BridgeEventName, listener: () => void): () => void;
  dispose(): void;
}

interface BridgeWindow {
  parent: unknown;
  location: { origin: string };
  postMessage(message: unknown, targetOrigin: string): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

export interface BridgeOptions {
  window?: BridgeWindow;
  detectTimeoutMs?: number;
}

let counter = 0;

/**
 * Talks to the Memory-Catch browser extension from the web UI.
 * - Inside the extension's side panel (iframe): messages go to the parent frame.
 * - In a normal tab: messages go through the extension's content script on this page.
 * Without the extension every call rejects with code `unavailable`, so UIs can fall back.
 */
export function createBrowserBridge(opts: BridgeOptions = {}): BrowserBridge {
  const win = (opts.window ?? (globalThis as unknown as { window: BridgeWindow }).window) as BridgeWindow;
  const embedded = win.parent !== win;
  const target = (embedded ? win.parent : win) as BridgeWindow;
  const targetOrigin = embedded ? '*' : win.location.origin;
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const listeners = new Set<(available: boolean) => void>();
  const eventListeners = new Map<string, Set<() => void>>();
  let available = false;
  let version: string | null = null;
  /** Checks that wait for the extension's answer. */
  const waiting = new Set<() => void>();

  const setAvailable = (now: boolean) => {
    if (now === available) return;
    available = now;
    for (const listener of listeners) listener(now);
  };

  const onMessage = (event: MessageEvent) => {
    if (event.source !== target) return;
    const data = event.data as { source?: string; type?: string; id?: string; ok?: boolean; result?: unknown; error?: { code: string; message: string }; version?: string; name?: string };
    if (!data || data.source !== BRIDGE_EXT_SOURCE) return;
    if (data.type === 'hello') {
      version = data.version ?? null;
      setAvailable(true);
      for (const answered of waiting) answered();
      return;
    }
    if (data.type === 'event') {
      for (const listener of eventListeners.get(data.name ?? '') ?? []) listener();
      return;
    }
    if (!data.id) return;
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    clearTimeout(entry.timer);
    if (data.ok) entry.resolve(data.result);
    else entry.reject(new BridgeError(data.error?.code ?? 'failed', data.error?.message ?? '扩展执行失败'));
  };
  win.addEventListener('message', onMessage);

  const check = () =>
    new Promise<boolean>((resolve) => {
      const finish = (found: boolean) => {
        clearTimeout(timer);
        waiting.delete(answered);
        setAvailable(found);
        resolve(found);
      };
      const answered = () => finish(true);
      const timer = setTimeout(() => finish(false), opts.detectTimeoutMs ?? 800);
      waiting.add(answered);
      target.postMessage({ source: BRIDGE_WEB_SOURCE, type: 'ping' }, targetOrigin);
    });
  const first = check();

  return {
    get available() {
      return available;
    },
    get version() {
      return version;
    },
    ready: () => first,
    check,
    call<M extends BridgeMethod>(method: M, params: BridgeParams<M>, timeoutMs = 60_000): Promise<BridgeResult<M>> {
      if (!available) return Promise.reject(new BridgeError('unavailable', '没有检测到 Memory-Catch 浏览器扩展'));
      const id = `b${Date.now().toString(36)}${(++counter).toString(36)}`;
      return new Promise<BridgeResult<M>>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new BridgeError('timeout', '浏览器扩展没有响应'));
        }, timeoutMs);
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
        target.postMessage({ source: BRIDGE_WEB_SOURCE, id, method, params }, targetOrigin);
      });
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onEvent(name, listener) {
      const set = eventListeners.get(name) ?? new Set();
      eventListeners.set(name, set.add(listener));
      return () => set.delete(listener);
    },
    dispose() {
      win.removeEventListener('message', onMessage);
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new BridgeError('disposed', 'bridge disposed'));
      }
      pending.clear();
    },
  };
}
