import type { LlmInfo } from '../services/stats.service';
import type { SettingsService, StoredEndpoint } from '../services/settings.service';
import type { AdapterOptions } from './anthropic';
import { createLlmClient } from './factory';
import { RuleBasedLlm } from './rule-based';
import { providerKeyOf, type LlmClient, type LlmEndpoint, type LlmUsage } from './types';
import { withUsage } from './usage';
import { withHealth, type ModelHealth } from './health';

export type UsageSlot = 'chat' | 'background';

export interface LlmProviderOptions {
  /** Use the deterministic rule-based model (tests, E2E, demo). */
  fake: boolean;
  /** Force a specific client for every slot (unit tests). */
  override?: LlmClient;
  adapterOptions?: AdapterOptions;
  /** Called after every finished chat/background call (not for the demo model). */
  onUsage?: (slot: UsageSlot, model: string, usage: LlmUsage | undefined) => void;
  /** Tracks which endpoints are down, for background work to wait on. */
  health?: ModelHealth;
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
    return this.resolve(this.settings.chatEndpoint(), 'chat');
  }

  background(): LlmClient | null {
    return this.resolve(this.settings.backgroundEndpoint(), 'background');
  }

  info(): LlmInfo {
    const client = this.chat();
    const background = this.background();
    const down = (c: LlmClient | null) => Boolean(c && this.opts.health?.isDown(c.providerKey));
    return {
      configured: client !== null,
      model: client?.model ?? null,
      fake: this.opts.fake || Boolean(this.opts.override),
      reachable: !down(client) && !down(background),
    };
  }

  /** A fresh, uncached client for ad-hoc calls such as "test connection". */
  forEndpoint(endpoint: LlmEndpoint): LlmClient {
    if (this.opts.override) return this.opts.override;
    if (this.opts.fake) return this.ruleBased;
    const client = createLlmClient(endpoint, { timeoutMs: 30_000, maxRetries: 0 });
    // a successful "test connection" is how a user says "it works again": let waiting work resume
    return this.opts.health ? withHealth(client, this.opts.health) : client;
  }

  private resolve(endpoint: StoredEndpoint | null, slot: UsageSlot): LlmClient | null {
    if (this.opts.override) return this.track(this.opts.override, slot);
    if (this.opts.fake) return this.ruleBased;
    if (!endpoint) return null;
    const llmEndpoint: LlmEndpoint = {
      format: endpoint.format,
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      model: endpoint.model,
    };
    const key = `${slot}|${providerKeyOf(llmEndpoint)}|${endpoint.apiKey ?? ''}`;
    let client = this.cache.get(key);
    if (!client) {
      client = this.track(createLlmClient(llmEndpoint, this.opts.adapterOptions), slot);
      this.cache.set(key, client);
    }
    return client;
  }

  private track(client: LlmClient, slot: UsageSlot): LlmClient {
    const { onUsage, health } = this.opts;
    let tracked = health ? withHealth(client, health) : client;
    if (onUsage) tracked = withUsage(tracked, (usage) => onUsage(slot, client.model, usage));
    return tracked;
  }

  get health(): ModelHealth | undefined {
    return this.opts.health;
  }
}
