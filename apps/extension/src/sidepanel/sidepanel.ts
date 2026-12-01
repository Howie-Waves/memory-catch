import { BRIDGE_EXT_SOURCE, BRIDGE_PROTOCOL_VERSION, BRIDGE_WEB_SOURCE } from '@memory-catch/contract/constants';
import { t } from '../shared/i18n';
import { loadSettings, originOf } from '../shared/settings';

/**
 * The side panel hosts the Memory-Catch web UI in an iframe and acts as its
 * bridge to the extension (the iframe itself has no chrome.* access). It only
 * answers messages coming from that iframe, and only to the service's origin.
 */
const iframe = document.getElementById('app') as HTMLIFrameElement;
const offline = document.getElementById('offline') as HTMLElement;

async function isOnline(serverUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${serverUrl}/api/v1/health`, { signal: AbortSignal.timeout(2_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function start(): Promise<void> {
  const { serverUrl } = await loadSettings();
  const serverOrigin = originOf(serverUrl)!;
  const windowId = (await chrome.windows.getCurrent()).id;

  document.getElementById('offline-title')!.textContent = t.sidePanelOffline;
  document.getElementById('offline-hint')!.textContent = t.sidePanelOfflineHint;
  document.getElementById('retry')!.textContent = t.retry;
  document.getElementById('retry')!.onclick = () => void show();

  const post = (message: Record<string, unknown>) => iframe.contentWindow?.postMessage({ source: BRIDGE_EXT_SOURCE, ...message }, serverOrigin);
  const hello = () => post({ type: 'hello', version: chrome.runtime.getManifest().version, protocol: BRIDGE_PROTOCOL_VERSION });

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow || event.origin !== serverOrigin) return;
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
  iframe.addEventListener('load', hello);

  async function show(): Promise<void> {
    const online = await isOnline(serverUrl);
    offline.hidden = online;
    iframe.hidden = !online;
    if (online && !iframe.src) iframe.src = `${serverUrl}/?surface=sidepanel`;
  }
  await show();
}

void start();
