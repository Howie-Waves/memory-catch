import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { PageWatchState } from '@memory-catch/contract';
import { fakeBridge, hoursAgo, makeDetail, makeItem } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { ThisPage } from './view/ThisPage';

const tab = { tabId: 5, windowId: 1, title: 'Tokio 教程', url: 'https://tokio.rs/tutorial', active: true };
const showing = (state: PageWatchState, secondsLeft: number | null = null) => ({ getActiveTab: () => ({ tab, state, secondsLeft }) });

describe('ThisPage', () => {
  it('counts down until the page is remembered, and saves it right away when asked', async () => {
    const catchTabs = vi.fn(async () => ({ captured: 1, closed: 0, queued: false, sessionId: 1 }));
    renderPage(<ThisPage />, { surface: 'sidepanel', bridge: fakeBridge({ ...showing('reading', 11.4), catchTabs }) });
    expect(await screen.findByText('再看 12 秒就会记住')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '现在保存' }));
    await waitFor(() => expect(catchTabs).toHaveBeenCalledWith(expect.objectContaining({ tabIds: [5], close: false, source: 'tab' })));
    expect(await screen.findByText('已保存')).toBeTruthy();
  });

  it('shows what is known about a saved page, and what else was read about it', async () => {
    const known = makeItem(7, { title: 'Tokio 教程', lastCapturedAt: hoursAgo(3) });
    renderPage(<ThisPage />, {
      surface: 'sidepanel',
      bridge: fakeBridge(showing('reading', 5)),
      api: {
        pageContext: vi.fn(async () => ({ item: known, related: [{ item: makeItem(8, { title: 'Pin 与 Waker' }), score: 0.9 }], excluded: false })),
        getItem: vi.fn(async () => makeDetail(7, { summary: '讲怎么写异步程序' })),
      },
    });
    expect(await screen.findByText('已保存，3 小时前看过')).toBeTruthy();
    expect(await screen.findByText('讲怎么写异步程序')).toBeTruthy();
    expect(screen.getByText('Pin 与 Waker')).toBeTruthy();
    expect(screen.getByRole('link', { name: '就这页提问' }).getAttribute('href')).toBe('/chat?item=7');
  });

  it('is clear about pages it leaves alone', async () => {
    renderPage(<ThisPage />, { surface: 'sidepanel', bridge: fakeBridge(showing('excluded')) });
    expect(await screen.findByText('这类页面不会自动记住')).toBeTruthy();
  });

  it('needs the extension', async () => {
    renderPage(<ThisPage />, { surface: 'sidepanel' });
    expect(await screen.findByText('浏览器扩展还没连接')).toBeTruthy();
  });
});
