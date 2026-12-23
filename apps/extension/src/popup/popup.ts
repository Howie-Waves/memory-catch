import { relativeTime, splitTerms } from '@memory-catch/client';
import { isAutoExcluded } from '@memory-catch/contract/rules';
import type { CatchReply, CatchScope, ExtensionMessage, FindReply, FoundPage, KnownReply, PopupStatus, Reply } from '../shared/messages';
import { t } from '../shared/i18n';
import { loadSettings, originOf, saveSettings } from '../shared/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const send = <T>(message: ExtensionMessage) => chrome.runtime.sendMessage(message) as Promise<T>;
const when = (at: string) => relativeTime(at, Date.now(), t.lang);

let windowId: number | undefined;
let status: PopupStatus | null = null;
/** When `status` was asked for: the countdown goes on from there. */
let asOf = 0;
let known: { id: number; at: string } | null = null;
let busy = false;

function applyTexts(): void {
  document.documentElement.lang = t.lang;
  const texts: Record<string, string> = {
    'catch-tab': t.catchTabClose,
    'save-tab': t.catchTab,
    'add-note': t.note,
    'close-after-label': t.closeAfter,
    undo: t.undo,
    'sync-now': t.retrySync,
    resume: t.resume,
    'open-library': t.openLibrary,
    'open-sidepanel': t.openSidePanel,
    'open-settings': t.settings,
    'server-url-label': t.serverUrl,
    'save-settings': t.save,
  };
  for (const [id, text] of Object.entries(texts)) $(id).textContent = text;
  $<HTMLInputElement>('find').placeholder = t.findPlaceholder;
  $('find').setAttribute('aria-label', t.findPlaceholder);
  $<HTMLTextAreaElement>('note').placeholder = t.notePlaceholder;
  $('note').setAttribute('aria-label', t.notePlaceholder);
  $('catch-window').querySelector('.label')!.textContent = t.catchWindow;
  $('catch-idle').querySelector('.label')!.textContent = t.catchIdle;
  $('idle-hours').setAttribute('aria-label', t.catchIdle);
  for (const option of $<HTMLSelectElement>('idle-hours').options) option.textContent = `${t.idleThreshold} ${t.hours(Number(option.value))}`;
  $('pause').setAttribute('aria-label', t.pause);
  $('pause').replaceChildren(...[t.pause, t.pauseHour, t.pauseHours, t.pauseTomorrow].map((text, i) => new Option(text, String(i))));
}

// ---- the page in front of the user -----------------------------------------------------------

function renderPage(): void {
  const page = status?.page ?? null;
  $('page').hidden = !page;
  if (!page) return;
  $('page-host').textContent = page.host;
  $('page-title').textContent = page.title;
  const icon = $<HTMLImageElement>('page-icon');
  icon.hidden = !page.favIconUrl;
  if (page.favIconUrl && icon.src !== page.favIconUrl) icon.src = page.favIconUrl;
  const left = page.secondsLeft === null ? null : Math.ceil(page.secondsLeft - (Date.now() - asOf) / 1000);
  // saved earlier counts as remembered, whatever is done with this visit
  const state = known || page.state === 'remembered' ? 'remembered' : page.state;
  const line = $('page-state');
  line.dataset.state = state;
  line.textContent = known ? t.savedAt(when(known.at)) : state === 'reading' && left !== null ? t.read(Math.max(1, left)) : t.state[state];
}

function renderExclude(): void {
  const page = status?.page;
  // search pages and local addresses are never remembered, that is not the user's choice
  const changeable = Boolean(page) && status?.server === 'online' && !isAutoExcluded(page!.url, []);
  const excluded = page?.state === 'excluded';
  button('exclude').hidden = !changeable;
  if (changeable) button('exclude').textContent = excluded ? t.include : t.exclude(page!.host);
}

// ---- everything else -------------------------------------------------------------------------

function renderNotice(): void {
  const { server, llmConfigured } = status!;
  const [text, action] = server === 'offline' ? [t.offlineHint, null] : server === 'waiting' ? [t.waitingHint, t.allow] : llmConfigured === false ? [t.noModel, t.setUp] : [null, null];
  $('notice').hidden = !text;
  $('notice-text').textContent = text;
  button('notice-action').hidden = !action;
  button('notice-action').textContent = action;
  button('notice-action').onclick = () => void openApp(server === 'waiting' ? '/settings/connections' : '/settings/models');
}

function renderStatus(): void {
  const { server, recording, pausedUntil, rememberedToday } = status!;
  const paused = server === 'online' && recording === 'paused' && pausedUntil;
  const el = $('status');
  el.dataset.state = paused ? 'paused' : server;
  el.textContent =
    server !== 'online'
      ? t[server]
      : paused
        ? t.pausedUntil(new Date(pausedUntil).toLocaleString(t.lang, { weekday: Date.parse(pausedUntil) - Date.now() > 12 * 3_600_000 ? 'short' : undefined, hour: '2-digit', minute: '2-digit' }))
        : recording === 'off'
          ? t.recordingOff
          : t.today(rememberedToday);
  $('pause').hidden = server !== 'online' || recording !== 'on';
  $('resume').hidden = !paused;
}

function render(): void {
  if (!status) return;
  renderNotice();
  renderPage();
  renderExclude();
  renderStatus();
  $('window-count').textContent = t.tabCount(status.windowTabs);
  $('idle-count').textContent = t.tabCount(status.idleTabs);
  for (const id of ['catch-tab', 'save-tab']) button(id).disabled = busy;
  button('catch-window').disabled = busy || status.windowTabs === 0;
  button('catch-idle').disabled = busy || status.idleTabs === 0;
  $<HTMLSelectElement>('idle-hours').value = String(status.idleHours);
  $<HTMLInputElement>('close-after').checked = status.closeAfterCatch;
  $('sync').hidden = status.pendingSync === 0;
  $('sync-text').textContent = t.pendingSync(status.pendingSync);
  $<HTMLInputElement>('find').disabled = status.server !== 'online';
}

async function refresh(): Promise<void> {
  const askedAt = Date.now();
  const before = status;
  status = await send<PopupStatus>({ kind: 'popup.status', windowId });
  asOf = askedAt;
  const { page, server } = status;
  if (page?.url !== before?.page?.url) known = null;
  render();
  // also when it has just been remembered: then there is a saved copy to show
  if (page?.url !== before?.page?.url || page?.state !== before?.page?.state || server !== before?.server) void lookUpPage();
}

/** Whether there is a saved copy of the page in front. */
async function lookUpPage(): Promise<void> {
  const page = status?.page;
  if (!page || status?.server !== 'online') return;
  const reply = await send<KnownReply>({ kind: 'popup.known', url: page.url, title: page.title });
  if (status?.page?.url !== page.url) return; // another page by now
  known = reply.ok ? reply.item : null;
  renderPage();
}

let undoWork: (() => Promise<void>) | null = null;
function showResult(text: string, tone: 'ok' | 'warn' = 'ok', undo: (() => Promise<void>) | null = null): void {
  $('result').hidden = false;
  $('result').dataset.tone = tone;
  $('result-text').textContent = text;
  undoWork = undo;
  button('undo').hidden = !undo;
}

async function catchScope(scope: CatchScope, close: boolean): Promise<void> {
  if (busy) return;
  busy = true;
  render();
  showResult(t.working);
  const note = $<HTMLTextAreaElement>('note');
  const reply = await send<CatchReply>({ kind: 'popup.catch', scope, close, note: note.value.trim() || undefined, windowId });
  busy = false;
  await refresh().catch(() => undefined);
  if (!reply.ok) {
    showResult(reply.error, 'warn');
    return;
  }
  const { captured, closed, skipped, queued, sessionId } = reply.outcome;
  if (!captured) showResult(t.nothing, 'warn');
  else if (queued) showResult(status?.server === 'waiting' ? t.queuedWaiting : t.queued, 'warn');
  else showResult(t.result(captured, closed, skipped.length), 'ok', closed && sessionId !== null ? () => reopen(sessionId) : null);
  if (scope === 'tab' && captured) {
    note.value = '';
    await lookUpPage();
  }
}

async function reopen(sessionId: number): Promise<void> {
  const reply = await send<Reply<{ opened: number }>>({ kind: 'popup.reopen', sessionId, windowId });
  showResult(reply.ok ? t.reopened(reply.opened) : reply.error, reply.ok ? 'ok' : 'warn');
  await refresh().catch(() => undefined);
}

async function setExcluded(host: string, exclude: boolean): Promise<void> {
  const reply = await send<Reply<object>>({ kind: 'popup.exclude', host, exclude });
  await refresh().catch(() => undefined);
  if (reply.ok) showResult(exclude ? t.excluded(host) : t.included(host), 'ok', () => setExcluded(host, !exclude));
  else showResult(reply.error, 'warn');
}

async function pause(choice: number): Promise<void> {
  const until = new Date();
  if (choice === 3) {
    until.setDate(until.getDate() + 1);
    until.setHours(8, 0, 0, 0);
  } else if (choice) until.setHours(until.getHours() + (choice === 1 ? 1 : 3));
  const reply = await send<Reply<object>>({ kind: 'popup.pause', until: choice ? until.toISOString() : null });
  $<HTMLSelectElement>('pause').value = '0';
  await refresh().catch(() => undefined);
  if (!reply.ok) showResult(reply.error, 'warn');
}

/** Shows Memory-Catch, in its own tab when it is open already. */
async function openApp(path = ''): Promise<void> {
  const { serverUrl } = await loadSettings();
  const open = (await chrome.tabs.query({})).find((tab) => originOf(tab.url ?? '') === originOf(serverUrl));
  if (open?.id !== undefined) {
    await chrome.tabs.update(open.id, { active: true, ...(path ? { url: serverUrl + path } : {}) });
    await chrome.windows.update(open.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: serverUrl + (path || '/') });
  }
  window.close();
}

// ---- finding a page ----------------------------------------------------------------------------

let choices: { run: () => Promise<void> }[] = [];
let selected = 0;
let searchedFor = '';
let latest = 0;

function select(index: number): void {
  selected = choices.length ? (index + choices.length) % choices.length : 0;
  $('results')
    .querySelectorAll('button')
    .forEach((row, i) => {
      row.setAttribute('aria-selected', String(i === selected));
      if (i !== selected) return;
      row.scrollIntoView({ block: 'nearest' });
      $('find').setAttribute('aria-activedescendant', row.id);
    });
}

function choice(run: () => Promise<void>, ...content: Node[]): HTMLElement {
  const row = document.createElement('button');
  const index = choices.push({ run }) - 1;
  row.type = 'button';
  row.id = `choice-${index}`;
  row.tabIndex = -1;
  row.setAttribute('role', 'option');
  row.append(...content);
  row.addEventListener('mousemove', () => index !== selected && select(index));
  row.addEventListener('click', () => void run());
  return row;
}

function text(className: string, ...content: (string | Node)[]): HTMLElement {
  const el = document.createElement('span');
  el.className = className;
  el.append(...content);
  return el;
}

function found(page: FoundPage, terms: string[]): HTMLElement {
  const title = splitTerms(page.title, terms).map((part) => {
    if (!part.hit) return part.text;
    const mark = document.createElement('mark');
    mark.textContent = part.text;
    return mark;
  });
  const from = [page.domain, when(page.at), ...(page.itemId === null ? [t.onlyVisited] : [])].join(' · ');
  return choice(
    async () => {
      await send({ kind: 'popup.open', url: page.url, itemId: page.itemId, windowId });
      window.close();
    },
    text('title', ...title),
    text('from', from),
  );
}

function showResults(rows: HTMLElement[] | null): void {
  $('results').hidden = !rows;
  $('main').hidden = Boolean(rows);
  $('find').setAttribute('aria-expanded', String(Boolean(rows)));
  $('results').replaceChildren(...(rows ?? []));
  select(0);
}

async function find(q: string): Promise<void> {
  const mine = ++latest;
  if (!q) {
    choices = [];
    showResults(null);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, 150));
  if (mine !== latest) return;
  const reply = await send<FindReply>({ kind: 'popup.find', q });
  if (mine !== latest) return;
  searchedFor = q;
  choices = [];
  const pages = reply.ok ? reply.pages.map((page) => found(page, reply.terms)) : [];
  const query = `?q=${encodeURIComponent(q)}`;
  showResults([
    ...(pages.length ? pages : [text('nothing', reply.ok ? t.findNothing : reply.error)]),
    choice(() => openApp(`/search${query}`), text('more', t.findAll)),
    choice(() => openApp(`/chat${query}`), text('more', t.findAsk)),
  ]);
}

function onFindKey(event: KeyboardEvent): void {
  if (event.isComposing) return; // Enter that finishes a Chinese word
  const q = $<HTMLInputElement>('find').value.trim();
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    select(selected + (event.key === 'ArrowDown' ? 1 : -1));
  } else if (event.key === 'Enter' && q) {
    event.preventDefault();
    // faster than the search: everything that is found, instead of what was found for something else
    void (q === searchedFor && choices[selected] ? choices[selected].run() : openApp(`/search?q=${encodeURIComponent(q)}`));
  } else if (event.key === 'Escape' && q) {
    event.preventDefault();
    $<HTMLInputElement>('find').value = '';
    void find('');
  }
}

// ---- start ---------------------------------------------------------------------------------------

/** What the user set as keyboard shortcuts, as a hint on the buttons. */
async function showShortcuts(): Promise<void> {
  for (const command of await chrome.commands.getAll()) {
    const id = { 'catch-tab': 'catch-tab', 'catch-window': 'catch-window', 'open-side-panel': 'open-sidepanel' }[command.name ?? ''];
    if (id && command.shortcut) $(id).title = command.shortcut;
  }
}

function toggle(control: string, target: string): void {
  const open = $(target).hidden;
  $(target).hidden = !open;
  $(control).setAttribute('aria-expanded', String(open));
  if (open) $(target).querySelector<HTMLElement>('input, button')?.focus();
}

async function main(): Promise<void> {
  applyTexts();
  windowId = (await chrome.windows.getCurrent()).id;
  const closeAfter = $<HTMLInputElement>('close-after');
  $('find').addEventListener('input', () => void find($<HTMLInputElement>('find').value.trim()));
  $('find').addEventListener('keydown', onFindKey);
  $('page-icon').addEventListener('error', () => ($('page-icon').hidden = true));
  $('catch-tab').addEventListener('click', () => void catchScope('tab', true));
  $('save-tab').addEventListener('click', () => void catchScope('tab', false));
  $('catch-window').addEventListener('click', () => void catchScope('window', closeAfter.checked));
  $('catch-idle').addEventListener('click', () => void catchScope('idle', closeAfter.checked));
  $('add-note').addEventListener('click', () => {
    toggle('add-note', 'note');
    if (!$('note').hidden) $('note').focus();
  });
  $('undo').addEventListener('click', () => void undoWork?.());
  $('sync-now').addEventListener('click', () => void send({ kind: 'popup.flush' }).then(refresh));
  $('pause').addEventListener('change', () => void pause(Number($<HTMLSelectElement>('pause').value)));
  $('resume').addEventListener('click', () => void pause(0));
  $('exclude').addEventListener('click', () => status?.page && void setExcluded(status.page.host, status.page.state !== 'excluded'));
  $('open-library').addEventListener('click', () => void openApp());
  $('open-sidepanel').addEventListener('click', () => {
    if (windowId !== undefined) void chrome.sidePanel.open({ windowId }).then(() => window.close());
  });
  $('idle-hours').addEventListener('change', () => void saveSettings({ idleHours: Number($<HTMLSelectElement>('idle-hours').value) }).then(refresh));
  closeAfter.addEventListener('change', () => void saveSettings({ closeAfterCatch: closeAfter.checked }));
  $('open-settings').addEventListener('click', () => {
    $<HTMLInputElement>('server-url').value = status?.serverUrl ?? '';
    toggle('open-settings', 'settings');
  });
  $('settings').addEventListener('submit', (event) => {
    event.preventDefault();
    void saveSettings({ serverUrl: $<HTMLInputElement>('server-url').value.trim() }).then(refresh);
  });

  void showShortcuts();
  await refresh();
  $('find').focus();
  // the countdown, and what changes meanwhile (the page gets remembered, the service starts …)
  setInterval(() => status?.page?.secondsLeft != null && renderPage(), 1_000);
  setInterval(() => !busy && void refresh().catch(() => undefined), 4_000);
}

void main();
