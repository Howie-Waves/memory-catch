import type { ServerEvent } from '@memory-catch/contract';

export type ServerEventListener = (event: ServerEvent) => void;

/** In-process pub/sub for events that are pushed to UIs over GET /events. */
export class EventBus {
  private readonly listeners = new Set<ServerEventListener>();

  emit(event: ServerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // a broken subscriber must never break the producer
      }
    }
  }

  subscribe(listener: ServerEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get size(): number {
    return this.listeners.size;
  }
}
