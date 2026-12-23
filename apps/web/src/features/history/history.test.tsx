import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { daysAgo, makeVisit, settings } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { HistoryPage } from './view/HistoryPage';

const entries = [
  makeVisit(1, { title: '昨天的新闻', lastVisitAt: daysAgo(1), visitCount: 3 }),
  makeVisit(2, { title: '已经保存的', lastVisitAt: daysAgo(1), itemId: 12 }),
  makeVisit(3, { title: '上周的文档', domain: 'docs.example.com', lastVisitAt: daysAgo(9) }),
];
const listHistory = () => vi.fn(async () => ({ entries, nextCursor: null, total: 3 }));

describe('HistoryPage', () => {
  it('lists visited pages by day and saves one of them', async () => {
    const saveHistory = vi.fn(async (ids: number[]) => ({ sessionId: 1, results: ids.map((id) => ({ url: `https://news.example.com/${id}`, itemId: 40, status: 'created' })) }) as never);
    renderPage(<HistoryPage />, { api: { listHistory: listHistory(), saveHistory } });
    const yesterday = await screen.findByRole('region', { name: '昨天' });
    expect(yesterday.textContent).toContain('昨天的新闻');
    expect(yesterday.textContent).toContain('看过 3 次');
    expect(screen.getByRole('link', { name: '已保存' }).getAttribute('href')).toBe('/items/12');
    fireEvent.click(screen.getAllByRole('button', { name: '保存' })[0]!);
    expect(await screen.findByText('已保存 1 页，正在后台抓取正文')).toBeTruthy();
    expect(saveHistory).toHaveBeenCalledWith([1]);
  });

  it('forgets a site for good, but only after asking', async () => {
    const forgetHistory = vi.fn(async () => ({ removed: 2 }));
    renderPage(<HistoryPage />, { api: { listHistory: listHistory(), forgetHistory } });
    await screen.findByText('昨天的新闻');
    fireEvent.click(screen.getAllByRole('button', { name: '更多' })[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: '不再记录 news.example.com' }));
    expect(await screen.findByText('不再记录 news.example.com？')).toBeTruthy();
    expect(forgetHistory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '不再记录' }));
    await waitFor(() => expect(forgetHistory).toHaveBeenCalledWith({ domain: 'news.example.com', exclude: true }));
    expect(await screen.findByText('已删除 2 条记录')).toBeTruthy();
  });

  it('says so when the history is not being read', async () => {
    renderPage(<HistoryPage />, { api: { listHistory: listHistory(), getSettings: vi.fn(async () => ({ ...settings, capture: { ...settings.capture, syncHistory: false } })) } });
    expect(await screen.findByText(/现在没有同步浏览历史/)).toBeTruthy();
  });
});
