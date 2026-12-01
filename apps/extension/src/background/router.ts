import { BRIDGE_PROTOCOL_VERSION, BridgeMethods, type BridgeMethod, type GetInfoResult } from '@memory-catch/contract';
import type { BridgeReply, CatchReply, CatchScope, ExtensionMessage, PopupStatus } from '../shared/messages';
import { originOf, type ExtensionSettings } from '../shared/settings';
import type { ApiClient } from '@memory-catch/client';
import type { CaptureEngine } from './capture';
import { isCapturableTab, isIdleTab, openUrls, toOpenTab } from './tabs';
import type { Wal } from './wal';

export interface RouterDeps {
  chrome: typeof chrome;
  engine: CaptureEngine;
  wal: Wal;
  getSettings: () => Promise<ExtensionSettings>;
  checkServer: (serverUrl: string) => Promise<{ online: boolean; llmConfigured: boolean | null }>;
  apiFor: (serverUrl: string) => Pick<ApiClient, 'getSession'>;
  now?: () => number;
}

/**
 * Handles messages from the popup, the side panel host and the bridge content
 * script. Bridge calls are only accepted from Memory-Catch's own pages.
 */
export class MessageRouter {
  constructor(private readonly deps: RouterDeps) {}

  async handle(message: ExtensionMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
    switch (message.kind) {
      case 'bridge':
        return this.bridge(message, sender);
      case 'popup.catch':
        return this.popupCatch(message.scope, message.close, message.note, message.windowId);
      case 'popup.status':
        return this.status(message.windowId);
      case 'popup.flush':
        return this.deps.engine.flushPending();
      case 'popup.reopen':
        return this.reopen(message.sessionId, message.windowId);
    }
  }

  private async fromTrustedPage(sender: chrome.runtime.MessageSender): Promise<boolean> {
    const { serverUrl } = await this.deps.getSettings();
    if (sender.id !== this.deps.chrome.runtime.id) return false;
    // our own extension pages (side panel host) …
    if (sender.url?.startsWith(`chrome-extension://${this.deps.chrome.runtime.id}/`)) return true;
    // … or the content script running on the Memory-Catch web app
    return Boolean(sender.url && originOf(sender.url) === originOf(serverUrl));
  }

  private async bridge(message: Extract<ExtensionMessage, { kind: 'bridge' }>, sender: chrome.runtime.MessageSender): Promise<BridgeReply> {
    if (!(await this.fromTrustedPage(sender))) {
      return { ok: false, error: { code: 'forbidden', message: '只有 Memory-Catch 页面可以调用浏览器扩展' } };
    }
    const spec = BridgeMethods[message.method as BridgeMethod];
    if (!spec) return { ok: false, error: { code: 'unknown_method', message: `未知方法 ${message.method}` } };
    const parsed = spec.params.safeParse(message.params ?? {});
    if (!parsed.success) return { ok: false, error: { code: 'bad_params', message: parsed.error.message } };
    const windowId = message.windowId ?? sender.tab?.windowId;
    try {
      return { ok: true, result: await this.run(message.method, parsed.data, windowId) };
    } catch (error) {
      return { ok: false, error: { code: 'failed', message: error instanceof Error ? error.message : String(error) } };
    }
  }

  private async run(method: BridgeMethod, params: any, windowId: number | undefined): Promise<unknown> {
    const chromeApi = this.deps.chrome;
    const settings = await this.deps.getSettings();
    switch (method) {
      case 'getInfo':
        return {
          version: chromeApi.runtime.getManifest().version,
          protocol: BRIDGE_PROTOCOL_VERSION,
          serverUrl: settings.serverUrl,
          queue: { pending: await this.deps.wal.count() },
        } satisfies GetInfoResult;
      case 'getOpenTabs': {
        const tabs = await chromeApi.tabs.query(params.scope === 'all' || windowId === undefined ? {} : { windowId });
        const open = await Promise.all(tabs.filter((tab) => isCapturableTab(tab, settings.serverUrl)).map((tab) => toOpenTab(chromeApi, tab)));
        return { windowId: windowId ?? null, tabs: open };
      }
      case 'catchTabs': {
        const tabs = (await Promise.all((params.tabIds as number[]).map((id) => chromeApi.tabs.get(id).catch(() => null)))).filter(
          (tab): tab is chrome.tabs.Tab => tab !== null,
        );
        return this.deps.engine.captureTabs(tabs, { source: params.source, close: params.close, sessionName: params.sessionName });
      }
      case 'openUrls':
        return { opened: await openUrls(chromeApi, params.urls, { windowId, newWindow: params.newWindow, groupTitle: params.groupTitle }) };
    }
  }

  private async tabsFor(scope: CatchScope, windowId: number | undefined): Promise<chrome.tabs.Tab[]> {
    const chromeApi = this.deps.chrome;
    const settings = await this.deps.getSettings();
    if (scope === 'tab') {
      const [active] = await chromeApi.tabs.query(windowId !== undefined ? { active: true, windowId } : { active: true, lastFocusedWindow: true });
      return active ? [active] : [];
    }
    if (scope === 'window') {
      const tabs = await chromeApi.tabs.query(windowId !== undefined ? { windowId } : { lastFocusedWindow: true });
      return tabs.filter((tab) => !tab.pinned);
    }
    const now = this.deps.now?.() ?? Date.now();
    const all = await chromeApi.tabs.query({});
    return all.filter((tab) => isCapturableTab(tab, settings.serverUrl) && isIdleTab(tab, now, settings.idleHours));
  }

  private async popupCatch(scope: CatchScope, close: boolean, note: string | undefined, windowId: number | undefined): Promise<CatchReply> {
    try {
      const tabs = await this.tabsFor(scope, windowId);
      const outcome = await this.deps.engine.captureTabs(tabs, {
        source: scope === 'tab' ? 'tab' : scope,
        close,
        note: scope === 'tab' ? note : undefined,
        openSessionPage: scope === 'window',
      });
      return { ok: true, outcome };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** "Undo" for a capture: reopens the tabs of a session (the saved copies stay in the library). */
  private async reopen(sessionId: number, windowId: number | undefined): Promise<{ ok: true; opened: number } | { ok: false; error: string }> {
    try {
      const { serverUrl } = await this.deps.getSettings();
      const session = await this.deps.apiFor(serverUrl).getSession(sessionId);
      const opened = await openUrls(this.deps.chrome, session.items.map((i) => i.url), { windowId, groupTitle: session.name ?? undefined });
      return { ok: true, opened };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async status(windowId: number | undefined): Promise<PopupStatus> {
    const chromeApi = this.deps.chrome;
    const settings = await this.deps.getSettings();
    const now = this.deps.now?.() ?? Date.now();
    const [all, server, pendingSync] = await Promise.all([
      chromeApi.tabs.query({}),
      this.deps.checkServer(settings.serverUrl),
      this.deps.wal.count(),
    ]);
    const capturable = all.filter((tab) => isCapturableTab(tab, settings.serverUrl));
    return {
      serverOnline: server.online,
      serverUrl: settings.serverUrl,
      windowTabs: windowId === undefined ? 0 : all.filter((tab) => tab.windowId === windowId && !tab.pinned).length,
      allTabs: all.length,
      idleTabs: capturable.filter((tab) => isIdleTab(tab, now, settings.idleHours)).length,
      idleHours: settings.idleHours,
      closeAfterCatch: settings.closeAfterCatch,
      pendingSync,
      llmConfigured: server.llmConfigured,
    };
  }
}
