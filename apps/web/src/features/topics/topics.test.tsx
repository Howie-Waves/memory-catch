import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { makeItem, makeTopic } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { TopicPage } from './view/TopicPage';
import { TopicsPage } from './view/TopicsPage';

describe('topics', () => {
  it('are listed with their pages and how busy they were', async () => {
    renderPage(<TopicsPage />, {
      api: { listTopics: vi.fn(async () => ({ topics: [makeTopic(4, { name: 'Rust 异步', preview: [makeItem(1, { title: 'Tokio 入门' })] })], unsorted: 7, available: true, updatedAt: null })) },
    });
    expect((await screen.findByRole('link', { name: 'Rust 异步' })).getAttribute('href')).toBe('/topics/4');
    expect(screen.getByText('Tokio 入门')).toBeTruthy();
    expect(screen.getByRole('img', { name: '最近 12 周，每周的页数' })).toBeTruthy();
    expect(screen.getByText('还有 7 页不属于任何主题。')).toBeTruthy();
  });

  it('say why there are none', async () => {
    renderPage(<TopicsPage />, { api: { listTopics: vi.fn(async () => ({ topics: [], unsorted: 0, available: false, updatedAt: null })) } });
    expect(await screen.findByText(/需要打开语义搜索/)).toBeTruthy();
  });

  it('can be renamed', async () => {
    const { preview: _, ...topic } = makeTopic(4, { name: '异步编程 · Rust' });
    const detail = { ...topic, items: [makeItem(1, { title: 'Tokio 入门' })] };
    const renameTopic = vi.fn(async (_id: number, name: string) => ({ ...detail, name }));
    renderPage(<TopicPage />, { api: { getTopic: vi.fn(async () => detail), renameTopic }, path: '/topics/4', route: '/topics/:id' });
    fireEvent.click(await screen.findByRole('button', { name: '重命名' }));
    const field = await screen.findByRole('textbox', { name: '给主题起个名字' });
    expect((field as HTMLInputElement).value).toBe('异步编程 · Rust');
    fireEvent.change(field, { target: { value: 'Rust 异步' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Rust 异步'));
    expect(renameTopic).toHaveBeenCalledWith(4, 'Rust 异步');
    expect(screen.getByRole('link', { name: '问这个主题' }).getAttribute('href')).toBe('/chat?topic=4');
  });
});
