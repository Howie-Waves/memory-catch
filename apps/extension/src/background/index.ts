import { createApiClient } from '@memory-catch/client';
import type { Health } from '@memory-catch/contract';
import type { ExtensionMessage } from '../shared/messages';
import { t } from '../shared/i18n';
import { loadSettings, saveSettings } from '../shared/settings';
import { CaptureEngine } from './capture';
import { MessageRouter } from './router';
import { Wal } from './wal';

const FLUSH_ALARM = 'memory-catch-flush';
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
  void refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  void chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 1 });
  void engine.flushPending();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FLUSH_ALARM) void engine.flushPending();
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
    async catchWindow(windowId: number, close = true) {
      const tabs = (await chrome.tabs.query({ windowId })).filter((tab) => !tab.pinned);
      return engine.captureTabs(tabs, { source: 'window', close, openSessionPage: close });
    },
  },
});

void refreshBadge();
