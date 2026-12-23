import { BRIDGE_EXT_SOURCE, BRIDGE_PROTOCOL_VERSION, BRIDGE_WEB_SOURCE } from '@memory-catch/contract/constants';
import type { PanelStatus } from '../shared/messages';
import { t } from '../shared/i18n';
import { originOf } from '../shared/settings';

/**
 * The side panel hosts the Memory-Catch web UI in an iframe and acts as its
 * bridge to the extension (the iframe itself has no chrome.* access). It only
 * answers messages coming from that iframe, and only to the service's origin.
 */
const $ = (id: string) => document.getElementById(id)!;
const app = $('app') as HTMLIFrameElement;
const RETRY_MS = 3_000;

let serverOrigin = '';
const post = (message: Record<string, unknown>) => {
  if (serverOrigin && !app.hidden) app.contentWindow?.postMessage({ source: BRIDGE_EXT_SOURCE, ...message }, serverOrigin);
};
const hello = () => post({ type: 'hello', version: chrome.runtime.getManifest().version, protocol: BRIDGE_PROTOCOL_VERSION });

/** Shows Memory-Catch once the service answers; until then says what is missing and keeps looking. */
async function show(): Promise<void> {
  // asked by the background: only it introduces this extension to the service
  const { server, serverUrl } = (await chrome.runtime.sendMessage({ kind: 'panel.status' })) as PanelStatus;
  const online = server === 'online';
  $('notice').hidden = online;
  app.hidden = !online;
  if (online) {
    serverOrigin = originOf(serverUrl)!;
    app.src = `${serverUrl}/?surface=sidepanel`;
    return;
  }
  const waiting = server === 'waiting';
  $('notice-title').textContent = waiting ? t.sidePanelWaiting : t.sidePanelOffline;
  $('notice-text').textContent = waiting ? t.waitingHint : t.sidePanelOfflineHint;
  $('notice-command').hidden = waiting;
  $('notice-action').textContent = waiting ? t.allow : t.retry;
  $('notice-action').onclick = () => void (waiting ? chrome.tabs.create({ url: `${serverUrl}/settings/connections` }) : show());
  clearTimeout(retry);
  retry = setTimeout(() => void show(), RETRY_MS);
}
let retry: ReturnType<typeof setTimeout> | undefined;

async function start(): Promise<void> {
  document.documentElement.lang = t.lang;
  const windowId = (await chrome.windows.getCurrent()).id;

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== app.contentWindow || event.origin !== serverOrigin) return;
    const data = event.data as { source?: string; type?: string; id?: string; method?: string; params?: unknown };
    if (!data || data.source !== BRIDGE_WEB_SOURCE) return;
    if (data.type === 'ping') {
      hello();
      return;
    }
    if (!data.id || !data.method) return;
    chrome.runtime.sendMessage({ kind: 'bridge', method: data.method, params: data.params, windowId }).then(
      (reply: Record<string, unknown>) => post({ id: data.id, ...reply }),
      (error: unknown) => post({ id: data.id, ok: false, error: { code: 'extension_error', message: String(error) } }),
    );
  });
  app.addEventListener('load', hello);

  // the page next to the panel is another one now
  const changed = () => post({ type: 'event', name: 'activeTabChanged' });
  chrome.tabs.onActivated.addListener((info) => info.windowId === windowId && changed());
  chrome.tabs.onUpdated.addListener((_, change, tab) => {
    if (tab.active && tab.windowId === windowId && (change.url || change.title || change.status === 'complete')) changed();
  });

  await show();
}

void start();
