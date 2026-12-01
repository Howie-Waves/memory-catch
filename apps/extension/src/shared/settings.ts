export interface ExtensionSettings {
  /** Origin of the local Memory-Catch service. */
  serverUrl: string;
  /** Tabs not visited for this many hours count as idle. */
  idleHours: number;
  /** Close tabs after catching them. */
  closeAfterCatch: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  serverUrl: 'http://localhost:7749',
  idleHours: 24,
  closeAfterCatch: true,
};

const KEY = 'settings';

export async function loadSettings(storage: chrome.storage.StorageArea = chrome.storage.local): Promise<ExtensionSettings> {
  const stored = (await storage.get(KEY))[KEY] as Partial<ExtensionSettings> | undefined;
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(patch: Partial<ExtensionSettings>, storage: chrome.storage.StorageArea = chrome.storage.local): Promise<ExtensionSettings> {
  const next = { ...(await loadSettings(storage)), ...patch };
  next.serverUrl = next.serverUrl.replace(/\/+$/, '');
  await storage.set({ [KEY]: next });
  return next;
}

export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
