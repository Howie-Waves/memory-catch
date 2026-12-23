import { BRIDGE_PROTOCOL_VERSION, BridgeMethods, type BridgeMethod, type GetActiveTabResult, type GetInfoResult } from '@memory-catch/contract';
import { normalizeDomain } from '@memory-catch/contract/rules';
import type { ApiClient } from '@memory-catch/client';
import type { BridgeReply, CatchReply, CatchScope, ExtensionMessage, FindReply, KnownReply, PanelStatus, PopupPage, PopupStatus, Reply } from '../shared/messages';
import { t } from '../shared/i18n';
import { originOf, type ExtensionSettings } from '../shared/settings';
import type { AutoRemember } from './auto-remember';
import type { CaptureEngine } from './capture';
import { isPaused, type CaptureConfigCache } from './capture-config';
import type { Finder } from './find';
import type { ServerStatus } from './service';
import { isCapturableTab, isIdleTab, isSelfUrl, openUrls, tabUrl, toOpenTab } from './tabs';
import type { Wal } from './wal';

export interface RouterDeps {
  chrome: typeof chrome;
  engine: CaptureEngine;
  wal: Wal;
  reading: Pick<AutoRemember, 'watch'>;
  config: Pick<CaptureConfigCache, 'get' | 'put'>;
  finder: Pick<Finder, 'find' | 'open'>;
  rememberedToday: () => Promise<number>;
  getSettings: () => Promise<ExtensionSettings>;
  checkServer: (serverUrl: string) => Promise<ServerStatus>;
  apiFor: (serverUrl: string) => Pick<ApiClient, 'getSession' | 'pageContext' | 'getSettings' | 'updateSettings'>;
  now?: () => number;
}

/** Settings shown to the user may be this old. */
const FRESH_MS = 3_000;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Handles messages from the popup, the side panel host and the bridge content
 * script. Bridge calls are only accepted from Memory-Catch's own pages, the rest only from the extension's.
 */
export class MessageRouter {
  constructor(private readonly deps: RouterDeps) {}

  async handle(message: ExtensionMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
    if (message.kind !== 'bridge' && !this.fromExtensionPage(sender)) return { ok: false, error: 'forbidden' };
    switch (message.kind) {
      case 'bridge':
        return this.bridge(message, sender);
      case 'panel.status':
        return this.panelStatus();
      case 'popup.catch':
        return this.popupCatch(message.scope, message.close, message.note, message.windowId);
      case 'popup.status':
        return this.status(message.windowId);
      case 'popup.flush':
        return this.deps.engine.flushPending();
      case 'popup.reopen':
        return this.reply(() => this.reopen(message.sessionId, message.windowId));
      case 'popup.find':
        return this.reply(() => this.deps.finder.find(message.q, 7)) satisfies Promise<FindReply>;
      case 'popup.open':
        return this.reply(async () => {
          await this.deps.finder.open(message, { windowId: message.windowId });
          return {};
        });
      case 'popup.known':
        return this.reply(() => this.known(message.url, message.title)) satisfies Promise<KnownReply>;
      case 'popup.pause':
        return this.reply(() => this.changeSettings(() => ({ pausedUntil: message.until })));
      case 'popup.exclude':
        return this.reply(async () => this.exclude(message.host, message.exclude));
    }
  }

  private async reply<T extends object>(work: () => Promise<T>): Promise<Reply<T>> {
    try {
      return { ok: true, ...(await work()) };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  }

  /** The popup, the side panel, or the background itself (which has no address). */
  private fromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
    const { id } = this.deps.chrome.runtime;
    return sender.id === id && (sender.url === undefined ? !sender.tab : sender.url.startsWith(`chrome-extension://${id}/`));
  }

  private async fromTrustedPage(sender: chrome.runtime.MessageSender): Promise<boolean> {
    // our own extension pages (side panel host) …
    if (this.fromExtensionPage(sender)) return true;
    // … or the content script running on the Memory-Catch web app
    const { serverUrl } = await this.deps.getSettings();
    return sender.id === this.deps.chrome.runtime.id && Boolean(sender.url && originOf(sender.url) === originOf(serverUrl));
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
      return { ok: false, error: { code: 'failed', message: messageOf(error) } };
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
      case 'getActiveTab': {
        const tab = await this.activeTab(windowId);
        if (!tab || tab.incognito || !isCapturableTab(tab, settings.serverUrl)) return { tab: null, state: 'unsupported', secondsLeft: null } satisfies GetActiveTabResult;
        return { tab: await toOpenTab(chromeApi, tab), ...(await this.watch(tab)) } satisfies GetActiveTabResult;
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

  private async activeTab(windowId: number | undefined): Promise<chrome.tabs.Tab | undefined> {
    const [active] = await this.deps.chrome.tabs.query(windowId !== undefined ? { active: true, windowId } : { active: true, lastFocusedWindow: true });
    return active;
  }

  private async watch(tab: chrome.tabs.Tab) {
    await this.deps.config.get(FRESH_MS); // the settings may just have been changed in Memory-Catch
    return this.deps.reading.watch({ id: tab.id!, url: tabUrl(tab), incognito: tab.incognito });
  }

  private async tabsFor(scope: CatchScope, windowId: number | undefined): Promise<chrome.tabs.Tab[]> {
    const chromeApi = this.deps.chrome;
    const settings = await this.deps.getSettings();
    if (scope === 'tab') {
      const active = await this.activeTab(windowId);
      return active ? [active] : [];
    }
    if (scope === 'window') {
      const tabs = await chromeApi.tabs.query(windowId !== undefined ? { windowId } : { lastFocusedWindow: true });
      return tabs.filter((tab) => !tab.pinned);
    }
    const all = await chromeApi.tabs.query({});
    return all.filter((tab) => isCapturableTab(tab, settings.serverUrl) && isIdleTab(tab, this.now(), settings.idleHours));
  }

  private popupCatch(scope: CatchScope, close: boolean, note: string | undefined, windowId: number | undefined): Promise<CatchReply> {
    return this.reply(async () => {
      const tabs = await this.tabsFor(scope, windowId);
      const outcome = await this.deps.engine.captureTabs(tabs, {
        source: scope === 'tab' ? 'tab' : scope,
        close,
        note: scope === 'tab' ? note : undefined,
        openSessionPage: scope === 'window',
      });
      return { outcome };
    });
  }

  /** "Undo" for a capture: reopens the tabs of a session (the saved copies stay in the library). */
  private async reopen(sessionId: number, windowId: number | undefined): Promise<{ opened: number }> {
    const { serverUrl } = await this.deps.getSettings();
    const session = await this.deps.apiFor(serverUrl).getSession(sessionId);
    return { opened: await openUrls(this.deps.chrome, session.items.map((i) => i.url), { windowId, groupTitle: session.name ?? undefined }) };
  }

  private async known(url: string, title: string): Promise<{ item: { id: number; at: string } | null }> {
    const { serverUrl } = await this.deps.getSettings();
    const { item } = await this.deps.apiFor(serverUrl).pageContext({ url, title: title.slice(0, 1000), limit: 1 });
    return { item: item && { id: item.id, at: item.lastCapturedAt } };
  }

  private exclude(host: string, exclude: boolean): Promise<object> {
    const site = normalizeDomain(host);
    if (!site) throw new Error(t.failed);
    return this.changeSettings(({ excludedDomains }) => ({
      excludedDomains: exclude ? [...new Set([...excludedDomains, site])] : excludedDomains.filter((domain) => normalizeDomain(domain) !== site),
    }));
  }

  /** Recording is set up in one place, the service: the extension only follows. */
  private async changeSettings(change: (current: { excludedDomains: string[] }) => { excludedDomains?: string[]; pausedUntil?: string | null }): Promise<object> {
    const api = this.deps.apiFor((await this.deps.getSettings()).serverUrl);
    const { capture } = await api.updateSettings({ capture: change((await api.getSettings()).capture) });
    await this.deps.config.put(capture);
    return {};
  }

  private async panelStatus(): Promise<PanelStatus> {
    const { serverUrl } = await this.deps.getSettings();
    return { server: (await this.deps.checkServer(serverUrl)).state, serverUrl };
  }

  private async status(windowId: number | undefined): Promise<PopupStatus> {
    const settings = await this.deps.getSettings();
    const [all, server, pendingSync, active, config, rememberedToday] = await Promise.all([
      this.deps.chrome.tabs.query({}),
      this.deps.checkServer(settings.serverUrl),
      this.deps.wal.count(),
      this.activeTab(windowId),
      this.deps.config.get(FRESH_MS),
      this.deps.rememberedToday(),
    ]);
    const capturable = all.filter((tab) => isCapturableTab(tab, settings.serverUrl));
    const paused = isPaused(config, this.now());
    return {
      server: server.state,
      serverUrl: settings.serverUrl,
      windowTabs: windowId === undefined ? 0 : capturable.filter((tab) => tab.windowId === windowId && !tab.pinned).length,
      idleTabs: capturable.filter((tab) => isIdleTab(tab, this.now(), settings.idleHours)).length,
      idleHours: settings.idleHours,
      closeAfterCatch: settings.closeAfterCatch,
      pendingSync,
      llmConfigured: server.llmConfigured,
      rememberedToday,
      recording: paused ? 'paused' : config.autoRemember ? 'on' : 'off',
      pausedUntil: paused ? config.pausedUntil : null,
      page: active ? await this.page(active, settings.serverUrl) : null,
    };
  }

  private async page(tab: chrome.tabs.Tab, serverUrl: string): Promise<PopupPage | null> {
    const url = tabUrl(tab);
    if (!isCapturableTab(tab, serverUrl) || isSelfUrl(url, serverUrl)) return null;
    return {
      title: tab.title || url,
      url,
      host: new URL(url).hostname.replace(/^www\./, ''),
      ...(tab.favIconUrl ? { favIconUrl: tab.favIconUrl } : {}),
      ...(await this.watch(tab)),
    };
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
