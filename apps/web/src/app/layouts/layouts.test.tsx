import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConnectedExtension } from '@memory-catch/contract';
import { fakeBridge, health, makeItem, makeResults, makeStats, makeTopic, settings } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { AppLayout } from './AppLayout';
import { SidePanelLayout } from './SidePanelLayout';

const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.body, { key, ...more });

describe('AppLayout', () => {
  it('jumps anywhere from the keyboard', async () => {
    const search = vi.fn(async () => makeResults({ hits: [{ item: makeItem(3, { title: 'Rust 所有权' }), score: 1, snippet: null, highlights: [], matchedBy: ['keyword'] }], terms: ['rust'] }));
    const listTopics = vi.fn(async () => ({ topics: [makeTopic(4, { name: 'Rust 异步' })], unsorted: 0, available: true, updatedAt: null }));
    const { address } = renderPage(<AppLayout />, { api: { search, listTopics } });
    press('k', { metaKey: true });
    const box = await screen.findByRole('combobox', { name: '搜索页面、主题，或输入命令' });
    fireEvent.change(box, { target: { value: 'rust' } });
    const list = within(screen.getByRole('listbox'));
    expect(await list.findByRole('group', { name: '页面' })).toBeTruthy();
    expect(list.getByRole('group', { name: '主题' }).textContent).toContain('Rust 异步');
    // the best match is chosen already
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(address()).toBe('/items/3?hl=rust'));
  });

  it('runs commands by name', async () => {
    const updateSettings = vi.fn(async () => settings);
    renderPage(<AppLayout />, { api: { updateSettings } });
    press('/');
    const box = await screen.findByRole('combobox', { name: '搜索页面、主题，或输入命令' });
    fireEvent.change(box, { target: { value: '暂停' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText('已暂停，这段时间看的页面不会被记住')).toBeTruthy();
    expect(updateSettings).toHaveBeenCalledWith({ capture: { pausedUntil: expect.any(String) } });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('lists its shortcuts, and leaves the keys alone while the user types', async () => {
    renderPage(<AppLayout />);
    press('?');
    expect(await screen.findByRole('heading', { name: '键盘快捷键' })).toBeTruthy();
    // with a dialog open, single letters do nothing
    press('c');
    expect(screen.getByRole('heading', { name: '键盘快捷键' })).toBeTruthy();
  });

  it('says the one thing that matters about the service', async () => {
    const working = { api: { stats: vi.fn(async () => makeStats(3, { jobs: { queued: 2, running: 1, failed: 0 } })) }, bridge: fakeBridge({}) };
    renderPage(<AppLayout />, working);
    expect(await screen.findByText('正在处理 3 项')).toBeTruthy();
  });

  it('says so when the model cannot be reached', async () => {
    renderPage(<AppLayout />, { api: { health: vi.fn(async () => ({ ...health, llm: { ...health.llm, reachable: false } })) }, bridge: fakeBridge({}) });
    expect((await screen.findByRole('link', { name: '模型连不上，恢复后自动继续' })).getAttribute('href')).toBe('/settings/models');
  });

  it('asks about a browser it does not know, wherever the user is', async () => {
    const waiting: ConnectedExtension = { id: 'e2', browser: 'Microsoft Edge', state: 'waiting', since: '2026-12-01T00:00:00.000Z', lastSeenAt: null, outdated: false };
    const answerExtension = vi.fn(async () => ({ extensions: [{ ...waiting, state: 'blocked' as const }] }));
    renderPage(<AppLayout />, { api: { listExtensions: vi.fn(async () => ({ extensions: [waiting] })), answerExtension } });
    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('Microsoft Edge 里的扩展想连接 Memory-Catch');
    fireEvent.click(within(banner).getByRole('button', { name: '拒绝' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(answerExtension).toHaveBeenCalledWith('e2', false);
  });

  it('remembers that the sidebar was folded', async () => {
    renderPage(<AppLayout />);
    expect(await screen.findByText('资料库')).toBeTruthy();
    act(() => void press('['));
    expect(await screen.findByRole('button', { name: '展开侧栏' })).toBeTruthy();
    expect(localStorage.getItem('memory-catch.sidebar.folded')).toBe('true');
  });
});

describe('SidePanelLayout', () => {
  it('has four short tabs', async () => {
    const { address } = renderPage(<SidePanelLayout />, { surface: 'sidepanel', bridge: fakeBridge({}) });
    const tabs = within(await screen.findByRole('tablist'));
    expect(tabs.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['这一页', '对话', '收纳', '搜索']);
    fireEvent.click(tabs.getByRole('tab', { name: '搜索' }));
    await waitFor(() => expect(address()).toBe('/search'));
  });
});
