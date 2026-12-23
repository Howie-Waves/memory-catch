import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { daysAgo, hoursAgo, makeItem, makeResults, makeStats, makeTopic, makeVisit } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { HomePage } from './view/HomePage';

const sectionOf = (title: string | RegExp) => within(screen.getByRole('heading', { name: title }).closest('section')!);

describe('HomePage', () => {
  it('shows the last day of reading, what deserves another look, and what the user is busy with', async () => {
    let later = false;
    const snoozeItem = vi.fn(async () => {
      later = true;
      return { ok: true as const };
    });
    renderPage(<HomePage />, {
      api: {
        stats: vi.fn(async () => makeStats(2, { history: 1234 })),
        listItems: vi.fn(async () => ({
          items: [makeItem(1, { title: '昨天读的', lastCapturedAt: daysAgo(1) }), makeItem(2, { title: '更早读的', lastCapturedAt: daysAgo(4) })],
          nextCursor: null,
        })),
        resurface: vi.fn(async () => ({ items: later ? [] : [{ item: makeItem(8, { title: 'KV Cache 量化' }), because: { id: 1, title: '昨天读的' } }] })),
        listTopics: vi.fn(async () => ({
          topics: [makeTopic(1, { name: 'Rust 异步' }), makeTopic(2, { name: '很久没看的', weekly: [3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })],
          unsorted: 0,
          available: true,
          updatedAt: null,
        })),
        activity: vi.fn(async () => ({ days: [{ day: daysAgo(1).slice(0, 10), read: 2, saved: 1 }, { day: hoursAgo(0).slice(0, 10), read: 0, saved: 0 }] })),
        snoozeItem,
      },
    });

    expect(await screen.findByRole('heading', { name: '昨天看过' })).toBeTruthy();
    expect(sectionOf('昨天看过').getByText('昨天读的')).toBeTruthy();
    expect(screen.queryByText('更早读的')).toBeNull();

    expect(await screen.findByText('你最近在看《昨天读的》')).toBeTruthy();
    fireEvent.click(sectionOf('值得再看').getByRole('button', { name: '以后再说' }));
    await waitFor(() => expect(screen.queryByText('KV Cache 量化')).toBeNull());
    expect(snoozeItem).toHaveBeenCalledWith(8);

    // topics without anything new in the last two weeks stay on their own page
    expect(sectionOf('最近在看').getByText('Rust 异步')).toBeTruthy();
    expect(sectionOf('最近在看').queryByText('很久没看的')).toBeNull();
    expect(screen.getByRole('img', { name: '最近 30 天每天记住的页面，共 3 页' })).toBeTruthy();
    expect(screen.getByText('1,234')).toBeTruthy();
  });

  it('explains how to start while there is nothing yet', async () => {
    renderPage(<HomePage />);
    expect(await screen.findByText('还差几步就能用起来')).toBeTruthy();
    expect(screen.queryByText('还没有保存任何页面')).toBeNull(); // the steps say it already
    expect(screen.queryByText('试试')).toBeNull(); // examples would find nothing
    fireEvent.click(screen.getByRole('button', { name: '不再显示' }));
    expect(await screen.findByText('还没有保存任何页面')).toBeTruthy();
  });

  it('finds pages while typing: saved ones, visited ones, or the assistant', async () => {
    const search = vi.fn(async () => makeResults({ hits: [{ item: makeItem(3, { title: 'Tokio 入门' }), score: 1, snippet: null, highlights: [], matchedBy: ['keyword'] }], history: [makeVisit(9, { title: 'Tokio 的官网' })], terms: ['tokio'] }));
    const { address } = renderPage(<HomePage />, { api: { stats: vi.fn(async () => makeStats(1)), search } });
    const box = await screen.findByRole('combobox', { name: '搜索' });
    fireEvent.change(box, { target: { value: 'tokio' } });
    const options = within(await screen.findByRole('listbox'));
    expect((await options.findByRole('group', { name: '页面' })).textContent).toContain('Tokio 入门');
    expect(options.getByRole('group', { name: '浏览历史' }).textContent).toContain('Tokio 的官网');
    expect(options.getByText('问助手「tokio」')).toBeTruthy();

    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(address()).toBe('/items/3?hl=tokio'));
  });
});
