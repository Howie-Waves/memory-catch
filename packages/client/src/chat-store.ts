import type { AgentAction, ChatEvent, ChatRequestInput, ConversationDetail } from '@memory-catch/contract';
import { chatReducer, initialChatState, type ChatAction, type ChatState } from './chat';

export interface ChatStoreOptions {
  /** Opens the stream of one turn. */
  stream: (request: ChatRequestInput, opts: { signal: AbortSignal }) => AsyncIterable<ChatEvent>;
  /** A conversation was started, or a turn in it ended: lists of conversations are out of date. */
  onChange?: (conversationId: string) => void;
}

export interface SendOptions {
  /** What the assistant should know about the surroundings; read after the question is already shown. */
  context?: () => Promise<ChatRequestInput['context']>;
  /** The conversation got its id from the service. */
  onStarted?: (conversationId: string) => void;
  /** Asks the last question again instead of a new one. */
  retry?: boolean;
}

/** A conversation by its id; null is the one that has not been started yet. */
type Key = string | null;

/**
 * The conversations of this window, kept apart from the pages that show them: an answer goes on being written while
 * the user looks at something else, and is there when they come back. Works with any UI framework.
 */
export function createChatStore(options: ChatStoreOptions) {
  const states = new Map<Key, ChatState>();
  const running = new Map<Key, AbortController>();
  const listeners = new Set<() => void>();
  let turns = 0;

  const state = (id: Key): ChatState => states.get(id) ?? initialChatState;
  const set = (id: Key, next: ChatState | undefined) => {
    if (next) states.set(id, next);
    else states.delete(id);
    for (const listener of listeners) listener();
  };
  const apply = (id: Key, action: ChatAction) => set(id, chatReducer(state(id), action));

  async function send(id: Key, text: string, { context, onStarted, retry }: SendOptions = {}): Promise<void> {
    const message = text.trim();
    if (!message || state(id).streaming) return;
    let key = id;
    const controller = new AbortController();
    running.set(key, controller);
    apply(key, { type: 'send', text: message, localId: `local-${++turns}`, createdAt: new Date().toISOString(), retry });
    // stopped, or the conversation was thrown away in the meantime
    const over = () => running.get(key) !== controller;
    try {
      const about = await context?.();
      if (over()) return;
      for await (const event of options.stream({ conversationId: id ?? undefined, message, ...(retry ? { retry } : {}), context: about }, { signal: controller.signal })) {
        if (over()) return;
        apply(key, { type: 'event', event });
        if (event.type === 'start' && key === null) {
          // from now on it is a conversation of its own, and there is room for the next new one
          key = event.conversationId;
          running.delete(null);
          running.set(key, controller);
          states.set(key, state(null));
          set(null, undefined);
          options.onChange?.(key);
          onStarted?.(key);
        }
      }
    } catch (error) {
      if (over()) return;
      apply(key, { type: 'event', event: { type: 'error', code: 'network', message: error instanceof Error ? error.message : String(error) } });
    } finally {
      if (!over()) {
        running.delete(key);
        // a stream that ended without "done"
        apply(key, { type: 'abort' });
        if (key !== null) options.onChange?.(key);
      }
    }
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state,
    /** Conversations with an answer being written right now. */
    busy: (id: Key): boolean => state(id).streaming,
    send,
    /** Asks the last question again; its answer is replaced. */
    async retry(id: string, opts: Omit<SendOptions, 'retry'> = {}): Promise<void> {
      const question = state(id).messages.findLast((m) => m.role === 'user');
      if (question) await send(id, question.text, { ...opts, retry: true });
    },
    stop(id: Key): void {
      const controller = running.get(id);
      if (!controller) return;
      running.delete(id);
      controller.abort();
      apply(id, { type: 'abort' });
      if (id !== null) options.onChange?.(id);
    },
    /** Takes over what the service has stored, unless this window knows more (an answer in progress, or just cut short). */
    load(conversation: ConversationDetail): void {
      const known = states.get(conversation.id);
      if (known && (known.streaming || known.messages.length > conversation.messages.length)) return;
      apply(conversation.id, { type: 'load', conversation });
    },
    updateAction(id: string, action: AgentAction): void {
      apply(id, { type: 'action_updated', action });
    },
    /** Throws a conversation away (deleted). */
    forget(id: string): void {
      running.get(id)?.abort();
      running.delete(id);
      set(id, undefined);
    },
    /** Throws everything away (all data deleted, or replaced by a backup). */
    clear(): void {
      for (const controller of running.values()) controller.abort();
      running.clear();
      states.clear();
      for (const listener of listeners) listener();
    },
  };
}

export type ChatStore = ReturnType<typeof createChatStore>;
