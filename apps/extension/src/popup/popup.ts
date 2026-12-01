import type { CatchReply, CatchScope, ExtensionMessage, PopupStatus } from '../shared/messages';
import { t } from '../shared/i18n';
import { loadSettings, saveSettings } from '../shared/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const send = <T>(message: ExtensionMessage) => chrome.runtime.sendMessage(message) as Promise<T>;

let windowId: number | undefined;
let busy = false;

function applyTexts(): void {
  $('open-library').textContent = t.openLibrary;
  $('catch-tab').textContent = t.catchTab;
  ($('note') as HTMLTextAreaElement).placeholder = t.notePlaceholder;
  $('catch-window').querySelector('.label')!.textContent = t.catchWindow;
  $('catch-idle').querySelector('.label')!.textContent = t.catchIdle;
  $('close-after-label').textContent = t.closeAfter;
  $('sync-now').textContent = t.retrySync;
  $('open-sidepanel').textContent = t.openSidePanel;
  $('server-url-label').textContent = t.serverUrl;
  $('save-settings').textContent = t.save;
  for (const option of Array.from(($('idle-hours') as HTMLSelectElement).options)) {
    option.textContent = `${t.idleThreshold} ${t.hours(Number(option.value))}`;
  }
}

function render(status: PopupStatus): void {
  const statusEl = $('status');
  statusEl.dataset.state = status.serverOnline ? 'online' : 'offline';
  statusEl.textContent = status.serverOnline ? t.online : `${t.offline} · ${t.startHint}`;
  $('stats').textContent = [t.tabsInWindow(status.windowTabs), t.tabsTotal(status.allTabs), t.idleCount(status.idleTabs)].join(' · ');
  $('window-count').textContent = String(status.windowTabs);
  $('idle-count').textContent = String(status.idleTabs);
  ($('catch-idle') as HTMLButtonElement).disabled = busy || status.idleTabs === 0;
  ($('idle-hours') as HTMLSelectElement).value = String(status.idleHours);
  ($('close-after') as HTMLInputElement).checked = status.closeAfterCatch;
  ($('server-url') as HTMLInputElement).value = status.serverUrl;
  $('sync').hidden = status.pendingSync === 0;
  $('sync-text').textContent = t.pendingSync(status.pendingSync);
  const hint = $('model-hint');
  hint.hidden = status.llmConfigured !== false;
  hint.textContent = t.noModel;
}

async function refresh(): Promise<void> {
  render(await send<PopupStatus>({ kind: 'popup.status', windowId }));
}

let lastSessionId: number | null = null;

function showResult(text: string, tone: 'ok' | 'warn', undoSessionId: number | null = null): void {
  const el = $('result');
  el.hidden = false;
  el.dataset.tone = tone;
  $('result-text').textContent = text;
  lastSessionId = undoSessionId;
  const undo = $('undo');
  undo.textContent = t.undo;
  undo.hidden = undoSessionId === null;
}

async function catchScope(scope: CatchScope): Promise<void> {
  if (busy) return;
  busy = true;
  for (const id of ['catch-tab', 'catch-window', 'catch-idle']) ($(id) as HTMLButtonElement).disabled = true;
  showResult(t.working, 'ok');
  const reply = await send<CatchReply>({
    kind: 'popup.catch',
    scope,
    close: ($('close-after') as HTMLInputElement).checked,
    note: ($('note') as HTMLTextAreaElement).value.trim() || undefined,
    windowId,
  });
  busy = false;
  for (const id of ['catch-tab', 'catch-window', 'catch-idle']) ($(id) as HTMLButtonElement).disabled = false;
  if (!reply.ok) {
    showResult(reply.error, 'warn');
  } else if (reply.outcome.captured === 0) {
    showResult(t.nothing, 'warn');
  } else if (reply.outcome.queued) {
    showResult(t.queued, 'warn');
  } else {
    showResult(
      t.result(reply.outcome.captured, reply.outcome.closed, reply.outcome.skipped.length),
      'ok',
      reply.outcome.closed > 0 ? reply.outcome.sessionId : null,
    );
    ($('note') as HTMLTextAreaElement).value = '';
  }
  await refresh().catch(() => undefined);
}

async function openLibrary(): Promise<void> {
  const { serverUrl } = await loadSettings();
  const existing = (await chrome.tabs.query({})).find((tab) => tab.url?.startsWith(serverUrl) && !tab.url.includes('surface=sidepanel'));
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: serverUrl });
  }
  window.close();
}

async function main(): Promise<void> {
  applyTexts();
  windowId = (await chrome.windows.getCurrent()).id;
  $('catch-tab').addEventListener('click', () => void catchScope('tab'));
  $('catch-window').addEventListener('click', () => void catchScope('window'));
  $('catch-idle').addEventListener('click', () => void catchScope('idle'));
  $('open-library').addEventListener('click', () => void openLibrary());
  $('open-sidepanel').addEventListener('click', () => {
    if (windowId !== undefined) void chrome.sidePanel.open({ windowId }).then(() => window.close());
  });
  $('sync-now').addEventListener('click', () => void send({ kind: 'popup.flush' }).then(refresh));
  $('undo').addEventListener('click', async () => {
    if (lastSessionId === null) return;
    const reply = await send<{ ok: boolean; opened?: number; error?: string }>({ kind: 'popup.reopen', sessionId: lastSessionId, windowId });
    showResult(reply.ok ? t.reopened(reply.opened ?? 0) : (reply.error ?? ''), reply.ok ? 'ok' : 'warn');
    await refresh().catch(() => undefined);
  });
  $('idle-hours').addEventListener('change', (event) => {
    void saveSettings({ idleHours: Number((event.target as HTMLSelectElement).value) }).then(refresh);
  });
  $('close-after').addEventListener('change', (event) => {
    void saveSettings({ closeAfterCatch: (event.target as HTMLInputElement).checked });
  });
  $('save-settings').addEventListener('click', () => {
    const value = ($('server-url') as HTMLInputElement).value.trim();
    if (value) void saveSettings({ serverUrl: value }).then(refresh);
  });
  await refresh();
}

void main();
