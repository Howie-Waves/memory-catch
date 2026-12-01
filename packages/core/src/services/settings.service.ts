import {
  DEFAULT_EXCLUDED_DOMAINS,
  normalizeDomain,
  SettingsUpdate,
  type CaptureSettings,
  type EmbeddingMode,
  type EndpointInput,
  type EndpointPublic,
  type LlmSlot,
  type OutputLanguage,
  type ProviderFormat,
  type Settings,
} from '@memory-catch/contract';
import type { Repos } from '../repo';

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
};

const KEYS = {
  chat: 'llm.chat',
  background: 'llm.background',
  backgroundUsesChat: 'llm.backgroundUsesChat',
  outputLanguage: 'llm.outputLanguage',
  embeddingMode: 'embedding.mode',
  localModel: 'embedding.localModel',
  embeddingOpenai: 'embedding.openai',
  capture: 'capture',
} as const;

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

  constructor(
    private readonly repos: Repos,
    private readonly env: SettingsEnv,
    private readonly runtime: SettingsRuntime,
  ) {}

  onChange(listener: (change: SettingsChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  chatEndpoint(): StoredEndpoint | null {
    const stored = this.repos.settings.get<StoredEndpoint | null>(KEYS.chat);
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
    return this.repos.settings.get<StoredEndpoint | null>(KEYS.background) ?? this.chatEndpoint();
  }

  endpointFor(slot: LlmSlot): StoredEndpoint | null {
    return slot === 'chat' ? this.chatEndpoint() : this.backgroundEndpoint();
  }

  outputLanguage(): OutputLanguage {
    return this.repos.settings.get<OutputLanguage>(KEYS.outputLanguage) ?? 'zh';
  }

  embeddingConfig(): EmbeddingConfig {
    const localModel = this.repos.settings.get<string>(KEYS.localModel) ?? this.env.localModel ?? DEFAULT_LOCAL_MODEL;
    const openai = this.repos.settings.get<StoredEmbeddingEndpoint | null>(KEYS.embeddingOpenai) ?? null;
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
    return { ...DEFAULT_CAPTURE_SETTINGS, ...(this.repos.settings.get<Partial<CaptureSettings>>(KEYS.capture) ?? {}) };
  }

  getPublic(): Settings {
    const embedding = this.embeddingConfig();
    const storedBackground = this.repos.settings.get<StoredEndpoint | null>(KEYS.background) ?? null;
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
      runtime: { ...this.runtime, extensionDir: this.runtime.extensionDir ?? null },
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
        settings.set(key, null);
        return;
      }
      const stored: StoredEndpoint = {
        format: value.format,
        baseUrl: value.baseUrl.replace(/\/+$/, ''),
        apiKey: mergeKey(value.apiKey, previous?.apiKey),
        model: value.model,
        preset: value.preset ?? null,
      };
      settings.set(key, stored);
    };

    this.repos.db.transaction(() => {
      if (update.llm) {
        saveEndpoint(KEYS.chat, update.llm.chat, this.chatEndpoint());
        saveEndpoint(KEYS.background, update.llm.background, this.repos.settings.get<StoredEndpoint | null>(KEYS.background) ?? null);
        if (update.llm.backgroundUsesChat !== undefined) {
          settings.set(KEYS.backgroundUsesChat, update.llm.backgroundUsesChat);
          change.llm = true;
        }
        if (update.llm.outputLanguage !== undefined) settings.set(KEYS.outputLanguage, update.llm.outputLanguage);
      }
      if (update.capture) {
        const next = { ...this.captureSettings(), ...update.capture };
        next.excludedDomains = [...new Set(next.excludedDomains.map(normalizeDomain).filter(Boolean))];
        settings.set(KEYS.capture, next);
        change.capture = true;
      }
      if (update.embedding) {
        const before = JSON.stringify(this.embeddingConfig());
        if (update.embedding.mode !== undefined) settings.set(KEYS.embeddingMode, update.embedding.mode);
        if (update.embedding.localModel !== undefined) settings.set(KEYS.localModel, update.embedding.localModel);
        if (update.embedding.openai !== undefined) {
          const previous = this.repos.settings.get<StoredEmbeddingEndpoint | null>(KEYS.embeddingOpenai) ?? null;
          settings.set(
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
