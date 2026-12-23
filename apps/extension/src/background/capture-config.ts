import { DEFAULT_EXCLUDED_DOMAINS } from '@memory-catch/contract/rules';

/** What the extension does on its own; set in Memory-Catch's Settings page, fetched from the service. */
export interface CaptureConfig {
  autoRemember: boolean;
  dwellSeconds: number;
  syncHistory: boolean;
  excludedDomains: string[];
  /** Nothing is recorded before this moment (a pause the user asked for); null = not paused. */
  pausedUntil: string | null;
}

export const DEFAULT_CAPTURE_CONFIG: CaptureConfig = {
  autoRemember: true,
  dwellSeconds: 20,
  syncHistory: true,
  excludedDomains: [...DEFAULT_EXCLUDED_DOMAINS],
  pausedUntil: null,
};

export const isPaused = (config: Pick<CaptureConfig, 'pausedUntil'>, now: number): boolean =>
  config.pausedUntil !== null && Date.parse(config.pausedUntil) > now;

const KEY = 'captureConfig';
const REFRESH_MS = 60_000;

/**
 * Keeps the service's capture settings at hand: refreshed every minute, remembered across restarts,
 * and the defaults while the service has never been reached.
 */
export class CaptureConfigCache {
  private value: CaptureConfig | null = null;
  private fetchedAt = 0;

  constructor(
    private readonly deps: {
      storage: chrome.storage.StorageArea;
      fetchConfig: () => Promise<Partial<CaptureConfig> | null>;
      /** Recording was switched off, paused or resumed. */
      onSwitch?: () => void;
      now?: () => number;
    },
  ) {}

  /** `maxAgeMs`: how old the settings may be, for places that show them. */
  async get(maxAgeMs = REFRESH_MS): Promise<CaptureConfig> {
    if (!this.value) {
      const stored = (await this.deps.storage.get(KEY))[KEY] as Partial<CaptureConfig> | undefined;
      this.value ??= { ...DEFAULT_CAPTURE_CONFIG, ...stored };
    }
    if (this.now() - this.fetchedAt > maxAgeMs) await this.refresh();
    return this.value;
  }

  async refresh(): Promise<void> {
    this.fetchedAt = this.now();
    const fresh = await this.deps.fetchConfig().catch(() => null);
    if (fresh) await this.put(fresh);
  }

  /** Settings that were just read or changed. */
  async put(fresh: Partial<CaptureConfig>): Promise<void> {
    const before = this.value;
    const next = { ...DEFAULT_CAPTURE_CONFIG, ...fresh };
    this.value = next;
    this.fetchedAt = this.now();
    if (before && this.recording(before) !== this.recording(next)) this.deps.onSwitch?.();
    await this.deps.storage.set({ [KEY]: next });
  }

  private recording(config: CaptureConfig): boolean {
    return config.autoRemember && !isPaused(config, this.now());
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
