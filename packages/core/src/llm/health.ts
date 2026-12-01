import type { Clock } from '../util/clock';
import { errorMessage } from '../util/errors';
import type { Logger } from '../util/logger';
import { LlmError } from './errors';
import type { LlmClient } from './types';

/** "The model can't be reached right now" — as opposed to "this request is wrong". */
export function isOutage(error: unknown): boolean {
  return error instanceof LlmError && (error.code === 'connection' || error.code === 'timeout' || error.code === 'server' || error.code === 'rate_limit');
}

/** Waits between probes while an endpoint is down. */
const BACKOFF_MS = [10_000, 60_000, 5 * 60_000, 15 * 60_000];

/**
 * Remembers which model endpoints are unreachable, so background work waits quietly — one probe per
 * backoff window instead of every queued page failing — and resumes as soon as any call gets through.
 */
export class ModelHealth {
  private readonly down = new Map<string, { failures: number; until: number }>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly clock: Clock,
    private readonly logger?: Logger,
  ) {}

  /** How long background calls to this endpoint should hold off; 0 when they may go ahead. */
  waitMs(providerKey: string): number {
    const state = this.down.get(providerKey);
    return state ? Math.max(0, state.until - this.clock.now()) : 0;
  }

  isDown(providerKey: string): boolean {
    return this.down.has(providerKey);
  }

  failed(providerKey: string, error: unknown): void {
    const failures = (this.down.get(providerKey)?.failures ?? 0) + 1;
    const delay = BACKOFF_MS[Math.min(failures - 1, BACKOFF_MS.length - 1)]!;
    this.down.set(providerKey, { failures, until: this.clock.now() + delay });
    if (failures === 1) this.logger?.warn(`暂时连不上模型，后台理解先暂停，恢复后自动继续：${errorMessage(error)}`);
  }

  succeeded(providerKey: string): void {
    if (!this.down.delete(providerKey)) return;
    this.logger?.info('模型已恢复，继续后台理解');
    this.notify();
  }

  /** Forgets every outage (e.g. the user changed the model settings) and lets waiting work go. */
  reset(): void {
    if (!this.down.size) return;
    this.down.clear();
    this.notify();
  }

  onRecovered(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Reports every call's outcome to `health`. */
export function withHealth(client: LlmClient, health: ModelHealth): LlmClient {
  const key = client.providerKey;
  return {
    format: client.format,
    model: client.model,
    providerKey: key,
    async *stream(request) {
      try {
        for await (const event of client.stream(request)) {
          if (event.type === 'done') health.succeeded(key);
          yield event;
        }
      } catch (error) {
        if (isOutage(error)) health.failed(key, error);
        throw error;
      }
    },
    async complete(request) {
      try {
        const result = await client.complete(request);
        health.succeeded(key);
        return result;
      } catch (error) {
        if (isOutage(error)) health.failed(key, error);
        throw error;
      }
    },
    listModels: () => client.listModels(),
  };
}
