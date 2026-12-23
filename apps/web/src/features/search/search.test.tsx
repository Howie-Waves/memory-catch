import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { makeItem, makeResults, makeVisit } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { SearchPage } from './view/SearchPage';

const hit = (id: number, title: string, snippet: string | null = null, highlights: [number, number][] = []) => ({ item: makeItem(id, { title }), score: 1, snippet, highlights, matchedBy: ['keyword' as const] });

describe('SearchPage', () => {
  it('says how it understood the words, marks them, and lets a condition be taken back', async () => {
    const search = vi.fn(async () =>
      makeResults({
        hits: [hit(1, 'KV cache 压缩', '一种压缩 KV cache 的方法', [[5, 13]])],
        history: [makeVisit(5, { title: '只看过的页面' })],
        interpretation: {
          text: 'KV cache',
          from: '2026-12-14T00:00:00.000Z',
          to: '2026-12-21T00:00:00.000Z',
          kinds: ['paper'],
          domain: null,
          tags: [],
          parts: [
            { type: 'time', label: '上周', match: '上周' },
            { type: 'kind', label: '论文', match: '论文' },
          ],
        },
        terms: ['kv cache'],
      }),
    );
    const { address } = renderPage(<SearchPage />, { api: { search }, path: '/search?q=上周 KV cache 论文', route: '/search' });
    expect(await screen.findByText('已按这些条件筛选')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'KV cache 压缩' }).getAttribute('href')).toBe('/items/1?hl=kv%20cache');
    expect(screen.getAllByText('KV cache').every((mark) => mark.tagName === 'MARK')).toBe(true);
    expect(screen.getByRole('heading', { name: '只浏览过、没有保存' })).toBeTruthy();
    expect(screen.getByText('只看过的页面')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '去掉「上周」这个条件' }));
    await waitFor(() => expect(address()).toBe('/search?q=KV+cache+论文'));
    fireEvent.click(await screen.findByRole('button', { name: '只按原话搜' }));
    await waitFor(() => expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'KV cache 论文', literal: true })));
  });

  it('searches while the user types', async () => {
    const search = vi.fn(async (query: { q: string }) => makeResults({ hits: [hit(1, `关于 ${query.q}`)] }));
    const { address } = renderPage(<SearchPage />, { api: { search }, path: '/search', route: '/search' });
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索' }), { target: { value: 'tokio' } });
    expect(await screen.findByText('关于 tokio')).toBeTruthy();
    expect(address()).toBe('/search?q=tokio');
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('is honest about weak results and offers the assistant when there are none', async () => {
    const search = vi.fn(async (query: { q: string }) => (query.q === '乐谱' ? makeResults({ hits: [hit(2, '吉他入门')], loose: true }) : makeResults()));
    renderPage(<SearchPage />, { api: { search }, path: '/search?q=乐谱', route: '/search' });
    expect(await screen.findByText('没有页面包含全部关键词，下面是意思最接近的。')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索' }), { target: { value: '不存在的东西' } });
    expect(await screen.findByText('没有找到')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: '问助手' }).map((link) => decodeURIComponent(link.getAttribute('href')!))).toContain('/chat?q=不存在的东西');
  });
});
