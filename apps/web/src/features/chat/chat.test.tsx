import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ChatEvent, ChatRequestInput, UIMessage } from '@memory-catch/contract';
import { fakeBridge, health, makeItem, makeTopic } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { ChatPage } from './view/ChatPage';

const answer = (overrides: Partial<UIMessage> = {}): UIMessage => ({
  id: 'a1',
  role: 'assistant',
  text: '应该是这篇 [#7]，**很适合入门**。',
  createdAt: '2026-11-30T05:00:00.000Z',
  citations: [makeItem(7, { title: 'Tokio 教程' })],
  actions: [{ id: 'x', type: 'open_items', itemIds: [7], state: 'proposed' }],
  toolTrace: [{ id: 't1', name: 'search_memories', label: '搜索：Tokio', ok: true, summary: '找到 1 条' }],
  status: 'complete',
  error: null,
  ...overrides,
});

/** A service that answers every question with the same events. */
const answering = (events: ChatEvent[]) =>
  vi.fn(async function* (_request: ChatRequestInput) {
    yield { type: 'start', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1' } satisfies ChatEvent;
    for (const event of events) yield event;
  });

const ask = async (question: string, field = '问我任何关于你收藏的问题…') => {
  const box = await screen.findByRole('textbox', { name: field });
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
};
const page = { path: '/chat', route: '/chat/:id?' };

describe('ChatPage', () => {
  it('streams an answer with its steps, numbered sources and something to do', async () => {
    const chat = answering([
      { type: 'tool_start', id: 't1', name: 'search_memories', label: '搜索：Tokio' },
      { type: 'tool_end', id: 't1', ok: true, summary: '找到 1 条' },
      { type: 'text_delta', delta: '应该是这篇 [#7]，**很适合入门**。' },
      { type: 'citations', items: answer().citations },
      { type: 'action', action: answer().actions[0]! },
      { type: 'done', message: answer() },
    ]);
    const { address } = renderPage(<ChatPage />, { api: { chat }, ...page });
    await ask('那篇讲 Tokio 的文章');

    expect(await screen.findByText('那篇讲 Tokio 的文章')).toBeTruthy();
    expect((await screen.findByText('很适合入门')).tagName).toBe('STRONG');
    await waitFor(() => expect(address()).toBe('/chat/c1'));
    // the steps are folded away once the answer is there
    expect(screen.getByText('查了 1 步').closest('details')!.open).toBe(false);
    // sources are numbered in the order of the answer; the ids of the library never show
    expect(screen.getByRole('link', { name: '1' }).getAttribute('href')).toBe('/items/7');
    expect(document.body.textContent).not.toContain('#7');
    expect(within(screen.getByRole('region', { name: '引用的页面' })).getByText('Tokio 教程')).toBeTruthy();
    expect(screen.getByRole('button', { name: '打开这个页面' })).toBeTruthy();
    expect(chat).toHaveBeenCalledWith(expect.objectContaining({ message: '那篇讲 Tokio 的文章' }), expect.anything());
    expect(chat.mock.calls[0]![0].context).toMatchObject({ surface: 'app', extension: 'missing' });
  });

  it('asks the last question again after an error', async () => {
    let broken = true;
    const chat = vi.fn(async function* (_request: ChatRequestInput): AsyncGenerator<ChatEvent> {
      yield { type: 'start', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1' };
      if (broken) yield { type: 'error', code: 'llm_error', message: '模型服务没有回应' };
      else yield { type: 'done', message: answer({ text: '这次答上来了。', citations: [], actions: [], toolTrace: [] }) };
    });
    renderPage(<ChatPage />, { api: { chat }, ...page });
    await ask('在吗');
    expect(await screen.findByText('模型服务没有回应')).toBeTruthy();
    expect(screen.getByRole('link', { name: '去配置' }).getAttribute('href')).toBe('/settings/models');
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: '重新回答' }));
    expect(await screen.findByText('这次答上来了。')).toBeTruthy();
    expect(screen.queryByText('模型服务没有回应')).toBeNull();
    expect(chat.mock.calls[1]![0]).toMatchObject({ conversationId: 'c1', retry: true });
  });

  it('proposes questions about what the user has been reading', async () => {
    const chat = answering([{ type: 'done', message: answer({ text: '好的。', citations: [], actions: [], toolTrace: [] }) }]);
    const listTopics = vi.fn(async () => ({ topics: [makeTopic(1, { name: 'Rust 异步' })], unsorted: 0, available: true, updatedAt: null }));
    renderPage(<ChatPage />, { api: { chat, listTopics }, ...page });
    fireEvent.click(await screen.findByRole('button', { name: '总结一下我看过的「Rust 异步」' }));
    expect(await screen.findByText('好的。')).toBeTruthy();
    expect(chat.mock.calls[0]![0].message).toBe('总结一下我看过的「Rust 异步」');
  });

  it('talks about one page, and tells the assistant which', async () => {
    const chat = answering([{ type: 'done', message: answer({ text: '讲的是异步。', citations: [], actions: [], toolTrace: [] }) }]);
    renderPage(<ChatPage />, { api: { chat, getItem: vi.fn(async () => ({ ...makeItem(7, { title: 'Tokio 教程' }) }) as never) }, path: '/chat?item=7', route: '/chat/:id?' });
    expect(await screen.findByText('Tokio 教程')).toBeTruthy();
    await ask('讲了什么', '就这页提问…');
    expect(await screen.findByText('讲的是异步。')).toBeTruthy();
    expect(chat.mock.calls[0]![0].context?.focus).toEqual({ type: 'item', id: 7 });
  });

  it('closes tabs only after the user agreed, and only the chosen ones', async () => {
    const tabs = [
      { tabId: 11, windowId: 1, title: '论文', url: 'https://arxiv.org/abs/1', active: false },
      { tabId: 12, windowId: 1, title: '购物', url: 'https://shop.example.com', active: false },
    ];
    const chat = answering([
      { type: 'done', message: answer({ text: '可以收起这些。', citations: [], toolTrace: [], actions: [{ id: 'y', type: 'catch_tabs', tabs, closeAfter: true, state: 'proposed' }] }) },
    ]);
    const catchTabs = vi.fn(async (params: { tabIds: number[] }) => ({ captured: params.tabIds.length, closed: params.tabIds.length, queued: false, sessionId: 1 }));
    const reportAction = vi.fn(async () => ({}) as never);
    renderPage(<ChatPage />, { api: { chat, reportAction }, bridge: fakeBridge({ getOpenTabs: () => ({ tabs }), catchTabs }), ...page });
    await ask('把标签页收起来');
    fireEvent.click(await screen.findByRole('checkbox', { name: '论文' }));
    expect(catchTabs).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '收纳选中的 1 个标签页' }));
    await waitFor(() => expect(catchTabs).toHaveBeenCalledWith(expect.objectContaining({ tabIds: [12], close: true, source: 'agent' })));
    await waitFor(() => expect(reportAction).toHaveBeenCalledWith('c1', 'y', { state: 'done', result: '已收纳 1 个标签页' }));
    expect(chat.mock.calls[0]![0].context?.openTabs).toHaveLength(2);
  });

  it('says when there is no model to talk to', async () => {
    renderPage(<ChatPage />, { api: { health: vi.fn(async () => ({ ...health, llm: { ...health.llm, configured: false } })) }, ...page });
    expect(await screen.findByText(/还没有配置模型/)).toBeTruthy();
  });
});
