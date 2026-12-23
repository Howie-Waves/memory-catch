import type { CaptureTabInput, SessionSource } from '@memory-catch/contract';

/** A capture persisted locally before it is sent, so closing tabs never loses them. */
export interface WalEntry {
  key: string;
  /** Server session to add to (e.g. one per day for remembered pages); defaults to `key`. */
  sessionKey?: string;
  source: SessionSource;
  sessionName?: string;
  tabs: CaptureTabInput[];
  createdAt: number;
  attempts: number;
  lastError?: string;
}

const PREFIX = 'wal:';

/** Write-ahead log in chrome.storage.local (the extension holds `unlimitedStorage`). */
export class Wal {
  constructor(private readonly storage: chrome.storage.StorageArea) {}

  async put(entry: WalEntry): Promise<void> {
    await this.storage.set({ [PREFIX + entry.key]: entry });
  }

  async delete(key: string): Promise<void> {
    await this.storage.remove(PREFIX + key);
  }

  async list(): Promise<WalEntry[]> {
    const all = await this.storage.get(null);
    return Object.entries(all)
      .filter(([key]) => key.startsWith(PREFIX))
      .map(([, value]) => value as WalEntry)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async count(): Promise<number> {
    return (await this.list()).length;
  }

  /** Lets go of the oldest entries of one source beyond the newest `keep`. */
  async trim(source: SessionSource, keep: number): Promise<void> {
    const entries = (await this.list()).filter((entry) => entry.source === source);
    if (entries.length > keep) await this.storage.remove(entries.slice(0, entries.length - keep).map((entry) => PREFIX + entry.key));
  }
}
