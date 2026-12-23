import { BRIDGE_EXT_SOURCE, BRIDGE_PROTOCOL_VERSION, BRIDGE_WEB_SOURCE } from '@memory-catch/contract/constants';
import { loadSettings, originOf } from '../shared/settings';

/**
 * Runs on localhost pages but only activates on the Memory-Catch web app
 * (origin = configured service URL). Relays window.postMessage requests from
 * the app to the background service worker and posts the replies back.
 */
async function main(): Promise<void> {
  const settings = await loadSettings();
  if (location.origin !== originOf(settings.serverUrl)) return;

  // The extension puts this script into pages that were open before it was installed or updated, so an older
  // copy may be here already. Only the newest answers: a request must not be carried out twice.
  const world = globalThis as { __memoryCatchBridge?: symbol };
  const mine = Symbol('bridge');
  world.__memoryCatchBridge = mine;
  const retired = () => world.__memoryCatchBridge !== mine || !chrome.runtime?.id;

  const reply = (message: Record<string, unknown>) => window.postMessage({ source: BRIDGE_EXT_SOURCE, ...message }, location.origin);
  const hello = () => reply({ type: 'hello', version: chrome.runtime.getManifest().version, protocol: BRIDGE_PROTOCOL_VERSION });

  function onMessage(event: MessageEvent): void {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data as { source?: string; type?: string; id?: string; method?: string; params?: unknown };
    if (!data || data.source !== BRIDGE_WEB_SOURCE) return;
    if (retired()) {
      window.removeEventListener('message', onMessage);
      return;
    }
    if (data.type === 'ping') {
      hello();
      return;
    }
    if (!data.id || !data.method) return;
    chrome.runtime
      .sendMessage({ kind: 'bridge', method: data.method, params: data.params })
      .then(
        (result: Record<string, unknown>) => reply({ id: data.id, ...result }),
        (error: unknown) =>
          reply({ id: data.id, ok: false, error: { code: 'extension_error', message: error instanceof Error ? error.message : String(error) } }),
      );
  }
  window.addEventListener('message', onMessage);
  hello();
}

void main();
