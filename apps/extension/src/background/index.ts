import { createApiClient, type ApiClient } from '@memory-catch/client';
import type { ExtensionMessage } from '../shared/messages';
import { t } from '../shared/i18n';
import { createIdentity } from '../shared/identity';
import { loadSettings, originOf, saveSettings } from '../shared/settings';
import { AutoRemember } from './auto-remember';
import { Badge } from './badge';
import { CaptureEngine } from './capture';
import { CaptureConfigCache, isPaused } from './capture-config';
import { Finder } from './find';
import { HistorySync } from './history-sync';
import { MessageRouter } from './router';
import { checkService, type ServerState } from './service';
import { Wal } from './wal';

const FLUSH_ALARM = 'memory-catch-flush';
const HISTORY_ALARM = 'memory-catch-history';
const TODAY_KEY = 'rememberedToday';

// ---- the service ---------------------------------------------------------------------------

const wal = new Wal(chrome.storage.local);
const identity = createIdentity({ storage: chrome.storage.local, extensionId: chrome.runtime.id });
const clients = new Map<string, ApiClient>();
function apiFor(serverUrl: string): ApiClient {
  const client = clients.get(serverUrl) ?? createApiClient({ baseUrl: serverUrl, headers: identity });
  clients.set(serverUrl, client);
  return client;
}
const api = async () => apiFor((await loadSettings()).serverUrl);

let serverState: ServerState | null = null;
async function checkServer(serverUrl: string) {
  const status = await checkService(apiFor(serverUrl));
  if (status.state !== serverState) {
    serverState = status.state;
    void badge.refresh();
  }
  return status;
}

// ---- what is recorded ----------------------------------------------------------------------

const captureConfig = new CaptureConfigCache({
  storage: chrome.storage.local,
  fetchConfig: async () => (await (await api()).getSettings()).capture,
  onSwitch() {
    void autoRemember.restart();
    void badge.refresh();
  },
});
const badge = new Badge({
  chrome,
  pending: () => wal.count(),
  serverState: () => serverState,
  paused: async () => isPaused(await captureConfig.get(Infinity), Date.now()),
});
const engine = new CaptureEngine({
  chrome,
  wal,
  getSettings: () => loadSettings(),
  apiFor,
  onQueueChange: () => void badge.refresh(),
  onSafe(tabs) {
    void autoRemember.saved(tabs.map((tab) => tab.url ?? ''));
    for (const tab of tabs) if (tab.id !== undefined && tab.id >= 0) void badge.safe(tab.id);
  },
});

const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Pages remembered on their own today, for the popup. */
async function rememberedToday(): Promise<number> {
  const stored = (await chrome.storage.local.get(TODAY_KEY))[TODAY_KEY] as { day: string; n: number } | undefined;
  return stored?.day === localDay() ? stored.n : 0;
}

const autoRemember = new AutoRemember({
  getTab: (tabId) =>
    chrome.tabs.get(tabId).then(
      (tab) => (tab.id === undefined ? undefined : { id: tab.id, url: tab.url ?? '', title: tab.title, incognito: tab.incognito }),
      () => undefined,
    ),
  async remember(tabId) {
    const { captured } = await engine.captureTabs([await chrome.tabs.get(tabId)], { source: 'auto', close: false, sessionKey: `auto-${localDay()}` });
    if (!captured) throw new Error('not recorded');
    await chrome.storage.local.set({ [TODAY_KEY]: { day: localDay(), n: (await rememberedToday()) + captured } });
  },
  config: () => captureConfig.get(),
  storage: chrome.storage.session,
  onKnownPage: (tabId) => void badge.safe(tabId),
});

const historySync = new HistorySync({
  search: (startTime, endTime, maxResults) => chrome.history.search({ text: '', startTime, endTime, maxResults }),
  send: async (entries) => (await api()).syncHistory({ entries }),
  config: () => captureConfig.get(),
  storage: chrome.storage.local,
});
const syncHistory = () => void historySync.sync().catch(() => undefined);

let historyTimer: ReturnType<typeof setTimeout> | undefined;
/** New visits are sent shortly after they happen (batched). */
function syncHistorySoon(): void {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(syncHistory, 20_000);
}

// ---- what the user is looking at -----------------------------------------------------------

chrome.tabs.onActivated.addListener(({ tabId }) => void autoRemember.onFocus(tabId));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  // `url` alone: another page in the same tab without loading a new document (video sites, web apps)
  if ((change.url || change.status === 'complete') && tab.active) void autoRemember.onFocus(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => void autoRemember.onRemoved(tabId));
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    void autoRemember.onBlur();
    return;
  }
  void chrome.tabs.query({ active: true, windowId }).then(async ([tab]) => {
    if (tab?.id !== undefined) await autoRemember.onFocus(tab.id);
  });
});
chrome.history.onVisited.addListener(syncHistorySoon);

// ---- popup, side panel, web app ------------------------------------------------------------

const finder = new Finder({ chrome, apiFor, serverUrl: async () => (await loadSettings()).serverUrl });
const router = new MessageRouter({
  chrome,
  engine,
  wal,
  reading: autoRemember,
  config: captureConfig,
  finder,
  rememberedToday,
  getSettings: () => loadSettings(),
  checkServer,
  apiFor,
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  router.handle(message, sender).then(sendResponse, (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    sendResponse({ ok: false, error: message.kind === 'bridge' ? { code: 'failed', message: text } : text });
  });
  return true; // async response
});

// ---- shortcuts, context menu, address bar --------------------------------------------------

async function catchFromShortcut(scope: 'tab' | 'window'): Promise<void> {
  const settings = await loadSettings();
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const reply = (await router.handle(
    { kind: 'popup.catch', scope, close: settings.closeAfterCatch, windowId: active?.windowId },
    { id: chrome.runtime.id },
  )) as { ok: boolean; outcome?: { captured: number; queued: boolean } };
  if (reply.ok && reply.outcome?.captured) await badge.flash(reply.outcome.queued ? '…' : '✓', reply.outcome.queued ? 'attention' : 'good');
}

chrome.commands.onCommand.addListener((command, tab) => {
  // sidePanel.open must run within the shortcut's user gesture, before any await
  if (command === 'open-side-panel' && tab?.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId });
  if (command === 'catch-tab') void catchFromShortcut('tab');
  if (command === 'catch-window') void catchFromShortcut('window');
});

function createMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'catch-page', title: t.menuCatchPage, contexts: ['page'] });
    chrome.contextMenus.create({ id: 'ask-page', title: t.menuAskPage, contexts: ['page'] });
    chrome.contextMenus.create({ id: 'catch-link', title: t.menuCatchLink, contexts: ['link'] });
    chrome.contextMenus.create({ id: 'find', title: t.menuFind, contexts: ['selection'] });
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const caught = () => badge.flash('✓', 'good');
  if (info.menuItemId === 'ask-page' && tab?.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId });
  if (info.menuItemId === 'catch-page' && tab) void engine.captureTabs([tab], { source: 'context_menu', close: false }).then(caught);
  if (info.menuItemId === 'catch-link' && info.linkUrl) {
    // a link has no loaded page: send it without content, the server downloads it
    const linkTab = { id: -1, windowId: tab?.windowId ?? -1, url: info.linkUrl, title: info.selectionText || info.linkUrl, discarded: true } as chrome.tabs.Tab;
    void engine.captureTabs([linkTab], { source: 'link', close: false }).then(caught);
  }
  if (info.menuItemId === 'find' && info.selectionText) void finder.enter(info.selectionText.slice(0, 300), 'newForegroundTab');
});

chrome.omnibox.onInputChanged.addListener((text, suggest) => void finder.suggest(text).then((suggestions) => suggestions && suggest(suggestions)));
chrome.omnibox.onInputEntered.addListener((text, disposition) => void finder.enter(text, disposition));

// ---- running in the background -------------------------------------------------------------

function keepGoing(): void {
  void chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 1 });
  void chrome.alarms.create(HISTORY_ALARM, { periodInMinutes: 10 });
  void engine.flushPending();
  syncHistory();
}

/** Pages of Memory-Catch that are open already learn about the extension without being reloaded. */
async function greetOpenPages(): Promise<void> {
  const origin = originOf((await loadSettings()).serverUrl);
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id === undefined || originOf(tab.url ?? '') !== origin) continue;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/bridge.js'] }).catch(() => undefined);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  createMenus();
  void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false });
  void loadSettings().then(({ serverUrl }) => checkServer(serverUrl));
  void greetOpenPages();
  keepGoing();
});
chrome.runtime.onStartup.addListener(keepGoing);
chrome.storage.onChanged.addListener(({ settings }, area) => {
  const [before, now] = [settings?.oldValue, settings?.newValue] as ({ serverUrl?: string } | undefined)[];
  if (area === 'local' && now && now.serverUrl !== before?.serverUrl) void greetOpenPages();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FLUSH_ALARM) {
    void engine.flushPending();
    void autoRemember.check(); // in case the worker slept through the reading timer
    void badge.refresh(); // a pause may be over
  }
  if (alarm.name === HISTORY_ALARM) syncHistory();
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
    finder,
    async catchWindow(windowId: number, close = true) {
      const tabs = (await chrome.tabs.query({ windowId })).filter((tab) => !tab.pinned);
      return engine.captureTabs(tabs, { source: 'window', close, openSessionPage: close });
    },
  },
});

void badge.refresh();
