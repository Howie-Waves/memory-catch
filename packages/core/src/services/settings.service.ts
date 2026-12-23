import {
  DEFAULT_EXCLUDED_DOMAINS,
  normalizeDomain,
  SettingsUpdate,
  type CaptureSettings,
  type EmbeddingMode,
  type EndpointInput,
  type EndpointPublic,
  type KeyStorage,
  type LlmSlot,
  type OutputLanguage,
  type ProviderFormat,
  type Settings,
} from '@memory-catch/contract';
import type { Repos } from '../repo';
import { badRequest } from '../util/errors';
import type { SecretVault } from '../util/keychain';

export const DEFAULT_LOCAL_MODEL = 'Xenova/multilingual-e5-small';

export interface StoredEndpoint {
  format: ProviderFormat;
  baseUrl: string;
  apiKey: string | null;
  model: string;
  preset: string | null;
}

export interface StoredEmbeddingEndpoint {
  baseUrl: string;
  model: string;
  apiKey: string | null;
}

export interface EmbeddingConfig {
  mode: EmbeddingMode | 'fake';
  localModel: string;
  openai: StoredEmbeddingEndpoint | null;
}

/** Values read from the environment; used only where the database has no value. */
export interface SettingsEnv {
  llm?: { format?: ProviderFormat; baseUrl?: string; apiKey?: string; model?: string };
  /** `fake` forces the deterministic test embedder regardless of stored settings. */
  embedder?: EmbeddingMode | 'fake';
  localModel?: string;
}

export interface SettingsRuntime {
  dataDir: string;
  version: string;
  fakeLlm: boolean;
  extensionDir?: string | null;
  mcpUrl?: string | null;
}

export interface SettingsDeps {
  now?: () => number;
  /** Where API keys go when the user prefers not to keep them in the database. */
  vault?: SecretVault;
}

export interface SettingsChange {
  llm: boolean;
  embedding: boolean;
  capture?: boolean;
}

export const DEFAULT_CAPTURE_SETTINGS: CaptureSettings = {
  autoRemember: true,
  dwellSeconds: 20,
  understandAuto: false,
  syncHistory: true,
  excludedDomains: DEFAULT_EXCLUDED_DOMAINS,
  pausedUntil: null,
};

/** A time during which nothing was to be remembered (epoch ms). */
export interface Pause {
  from: number;
  to: number;
}
/** Pauses are remembered as long as the browsing history reaches back. */
const KEEP_PAUSES_MS = 200 * 24 * 60 * 60 * 1000;
/** Stands for "in the keychain" in the database. */
const IN_KEYCHAIN = 'keychain:';

const KEYS = {
  chat: 'llm.chat',
  background: 'llm.background',
  backgroundUsesChat: 'llm.backgroundUsesChat',
  outputLanguage: 'llm.outputLanguage',
  embeddingMode: 'embedding.mode',
  localModel: 'embedding.localModel',
  embeddingOpenai: 'embedding.openai',
  capture: 'capture',
  pauses: 'capture.pauses',
  keyStorage: 'security.keyStorage',
} as const;
/** Settings that hold an API key. */
const KEY_HOLDERS = [KEYS.chat, KEYS.background, KEYS.embeddingOpenai] as const;

export function maskKey(key: string | null | undefined): string | null {
  if (!key) return null;
  return key.length <= 8 ? '…' : `…${key.slice(-4)}`;
}

function toPublic(endpoint: StoredEndpoint | null): EndpointPublic | null {
  if (!endpoint) return null;
  return {
    format: endpoint.format,
    baseUrl: endpoint.baseUrl,
    model: endpoint.model,
    preset: endpoint.preset,
    hasKey: Boolean(endpoint.apiKey),
    apiKeyHint: maskKey(endpoint.apiKey),
  };
}

/** Applies "omit = keep, empty = clear" key semantics. */
function mergeKey(input: string | undefined, previous: string | null | undefined): string | null {
  if (input === undefined) return previous ?? null;
  return input.trim() || null;
}

export class SettingsService {
  private readonly listeners = new Set<(change: SettingsChange) => void>();
  private readonly now: () => number;
  private readonly vault: SecretVault | undefined;

  constructor(
    private readonly repos: Repos,
    private readonly env: SettingsEnv,
    private readonly runtime: SettingsRuntime,
    deps: SettingsDeps = {},
  ) {
    this.now = deps.now ?? Date.now;
    this.vault = deps.vault;
  }

  /** Reads a setting that holds an API key, fetching the key from the keychain when it is kept there. */
  private readWithKey<T extends { apiKey: string | null }>(key: string): T | null | undefined {
    const stored = this.repos.settings.get<T | null>(key);
    return stored?.apiKey === IN_KEYCHAIN ? { ...stored, apiKey: this.vault?.get(key) ?? null } : stored;
  }

  private writeWithKey<T extends { apiKey: string | null }>(key: string, value: T | null): void {
    if (this.keyStorage() === 'keychain' && this.vault) {
      if (value?.apiKey) {
        this.vault.set(key, value.apiKey);
        this.repos.settings.set(key, { ...value, apiKey: IN_KEYCHAIN });
        return;
      }
      this.vault.delete(key);
    }
    this.repos.settings.set(key, value);
  }

  keyStorage(): KeyStorage {
    return this.repos.settings.get<KeyStorage>(KEYS.keyStorage) ?? 'database';
  }

  /** Moves every stored API key to the other place. */
  private moveKeys(to: KeyStorage): void {
    if (to === this.keyStorage()) return;
    if (to === 'keychain' && !this.vault?.available) throw badRequest('这台电脑上没有可用的系统钥匙串');
    const values = KEY_HOLDERS.map((key) => [key, this.readWithKey(key)] as const);
    this.repos.settings.set(KEYS.keyStorage, to);
    for (const [key, value] of values) if (value) this.writeWithKey(key, value);
    if (to === 'database') for (const key of KEY_HOLDERS) this.vault?.delete(key);
  }

  onChange(listener: (change: SettingsChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  chatEndpoint(): StoredEndpoint | null {
    const stored = this.readWithKey<StoredEndpoint>(KEYS.chat);
    if (stored !== undefined) return stored;
    const env = this.env.llm;
    if (env?.format && env.baseUrl && env.model) {
      return { format: env.format, baseUrl: env.baseUrl, apiKey: env.apiKey ?? null, model: env.model, preset: null };
    }
    return null;
  }

  backgroundUsesChat(): boolean {
    return this.repos.settings.get<boolean>(KEYS.backgroundUsesChat) ?? true;
  }

  backgroundEndpoint(): StoredEndpoint | null {
    if (this.backgroundUsesChat()) return this.chatEndpoint();
    return this.readWithKey<StoredEndpoint>(KEYS.background) ?? this.chatEndpoint();
  }

  endpointFor(slot: LlmSlot): StoredEndpoint | null {
    return slot === 'chat' ? this.chatEndpoint() : this.backgroundEndpoint();
  }

  outputLanguage(): OutputLanguage {
    return this.repos.settings.get<OutputLanguage>(KEYS.outputLanguage) ?? 'zh';
  }

  embeddingConfig(): EmbeddingConfig {
    const localModel = this.repos.settings.get<string>(KEYS.localModel) ?? this.env.localModel ?? DEFAULT_LOCAL_MODEL;
    const openai = this.readWithKey<StoredEmbeddingEndpoint>(KEYS.embeddingOpenai) ?? null;
    if (this.env.embedder === 'fake') return { mode: 'fake', localModel, openai };
    const mode = this.repos.settings.get<EmbeddingMode>(KEYS.embeddingMode) ?? this.env.embedder ?? 'local';
    return { mode, localModel, openai };
  }

  /** Key to use for a connection test / model listing: the given one, else the slot's stored key. */
  resolveKey(slot: LlmSlot | undefined, provided: string | undefined): string | null {
    if (provided !== undefined) return provided.trim() || null;
    return slot ? (this.endpointFor(slot)?.apiKey ?? null) : null;
  }

  /** What gets remembered without a click, and which sites never are. */
  captureSettings(): CaptureSettings {
    const settings = { ...DEFAULT_CAPTURE_SETTINGS, ...(this.repos.settings.get<Partial<CaptureSettings>>(KEYS.capture) ?? {}) };
    const over = settings.pausedUntil !== null && Date.parse(settings.pausedUntil) <= this.now();
    return over ? { ...settings, pausedUntil: null } : settings;
  }

  /** Whether the user had asked for a pause at this moment (epoch ms): what was visited then is never recorded. */
  wasPaused(at: number): boolean {
    return this.pauses().some((pause) => at >= pause.from && at < pause.to);
  }

  private pauses(): Pause[] {
    return this.repos.settings.get<Pause[]>(KEYS.pauses) ?? [];
  }

  /** Remembers when pauses began and ended: the browser reports its history later, also from during a pause. */
  private recordPause(until: string | null): void {
    const now = this.now();
    const end = until === null ? now : Date.parse(until);
    const pauses = this.pauses();
    const running = pauses.find((pause) => now >= pause.from && now < pause.to);
    const kept = pauses.filter((pause) => pause !== running && pause.to > now - KEEP_PAUSES_MS);
    if (running) kept.push({ from: running.from, to: Math.max(end, now) });
    else if (end > now) kept.push({ from: now, to: end });
    this.repos.settings.set(KEYS.pauses, kept);
  }

  getPublic(): Settings {
    const embedding = this.embeddingConfig();
    const storedBackground = this.readWithKey<StoredEndpoint>(KEYS.background) ?? null;
    return {
      llm: {
        chat: toPublic(this.chatEndpoint()),
        background: toPublic(storedBackground),
        backgroundUsesChat: this.backgroundUsesChat(),
        outputLanguage: this.outputLanguage(),
      },
      embedding: {
        mode: embedding.mode === 'fake' ? 'local' : embedding.mode,
        localModel: embedding.localModel,
        openai: embedding.openai
          ? {
              baseUrl: embedding.openai.baseUrl,
              model: embedding.openai.model,
              hasKey: Boolean(embedding.openai.apiKey),
              apiKeyHint: maskKey(embedding.openai.apiKey),
            }
          : null,
      },
      capture: this.captureSettings(),
      security: { keyStorage: this.keyStorage(), keychainAvailable: Boolean(this.vault?.available) },
      runtime: { ...this.runtime, extensionDir: this.runtime.extensionDir ?? null, mcpUrl: this.runtime.mcpUrl ?? null },
    };
  }

  update(input: unknown): Settings {
    const update = SettingsUpdate.parse(input);
    const change: SettingsChange = { llm: false, embedding: false };
    const { settings } = this.repos;

    const saveEndpoint = (key: string, value: EndpointInput | null | undefined, previous: StoredEndpoint | null) => {
      if (value === undefined) return;
      change.llm = true;
      if (value === null) {
        this.writeWithKey(key, null);
        return;
      }
      const stored: StoredEndpoint = {
        format: value.format,
        baseUrl: value.baseUrl.replace(/\/+$/, ''),
        apiKey: mergeKey(value.apiKey, previous?.apiKey),
        model: value.model,
        preset: value.preset ?? null,
      };
      this.writeWithKey(key, stored);
    };

    this.repos.db.transaction(() => {
      if (update.security) this.moveKeys(update.security.keyStorage);
      if (update.llm) {
        saveEndpoint(KEYS.chat, update.llm.chat, this.chatEndpoint());
        saveEndpoint(KEYS.background, update.llm.background, this.readWithKey<StoredEndpoint>(KEYS.background) ?? null);
        if (update.llm.backgroundUsesChat !== undefined) {
          settings.set(KEYS.backgroundUsesChat, update.llm.backgroundUsesChat);
          change.llm = true;
        }
        if (update.llm.outputLanguage !== undefined) settings.set(KEYS.outputLanguage, update.llm.outputLanguage);
      }
      if (update.capture) {
        const next = { ...this.captureSettings(), ...update.capture };
        next.excludedDomains = [...new Set(next.excludedDomains.map(normalizeDomain).filter(Boolean))];
        if (update.capture.pausedUntil !== undefined) {
          if (next.pausedUntil !== null && Number.isNaN(Date.parse(next.pausedUntil))) throw badRequest('暂停的结束时间不对');
          this.recordPause(next.pausedUntil);
        }
        settings.set(KEYS.capture, next);
        change.capture = true;
      }
      if (update.embedding) {
        const before = JSON.stringify(this.embeddingConfig());
        if (update.embedding.mode !== undefined) settings.set(KEYS.embeddingMode, update.embedding.mode);
        if (update.embedding.localModel !== undefined) settings.set(KEYS.localModel, update.embedding.localModel);
        if (update.embedding.openai !== undefined) {
          const previous = this.readWithKey<StoredEmbeddingEndpoint>(KEYS.embeddingOpenai) ?? null;
          this.writeWithKey(
            KEYS.embeddingOpenai,
            update.embedding.openai === null
              ? null
              : {
                  baseUrl: update.embedding.openai.baseUrl.replace(/\/+$/, ''),
                  model: update.embedding.openai.model,
                  apiKey: mergeKey(update.embedding.openai.apiKey, previous?.apiKey),
                },
          );
        }
        change.embedding = before !== JSON.stringify(this.embeddingConfig());
      }
    })();

    if (change.llm || change.embedding || change.capture) for (const listener of this.listeners) listener(change);
    return this.getPublic();
  }
}
