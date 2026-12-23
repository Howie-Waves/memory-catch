import { describe, expect, it, vi } from 'vitest';
import type { ChatEvent, ChatRequestInput, ConversationDetail, UIMessage } from '@memory-catch/contract';
import { createChatStore } from './chat-store';

const message = (id: string, role: UIMessage['role'], text: string, status: UIMessage['status'] = 'complete'): UIMessage => ({
  id,
  role,
  text,
  createdAt: '2026-12-01T00:00:00.000Z',
  citations: [],
  actions: [],
  toolTrace: [],
  status,
  error: null,
});
const start = (conversationId: string, n = 1): ChatEvent => ({ type: 'start', conversationId, userMessageId: `u${n}`, assistantMessageId: `a${n}` });
const conversation = (id: string, messages: UIMessage[]): ConversationDetail => ({ id, title: 't', createdAt: 'x', updatedAt: 'x', messageCount: messages.length, focus: null, messages });

/** A stream the test feeds by hand. */
function fakeStream() {
  const requests: ChatRequestInput[] = [];
  const signals: AbortSignal[] = [];
  let push: (event: ChatEvent | 'end' | Error) => void = () => undefined;
  const store = (onChange?: (id: string) => void) =>
    createChatStore({
      onChange,
      stream: async function* (request, { signal }) {
        requests.push(request);
        signals.push(signal);
        const queue: (ChatEvent | 'end' | Error)[] = [];
        let wake: () => void = () => undefined;
        push = (event) => {
          queue.push(event);
          wake();
        };
        for (;;) {
          while (!queue.length) await new Promise<void>((resolve) => (wake = resolve));
          const next = queue.shift()!;
          if (next === 'end') return;
          if (next instanceof Error) throw next;
          yield next;
        }
      },
    });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    store,
    requests,
    signals,
    push: async (...events: (ChatEvent | 'end' | Error)[]) => {
      await tick(); // the stream is opened a moment after sending
      for (const event of events) {
        push(event);
        await tick();
      }
    },
  };
}

describe('createChatStore', () => {
  it('gives a new conversation its id and leaves room for the next one', async () => {
    const changed = vi.fn();
    const { store: create, requests, push } = fakeStream();
    const store = create(changed);
    const started = vi.fn();
    const sent = store.send(null, ' 找 RAG ', { onStarted: started, context: async () => ({ surface: 'app' }) });
    expect(store.state(null)).toMatchObject({ streaming: true, messages: [{ role: 'user', text: '找 RAG' }, { role: 'assistant', status: 'streaming' }] });
    // a second question has to wait for the first
    await store.send(null, '再来');
    await push(start('c1'), { type: 'text_delta', delta: '找到' });
    expect(requests).toEqual([{ conversationId: undefined, message: '找 RAG', context: { surface: 'app' } }]);
    expect(started).toHaveBeenCalledExactlyOnceWith('c1');
    expect(store.state(null).messages).toEqual([]);
    expect(store.state('c1').messages.at(-1)!.text).toBe('找到');
    expect(store.busy('c1')).toBe(true);

    await push({ type: 'done', message: message('a1', 'assistant', '找到了') }, 'end');
    await sent;
    expect(store.state('c1')).toMatchObject({ streaming: false, conversationId: 'c1' });
    expect(store.state('c1').messages.map((m) => m.text)).toEqual(['找 RAG', '找到了']);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('keeps writing while another conversation is loaded, and never lets an older copy replace what it knows', async () => {
    const { store: create, push } = fakeStream();
    const store = create();
    const sent = store.send(null, '问');
    await push(start('c1'), { type: 'text_delta', delta: '答' });
    store.load(conversation('c2', [message('x', 'user', '别的')]));
    store.load(conversation('c1', [message('u1', 'user', '问')]));
    await push({ type: 'text_delta', delta: '案' });
    expect(store.state('c1').messages.at(-1)!.text).toBe('答案');
    expect(store.state('c2').messages).toHaveLength(1);
    await push('end');
    await sent;
    // the stream ended without "done"
    expect(store.state('c1').messages.at(-1)).toMatchObject({ status: 'aborted', text: '答案' });
    store.load(conversation('c1', [message('u1', 'user', '问')]));
    expect(store.state('c1').messages).toHaveLength(2);
    store.load(conversation('c1', [message('u1', 'user', '问'), message('a1', 'assistant', '答案。')]));
    expect(store.state('c1').messages.at(-1)!.text).toBe('答案。');
  });

  it('stops: the request is cancelled and later events are ignored', async () => {
    const { store: create, push, signals } = fakeStream();
    const store = create();
    const sent = store.send(null, '问');
    await push(start('c1'), { type: 'text_delta', delta: '一半' });
    store.stop('c1');
    expect(signals[0]!.aborted).toBe(true);
    await push({ type: 'text_delta', delta: '不该出现' }, 'end');
    await sent;
    expect(store.state('c1')).toMatchObject({ streaming: false });
    expect(store.state('c1').messages.at(-1)).toMatchObject({ text: '一半', status: 'aborted' });
  });

  it('shows a broken connection as an error, and asks the last question again', async () => {
    const { store: create, push, requests } = fakeStream();
    const store = create();
    const sent = store.send(null, '问');
    await push(start('c1'), new Error('连接断了'));
    await sent;
    expect(store.state('c1').messages.at(-1)).toMatchObject({ status: 'error', error: { code: 'network', message: '连接断了' } });
    expect(store.busy('c1')).toBe(false);

    const again = store.retry('c1');
    expect(store.state('c1').messages.map((m) => [m.role, m.status])).toEqual([['user', 'complete'], ['assistant', 'streaming']]);
    await push(start('c1', 2), { type: 'done', message: message('a2', 'assistant', '好了') }, 'end');
    await again;
    expect(requests[1]).toMatchObject({ conversationId: 'c1', message: '问', retry: true });
    expect(store.state('c1').messages.map((m) => m.text)).toEqual(['问', '好了']);
  });

  it('forgets a deleted conversation, even while it is being answered', async () => {
    const { store: create, push, signals } = fakeStream();
    const store = create();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const sent = store.send(null, '问');
    await push(start('c1'));
    store.forget('c1');
    expect(signals[0]!.aborted).toBe(true);
    await push({ type: 'text_delta', delta: 'x' }, 'end');
    await sent;
    expect(store.state('c1').messages).toEqual([]);
    off();
    listener.mockClear();
    store.load(conversation('c2', []));
    store.clear();
    expect(listener).not.toHaveBeenCalled();
    expect(store.state('c2').messages).toEqual([]);
  });
});
