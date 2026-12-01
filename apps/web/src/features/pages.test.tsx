import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ChatEvent, Settings, Stats } from '@memory-catch/contract';
import { makeItem, renderPage } from '../test/render';
import { LibraryPage } from './library/view/LibraryPage';
import { ChatPage } from './chat/view/ChatPage';
import { SettingsPage } from './settings/view/SettingsPage';

const stats = (total: number): Stats => ({
  items: { total, active: total, archived: 0 },
  sessions: total ? 1 : 0,
  capturedThisWeek: total,
  tabsClosed: total,
  opens: 0,
  jobs: { queued: 0, running: 0, failed: 0 },
  llmConfigured: true,
  embedder: { mode: 'local', state: 'ready', model: 'm', progress: null, message: null },
});

const health = {
  ok: true as const,
  name: 'memory-catch' as const,
  version: '0.1.0',
  apiVersion: 'v1' as const,
  llm: { configured: true, model: 'step-3.5-flash', fake: false, reachable: true },
  embedder: stats(0).embedder,
  items: 2,
};

describe('LibraryPage', () => {
  it('shows capture sessions with their items and the value delivered', async () => {
    renderPage(<LibraryPage />, {
      api: {
        stats: vi.fn(async () => stats(2)),
        health: vi.fn(async () => health),
        facets: vi.fn(async () => ({ kinds: [{ kind: 'article' as const, count: 2 }], tags: [{ tag: 'rust', count: 2 }], domains: [] })),
        listSessions: vi.fn(async () => ({
          sessions: [
            {
              id: 1,
              name: 'Rust 异步资料',
              nameSource: 'ai' as const,
              source: 'window' as const,
              createdAt: '2026-11-30T05:00:00.000Z',
              itemCount: 2,
              preview: [makeItem(1, { title: 'Tokio 入门' }), makeItem(2, { title: 'Pin 与 Waker', processing: { extract: 'done', enrich: 'running', embed: 'pending', error: null } })],
            },
          ],
          nextCursor: null,
        })),
      },
    });
    expect(await screen.findByText('Rust 异步资料')).toBeTruthy();
    expect(screen.getByText('Tokio 入门')).toBeTruthy();
    expect(screen.getByText('处理中')).toBeTruthy(); // item 2 is still being processed
    expect(screen.getByText('已帮你关闭的标签页')).toBeTruthy();
  });

  it('explains how to start when nothing was caught yet', async () => {
    renderPage(<LibraryPage />, {
      api: { stats: vi.fn(async () => stats(0)), health: vi.fn(async () => health), facets: vi.fn(), listSessions: vi.fn() },
    });
    expect(await screen.findByText('还没有收纳任何标签页')).toBeTruthy();
  });
});

describe('ChatPage', () => {
  it('streams an answer with numbered citations, sources and an action card', async () => {
    const events: ChatEvent[] = [
      { type: 'start', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1' },
      { type: 'tool_start', id: 't1', name: 'search_memories', label: '搜索：Tokio' },
      { type: 'tool_end', id: 't1', ok: true, summary: '找到 1 条' },
      { type: 'text_delta', delta: '应该是这篇 [#7]，**很适合入门**。' },
      { type: 'citations', items: [makeItem(7, { title: 'Tokio 教程' })] },
      { type: 'action', action: { id: 'x', type: 'open_items', itemIds: [7], state: 'proposed' } },
    ];
    const chat = vi.fn(async function* () {
      for (const event of events) yield event;
      yield {
        type: 'done' as const,
        message: {
          id: 'a1',
          role: 'assistant' as const,
          text: '应该是这篇 [#7]，**很适合入门**。',
          createdAt: '2026-11-30T05:00:00.000Z',
          citations: [makeItem(7, { title: 'Tokio 教程' })],
          actions: [{ id: 'x', type: 'open_items' as const, itemIds: [7], state: 'proposed' as const }],
          toolTrace: [{ id: 't1', name: 'search_memories', label: '搜索：Tokio', ok: true, summary: '找到 1 条' }],
          status: 'complete' as const,
          error: null,
        },
      };
    });
    renderPage(<ChatPage />, { api: { chat, health: vi.fn(async () => health), getConversation: vi.fn(), listConversations: vi.fn() }, path: '/chat', route: '/chat/:id?' });

    fireEvent.change(await screen.findByLabelText('问我任何关于你收藏的问题…'), { target: { value: '那篇讲 Tokio 的文章' } });
    fireEvent.keyDown(screen.getByLabelText('问我任何关于你收藏的问题…'), { key: 'Enter' });

    expect(await screen.findByText('那篇讲 Tokio 的文章')).toBeTruthy();
    expect(await screen.findByText('很适合入门')).toBeTruthy();
    expect(screen.getByText('搜索：Tokio')).toBeTruthy();
    // the inline chip shows the citation's position, not the raw item id
    const chip = screen.getAllByTitle('Tokio 教程').find((el) => el.textContent === '1');
    expect(chip?.getAttribute('href')).toBe('/items/7');
    expect(screen.queryByText('[#7]', { exact: false })).toBeNull();
    expect(within(screen.getByText('引用的收藏').parentElement!).getByText('Tokio 教程')).toBeTruthy();
    expect(screen.getByRole('button', { name: /打开这 1 个页面/ })).toBeTruthy();
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ message: '那篇讲 Tokio 的文章', context: expect.objectContaining({ surface: 'app' }) }),
      expect.anything(),
    );
  });
});

describe('SettingsPage', () => {
  const settings: Settings = {
    llm: {
      chat: { format: 'openai', baseUrl: 'https://api.stepfun.com/v1', model: 'step-3.5-flash', preset: 'stepfun', hasKey: true, apiKeyHint: '…9f2a' },
      background: null,
      backgroundUsesChat: true,
      outputLanguage: 'zh',
    },
    embedding: { mode: 'local', localModel: 'Xenova/multilingual-e5-small', openai: null },
    capture: { autoRemember: true, dwellSeconds: 20, understandAuto: false, syncHistory: true, excludedDomains: ['mail.google.com'] },
    runtime: { dataDir: '/Users/me/.memory-catch', version: '0.1.0', fakeLlm: false, extensionDir: '/Users/me/memory-catch/apps/extension/dist' },
  };

  it('never shows the stored key and keeps it when saving without a new one', async () => {
    const updateSettings = vi.fn(async () => settings);
    renderPage(<SettingsPage />, {
      api: {
        getSettings: vi.fn(async () => settings),
        updateSettings,
        health: vi.fn(async () => health),
        exportUrl: () => '/api/v1/export',
        openApiUrl: () => '/api/v1/openapi.json',
      },
      path: '/settings',
      route: '/settings',
    });
    expect(await screen.findByText('已保存（…9f2a），留空表示不修改')).toBeTruthy();
    expect((screen.getByDisplayValue('step-3.5-flash') as HTMLInputElement).value).toBe('step-3.5-flash');
    expect(document.body.innerHTML).not.toContain('sk-');

    fireEvent.click(screen.getAllByRole('button', { name: '保存' })[0]!);
    await waitFor(() => expect(updateSettings).toHaveBeenCalled());
    const [update] = updateSettings.mock.calls[0] as unknown as [{ llm: { chat: Record<string, unknown> } }];
    expect(update.llm.chat).toEqual({ format: 'openai', baseUrl: 'https://api.stepfun.com/v1', model: 'step-3.5-flash', preset: 'stepfun' });
  });
});
