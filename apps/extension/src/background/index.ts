import { createApiClient } from '@memory-catch/client';
import type { Health } from '@memory-catch/contract';
import type { ExtensionMessage } from '../shared/messages';
import { t } from '../shared/i18n';
import { loadSettings, saveSettings } from '../shared/settings';
import { CaptureEngine } from './capture';
import { MessageRouter } from './router';
import { Wal } from './wal';
import { AutoRemember } from './auto-remember';
import { CaptureConfigCache, type CaptureConfig } from './capture-config';
import { HistorySync } from './history-sync';

const FLUSH_ALARM = 'memory-catch-flush';
const HISTORY_ALARM = 'memory-catch-history';
const wal = new Wal(chrome.storage.local);

async function refreshBadge(): Promise<void> {
  const pending = await wal.count();
  await chrome.action.setBadgeBackgroundColor({ color: '#D97706' });
  await chrome.action.setBadgeText({ text: pending ? String(pending) : '' });
  await chrome.action.setTitle({ title: pending ? `Memory-Catch · ${t.pendingSync(pending)}` : 'Memory-Catch' });
}

async function checkServer(serverUrl: string): Promise<{ online: boolean; llmConfigured: boolean | null }> {
  try {
    const response = await fetch(`${serverUrl}/api/v1/health`, { signal: AbortSignal.timeout(1_500) });
    if (!response.ok) return { online: false, llmConfigured: null };
    const health = (await response.json()) as Health;
    return { online: health.ok === true, llmConfigured: health.llm.configured };
  } catch {
    return { online: false, llmConfigured: null };
  }
}

const engine = new CaptureEngine({
  chrome,
  wal,
  getSettings: () => loadSettings(),
  apiFor: (serverUrl) => createApiClient({ baseUrl: serverUrl }),
  onQueueChange: () => void refreshBadge(),
});
const router = new MessageRouter({
  chrome,
  engine,
  wal,
  getSettings: () => loadSettings(),
  checkServer,
  apiFor: (serverUrl) => createApiClient({ baseUrl: serverUrl }),
});

// ---- remembering what the user reads, and the browser history ------------------------------

const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const captureConfig = new CaptureConfigCache({
  storage: chrome.storage.local,
  async fetchConfig() {
    const { serverUrl } = await loadSettings();
    const response = await fetch(`${serverUrl}/api/v1/settings`, { signal: AbortSignal.timeout(3_000) });
    if (!response.ok) return null;
    return ((await response.json()) as { capture?: CaptureConfig }).capture ?? null;
  },
});

/** Pages remembered today, for the popup. */
async function countRemembered(n: number): Promise<void> {
  const key = `remembered:${localDay()}`;
  const current = ((await chrome.storage.local.get(key))[key] as number | undefined) ?? 0;
  await chrome.storage.local.set({ [key]: current + n });
}

const autoRemember = new AutoRemember({
  getTab: (tabId) =>
    chrome.tabs.get(tabId).then(
      (tab) => (tab.id === undefined ? undefined : { id: tab.id, url: tab.url ?? '', title: tab.title, incognito: tab.incognito }),
      () => undefined,
    ),
  async remember(tabId) {
    const tab = await chrome.tabs.get(tabId);
    const outcome = await engine.captureTabs([tab], { source: 'auto', close: false, sessionKey: `auto-${localDay()}` });
    if (outcome.captured) await countRemembered(outcome.captured);
  },
  config: () => captureConfig.get(),
});

const historySync = new HistorySync({
  search: (startTime, maxResults) => chrome.history.search({ text: '', startTime, maxResults }),
  async send(entries) {
    const { serverUrl } = await loadSettings();
    await createApiClient({ baseUrl: serverUrl }).syncHistory({ entries });
  },
  config: () => captureConfig.get(),
  storage: chrome.storage.local,
});

let historyTimer: ReturnType<typeof setTimeout> | undefined;
/** New visits are sent shortly after they happen (batched). */
function syncHistorySoon(): void {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(() => void historySync.sync().catch(() => undefined), 20_000);
}

chrome.tabs.onActivated.addListener(({ tabId }) => void autoRemember.onFocus(tabId));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === 'complete' && tab.active) void autoRemember.onFocus(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => autoRemember.onRemoved(tabId));
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    void autoRemember.onBlur();
    return;
  }
  void chrome.tabs.query({ active: true, windowId }).then(async ([tab]) => {
    if (tab?.id !== undefined) await autoRemember.onFocus(tab.id);
  });
});
chrome.history.onVisited.addListener(() => syncHistorySoon());

async function flashBadge(text: string, color: string): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
  setTimeout(() => void refreshBadge(), 2_500);
}

async function catchFromShortcut(scope: 'tab' | 'window'): Promise<void> {
  const settings = await loadSettings();
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const reply = (await router.handle(
    { kind: 'popup.catch', scope, close: settings.closeAfterCatch, windowId: active?.windowId },
    { id: chrome.runtime.id },
  )) as { ok: boolean; outcome?: { captured: number; queued: boolean } };
  if (reply.ok && reply.outcome?.captured) await flashBadge(reply.outcome.queued ? '…' : '✓', reply.outcome.queued ? '#D97706' : '#16A34A');
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'catch-page', title: t.menuCatchPage, contexts: ['page'] });
    chrome.contextMenus.create({ id: 'catch-link', title: t.menuCatchLink, contexts: ['link'] });
  });
  void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false });
  void chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 1 });
  void chrome.alarms.create(HISTORY_ALARM, { periodInMinutes: 10 });
  void refreshBadge();
  void historySync.sync().catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  void chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 1 });
  void chrome.alarms.create(HISTORY_ALARM, { periodInMinutes: 10 });
  void engine.flushPending();
  void historySync.sync().catch(() => undefined);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FLUSH_ALARM) {
    void engine.flushPending();
    void autoRemember.check(); // in case the worker slept through the reading timer
  }
  if (alarm.name === HISTORY_ALARM) void historySync.sync().catch(() => undefined);
});

chrome.commands.onCommand.addListener((command, tab) => {
  // sidePanel.open must run within the shortcut's user gesture, before any await
  if (command === 'open-side-panel' && tab?.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId });
  if (command === 'catch-tab') void catchFromShortcut('tab');
  if (command === 'catch-window') void catchFromShortcut('window');
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'catch-page' && tab) {
    void engine.captureTabs([tab], { source: 'context_menu', close: false }).then(() => flashBadge('✓', '#16A34A'));
  }
  if (info.menuItemId === 'catch-link' && info.linkUrl) {
    // a link has no loaded page: send it without content, the server downloads it
    const linkTab = { id: -1, windowId: tab?.windowId ?? -1, url: info.linkUrl, title: info.selectionText || info.linkUrl, discarded: true } as chrome.tabs.Tab;
    void engine.captureTabs([linkTab], { source: 'link', close: false }).then(() => flashBadge('✓', '#16A34A'));
  }
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  router.handle(message, sender).then(sendResponse, (error: unknown) =>
    sendResponse({ ok: false, error: { code: 'failed', message: error instanceof Error ? error.message : String(error) } }),
  );
  return true; // async response
});

/** Hooks for end-to-end tests and power users (DevTools console of the service worker). */
Object.assign(globalThis, {
  memoryCatch: {
    engine,
    router,
    wal,
    saveSettings,
    loadSettings,
    autoRemember,
    historySync,
    captureConfig,
    async catchWindow(windowId: number, close = true) {
      const tabs = (await chrome.tabs.query({ windowId })).filter((tab) => !tab.pinned);
      return engine.captureTabs(tabs, { source: 'window', close, openSessionPage: close });
    },
  },
});

void refreshBadge();
