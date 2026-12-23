import type { ServerEvent, ServerEventType } from '@memory-catch/contract';

const EVENT_TYPES: ServerEventType[] = [
  'item.updated',
  'item.deleted',
  'session.updated',
  'jobs.status',
  'embedder.status',
  'settings.changed',
  'topics.updated',
  'extensions.changed',
];

export interface ServerEventsOptions {
  onEvent: (event: ServerEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
  /** Injected for tests / non-browser environments. */
  EventSourceImpl?: typeof EventSource;
}

/** Subscribes to GET /events with automatic reconnect (exponential backoff up to 15 s). Returns an unsubscribe function. */
export function subscribeServerEvents(url: string, opts: ServerEventsOptions): () => void {
  const Impl = opts.EventSourceImpl ?? globalThis.EventSource;
  let source: EventSource | null = null;
  let closed = false;
  let delay = 1_000;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = () => {
    if (closed) return;
    source = new Impl(url);
    source.onopen = () => {
      delay = 1_000;
      opts.onConnectionChange?.(true);
    };
    for (const type of EVENT_TYPES) {
      source.addEventListener(type, (message) => {
        try {
          opts.onEvent(JSON.parse((message as MessageEvent<string>).data) as ServerEvent);
        } catch {
          // ignore malformed events
        }
      });
    }
    source.onerror = () => {
      opts.onConnectionChange?.(false);
      source?.close();
      if (!closed) {
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15_000);
      }
    };
  };
  connect();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    source?.close();
  };
}
