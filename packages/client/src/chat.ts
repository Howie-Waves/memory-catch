import type { AgentAction, ChatEvent, ChatRequestInput, ConversationDetail, UIMessage } from '@memory-catch/contract';
import { errorFromResponse, type Http } from './http';
import { parseSSE } from './sse';

/** Sends a chat message and yields the server's stream of ChatEvents. */
export async function* streamChat(http: Http, request: ChatRequestInput, opts: { signal?: AbortSignal } = {}): AsyncGenerator<ChatEvent> {
  const response = await http.raw('POST', '/chat', { json: request, accept: 'text/event-stream', signal: opts.signal });
  if (!response.ok) throw await errorFromResponse(response);
  if (!response.body) return;
  for await (const message of parseSSE(response.body)) {
    yield JSON.parse(message.data) as ChatEvent;
  }
}

// ---- framework-agnostic chat state ---------------------------------------

export interface ChatState {
  conversationId: string | null;
  messages: UIMessage[];
  streaming: boolean;
  error: { code: string; message: string } | null;
}

export const initialChatState: ChatState = { conversationId: null, messages: [], streaming: false, error: null };

export type ChatAction =
  /** `retry`: the last question is asked again, so it and its answer give way to the new turn. */
  | { type: 'send'; text: string; localId: string; createdAt: string; retry?: boolean }
  | { type: 'event'; event: ChatEvent }
  | { type: 'load'; conversation: ConversationDetail }
  | { type: 'action_updated'; action: AgentAction }
  | { type: 'abort' }
  | { type: 'reset' };

function updateLastAssistant(state: ChatState, update: (message: UIMessage) => UIMessage): ChatState {
  const index = state.messages.findLastIndex((m) => m.role === 'assistant');
  if (index < 0) return state;
  const messages = state.messages.slice();
  messages[index] = update(messages[index]!);
  return { ...state, messages };
}

function emptyAssistant(id: string, createdAt: string): UIMessage {
  return { id, role: 'assistant', text: '', createdAt, citations: [], actions: [], toolTrace: [], status: 'streaming', error: null };
}

/**
 * Pure reducer turning user actions and server ChatEvents into renderable
 * state. Any UI framework can drive it (React useReducer, Vue, Svelte stores…).
 */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'reset':
      return initialChatState;
    case 'load':
      return { conversationId: action.conversation.id, messages: action.conversation.messages, streaming: false, error: null };
    case 'send':
      return {
        ...state,
        streaming: true,
        error: null,
        messages: [
          ...(action.retry ? state.messages.slice(0, state.messages.findLastIndex((m) => m.role === 'user')) : state.messages),
          {
            id: action.localId,
            role: 'user',
            text: action.text,
            createdAt: action.createdAt,
            citations: [],
            actions: [],
            toolTrace: [],
            status: 'complete',
            error: null,
          },
          emptyAssistant(`pending-${action.localId}`, action.createdAt),
        ],
      };
    case 'abort':
      if (!state.streaming) return state;
      return {
        ...updateLastAssistant(state, (m) => (m.status === 'streaming' ? { ...m, status: 'aborted' } : m)),
        streaming: false,
      };
    case 'action_updated':
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.actions.some((a) => a.id === action.action.id)
            ? { ...m, actions: m.actions.map((a) => (a.id === action.action.id ? action.action : a)) }
            : m,
        ),
      };
    case 'event':
      return applyEvent(state, action.event);
  }
}

function applyEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case 'start': {
      const messages = state.messages.slice();
      const assistantIndex = messages.findLastIndex((m) => m.role === 'assistant');
      const userIndex = messages.findLastIndex((m) => m.role === 'user');
      if (userIndex >= 0) messages[userIndex] = { ...messages[userIndex]!, id: event.userMessageId };
      if (assistantIndex >= 0) messages[assistantIndex] = { ...messages[assistantIndex]!, id: event.assistantMessageId };
      return { ...state, conversationId: event.conversationId, messages };
    }
    case 'text_delta':
      return updateLastAssistant(state, (m) => ({ ...m, text: m.text + event.delta }));
    case 'narration':
      return updateLastAssistant(state, (m) => ({
        ...m,
        text: m.text.endsWith(event.text) ? m.text.slice(0, m.text.length - event.text.length).trimEnd() : m.text,
        toolTrace: [...m.toolTrace, { id: `note-${m.toolTrace.length}`, name: 'note', label: event.text.trim(), ok: true, summary: null }],
      }));
    case 'tool_start':
      return updateLastAssistant(state, (m) => ({
        ...m,
        toolTrace: [...m.toolTrace, { id: event.id, name: event.name, label: event.label, ok: null, summary: null }],
      }));
    case 'tool_end':
      return updateLastAssistant(state, (m) => ({
        ...m,
        toolTrace: m.toolTrace.map((t) => (t.id === event.id ? { ...t, ok: event.ok, summary: event.summary } : t)),
      }));
    case 'citations':
      return updateLastAssistant(state, (m) => ({ ...m, citations: event.items }));
    case 'action':
      return updateLastAssistant(state, (m) => ({ ...m, actions: [...m.actions, event.action] }));
    case 'error': {
      const next = updateLastAssistant(state, (m) =>
        m.status === 'streaming' ? { ...m, status: 'error', error: { code: event.code, message: event.message } } : m,
      );
      return { ...next, error: { code: event.code, message: event.message } };
    }
    case 'done':
      return { ...updateLastAssistant(state, () => event.message), streaming: false };
  }
}
