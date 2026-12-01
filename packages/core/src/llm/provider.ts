import type { LlmInfo } from '../services/stats.service';
import type { SettingsService, StoredEndpoint } from '../services/settings.service';
import type { AdapterOptions } from './anthropic';
import { createLlmClient } from './factory';
import { RuleBasedLlm } from './rule-based';
import { providerKeyOf, type LlmClient, type LlmEndpoint } from './types';

export interface LlmProviderOptions {
  /** Use the deterministic rule-based model (tests, E2E, demo). */
  fake: boolean;
  /** Force a specific client for every slot (unit tests). */
  override?: LlmClient;
  adapterOptions?: AdapterOptions;
}

/** Hands out model clients for the chat and background slots, rebuilt when settings change. */
export class LlmProvider {
  private readonly cache = new Map<string, LlmClient>();
  private readonly ruleBased = new RuleBasedLlm();

  constructor(
    private readonly settings: SettingsService,
    private readonly opts: LlmProviderOptions,
  ) {
    settings.onChange((change) => {
      if (change.llm) this.cache.clear();
    });
  }

  chat(): LlmClient | null {
    return this.resolve(this.settings.chatEndpoint());
  }

  background(): LlmClient | null {
    return this.resolve(this.settings.backgroundEndpoint());
  }

  info(): LlmInfo {
    const client = this.chat();
    return { configured: client !== null, model: client?.model ?? null, fake: this.opts.fake || Boolean(this.opts.override) };
  }

  /** A fresh, uncached client for ad-hoc calls such as "test connection". */
  forEndpoint(endpoint: LlmEndpoint): LlmClient {
    if (this.opts.override) return this.opts.override;
    if (this.opts.fake) return this.ruleBased;
    return createLlmClient(endpoint, { timeoutMs: 30_000, maxRetries: 0 });
  }

  private resolve(endpoint: StoredEndpoint | null): LlmClient | null {
    if (this.opts.override) return this.opts.override;
    if (this.opts.fake) return this.ruleBased;
    if (!endpoint) return null;
    const llmEndpoint: LlmEndpoint = {
      format: endpoint.format,
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      model: endpoint.model,
    };
    const key = `${providerKeyOf(llmEndpoint)}|${endpoint.apiKey ?? ''}`;
    let client = this.cache.get(key);
    if (!client) {
      client = createLlmClient(llmEndpoint, this.opts.adapterOptions);
      this.cache.set(key, client);
    }
    return client;
  }
}
