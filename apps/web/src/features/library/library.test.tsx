import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { daysAgo, makeItem, makeStats } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { LibraryPage } from './view/LibraryPage';

const items = [
  makeItem(1, { title: 'Tokio 入门', lastCapturedAt: daysAgo(0) }),
  makeItem(2, { title: 'Pin 与 Waker', lastCapturedAt: daysAgo(0), processing: { extract: 'done', enrich: 'running', embed: 'pending', error: null } }),
  makeItem(3, { title: 'Sparse Attention', kind: 'paper', lastCapturedAt: daysAgo(1) }),
];
const api = () => ({
  stats: vi.fn(async () => makeStats(3)),
  facets: vi.fn(async () => ({ kinds: [{ kind: 'article' as const, count: 2 }, { kind: 'paper' as const, count: 1 }], tags: [{ tag: 'rust', count: 2 }], domains: [] })),
  listItems: vi.fn(async () => ({ items, nextCursor: null })),
});

describe('LibraryPage', () => {
  it('lists pages by day and says which are still being worked on', async () => {
    renderPage(<LibraryPage />, { api: api() });
    const today = await screen.findByRole('region', { name: '今天' });
    expect(today.textContent).toContain('Tokio 入门');
    expect(today.textContent).toContain('处理中');
    expect(today.textContent).not.toContain('Sparse Attention');
    expect(screen.getByRole('region', { name: '昨天' }).textContent).toContain('Sparse Attention');
  });

  it('is operated with the keyboard: pick pages, archive them, take it back', async () => {
    const bulkItems = vi.fn(async (request: { ids: number[] }) => ({ affected: request.ids.length }));
    renderPage(<LibraryPage />, { api: { ...api(), bulkItems } });
    await screen.findByText('Tokio 入门');
    for (const key of ['j', 'x', 'j', 'x']) fireEvent.keyDown(document.body, { key });
    expect(screen.getByText('已选 2 条')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'e' });
    expect(await screen.findByText('已归档 2 条')).toBeTruthy();
    expect(bulkItems).toHaveBeenLastCalledWith({ ids: [1, 2], action: 'archive' });
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => expect(bulkItems).toHaveBeenLastCalledWith({ ids: [1, 2], action: 'unarchive' }));
  });

  it('asks before it deletes', async () => {
    const bulkItems = vi.fn(async () => ({ affected: 1 }));
    renderPage(<LibraryPage />, { api: { ...api(), bulkItems } });
    await screen.findByText('Tokio 入门');
    fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]!);
    expect(await screen.findByText('删除 1 条？')).toBeTruthy();
    expect(bulkItems).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('删除 1 条？')).toBeNull());
    expect(bulkItems).not.toHaveBeenCalled();
  });

  it('keeps the filters in the address', async () => {
    const fake = api();
    const { address } = renderPage(<LibraryPage />, { api: fake, path: '/?origin=auto' });
    fireEvent.click(await screen.findByRole('button', { name: /^论文/ }));
    await waitFor(() => expect(address()).toBe('/?kind=paper&origin=auto'));
    await waitFor(() => expect(fake.listItems).toHaveBeenLastCalledWith(expect.objectContaining({ kind: ['paper'], origin: ['auto'], status: 'active' })));
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
    await waitFor(() => expect(address()).toBe('/'));
  });

  it('shows the batches in which pages were saved', async () => {
    const listSessions = vi.fn(async () => ({
      sessions: [{ id: 1, name: 'Rust 异步资料', nameSource: 'ai' as const, source: 'window' as const, createdAt: daysAgo(1), itemCount: 8, preview: items.slice(0, 2) }],
      nextCursor: null,
    }));
    renderPage(<LibraryPage />, { api: { ...api(), listSessions }, path: '/?view=sessions' });
    expect((await screen.findByRole('link', { name: 'Rust 异步资料' })).getAttribute('href')).toBe('/sessions/1');
    expect(screen.getByText('Tokio 入门')).toBeTruthy();
    expect(screen.getByText('查看全部 8 页')).toBeTruthy();
  });

  it('explains how to start when nothing was saved yet', async () => {
    renderPage(<LibraryPage />);
    expect(await screen.findByText('还没有保存任何页面')).toBeTruthy();
  });
});
