import { EXTENSION_TOKEN_HEADER } from '@memory-catch/contract/constants';

const KEY = 'extensionSecret';

/**
 * How this extension introduces itself to the service. Any extension in the browser can reach a local port, so
 * every installation makes up a secret once and sends it along; the service only answers those it knows.
 */
export function createIdentity(deps: { storage: chrome.storage.StorageArea; extensionId: string }): () => Promise<Record<string, string>> {
  let secret: Promise<string> | null = null;
  const load = async (): Promise<string> => {
    const stored: unknown = (await deps.storage.get(KEY))[KEY];
    if (typeof stored === 'string' && stored) return stored;
    const made = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '');
    await deps.storage.set({ [KEY]: made });
    return made;
  };
  return async () => {
    secret ??= load();
    try {
      return { [EXTENSION_TOKEN_HEADER]: `${deps.extensionId}.${await secret}` };
    } catch (error) {
      secret = null; // storage was not ready: try again next time
      throw error;
    }
  };
}
