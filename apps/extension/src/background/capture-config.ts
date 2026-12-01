import { DEFAULT_EXCLUDED_DOMAINS } from '@memory-catch/contract/rules';

/** What the extension does on its own; set in Memory-Catch's Settings page, fetched from the service. */
export interface CaptureConfig {
  autoRemember: boolean;
  dwellSeconds: number;
  syncHistory: boolean;
  excludedDomains: string[];
}

export const DEFAULT_CAPTURE_CONFIG: CaptureConfig = {
  autoRemember: true,
  dwellSeconds: 20,
  syncHistory: true,
  excludedDomains: [...DEFAULT_EXCLUDED_DOMAINS],
};

const KEY = 'captureConfig';
const REFRESH_MS = 5 * 60_000;

/**
 * Keeps the service's capture settings at hand: refreshed every few minutes, remembered across restarts,
 * and the defaults while the service has never been reached.
 */
export class CaptureConfigCache {
  private value: CaptureConfig | null = null;
  private fetchedAt = 0;

  constructor(
    private readonly deps: {
      storage: chrome.storage.StorageArea;
      fetchConfig: () => Promise<CaptureConfig | null>;
      now?: () => number;
    },
  ) {}

  async get(): Promise<CaptureConfig> {
    const now = this.deps.now?.() ?? Date.now();
    if (!this.value) {
      const stored = (await this.deps.storage.get(KEY))[KEY] as CaptureConfig | undefined;
      this.value = { ...DEFAULT_CAPTURE_CONFIG, ...stored };
    }
    if (now - this.fetchedAt > REFRESH_MS) await this.refresh();
    return this.value;
  }

  async refresh(): Promise<void> {
    this.fetchedAt = this.deps.now?.() ?? Date.now();
    const fresh = await this.deps.fetchConfig().catch(() => null);
    if (!fresh) return;
    this.value = { ...DEFAULT_CAPTURE_CONFIG, ...fresh };
    await this.deps.storage.set({ [KEY]: this.value });
  }
}
