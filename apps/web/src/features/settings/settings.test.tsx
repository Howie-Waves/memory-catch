import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ConnectedExtension } from '@memory-catch/contract';
import { settings } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { SettingsPage } from './view/SettingsPage';

const at = (section: string) => ({ path: `/settings/${section}`, route: '/settings/:section?' });

describe('SettingsPage', () => {
  it('never shows the stored key and keeps it when saving without a new one', async () => {
    const updateSettings = vi.fn(async () => settings);
    renderPage(<SettingsPage />, { api: { updateSettings }, path: '/settings', route: '/settings/:section?' });
    expect(await screen.findByText('已保存（…9f2a），留空表示不改')).toBeTruthy();
    expect((screen.getByDisplayValue('step-3.5-flash') as HTMLInputElement).value).toBe('step-3.5-flash');

    fireEvent.click(screen.getAllByRole('button', { name: '保存' })[0]!);
    await waitFor(() => expect(updateSettings).toHaveBeenCalled());
    const [update] = updateSettings.mock.calls[0] as unknown as [{ llm: { chat: Record<string, unknown> } }];
    expect(update.llm.chat).toEqual({ format: 'openai', baseUrl: 'https://api.stepfun.com/v1', model: 'step-3.5-flash', preset: 'stepfun' });
  });

  it('takes sites in any form and refuses what is none', async () => {
    const updateSettings = vi.fn(async () => settings);
    renderPage(<SettingsPage />, { api: { updateSettings }, ...at('privacy') });
    const field = await screen.findByRole('textbox', { name: '添加网站' });
    fireEvent.change(field, { target: { value: 'https://www.MyBank.com/login' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith({ capture: { excludedDomains: ['mail.google.com', 'mybank.com'] } }));
    fireEvent.change(field, { target: { value: '银行' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));
    expect(await screen.findByText('「银行」不像网站地址')).toBeTruthy();
    expect(updateSettings).toHaveBeenCalledTimes(1);
  });

  it('lets the user decide about a second browser', async () => {
    const waiting: ConnectedExtension = { id: 'e2', browser: 'Microsoft Edge', state: 'waiting', since: '2026-12-01T00:00:00.000Z', lastSeenAt: null, outdated: false };
    const answerExtension = vi.fn(async () => ({ extensions: [{ ...waiting, state: 'allowed' as const }] }));
    renderPage(<SettingsPage />, { api: { listExtensions: vi.fn(async () => ({ extensions: [waiting] })), answerExtension }, ...at('connections') });
    expect(await screen.findByText('等你同意')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '允许' }));
    expect(await screen.findByText('已允许')).toBeTruthy();
    expect(answerExtension).toHaveBeenCalledWith('e2', true);
  });

  it('reads links out of anything that is pasted, and shows them before it imports', async () => {
    const importLinks = vi.fn(async () => ({ added: 1, existing: 1, skipped: 0, conversations: 0 }));
    renderPage(<SettingsPage />, { api: { importLinks }, ...at('data') });
    const field = await screen.findByRole('textbox', { name: '或者直接粘贴一批链接' });
    fireEvent.change(field, { target: { value: 'https://a.example.com | 第一篇\n随便写的一行\n- [第二篇](https://b.example.com/x)' } });
    fireEvent.click(screen.getByRole('button', { name: '识别链接' }));
    expect(await screen.findByText('找到 2 个链接：')).toBeTruthy();
    expect(screen.getByText('第二篇')).toBeTruthy();
    expect(importLinks).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '开始导入' }));
    expect(await screen.findByText('新增 1 页，1 页已经有了，跳过 0 个')).toBeTruthy();
    expect(importLinks).toHaveBeenCalledWith(expect.objectContaining({ fetchContent: true, links: [expect.objectContaining({ url: 'https://a.example.com', title: '第一篇' }), expect.objectContaining({ url: 'https://b.example.com/x' })] }));
  });

  it('erases everything only when the word is typed', async () => {
    const wipe = vi.fn(async () => ({ ok: true as const }));
    renderPage(<SettingsPage />, { api: { wipe }, ...at('data') });
    fireEvent.click(await screen.findByRole('button', { name: '清空全部数据' }));
    const field = await screen.findByRole('textbox', { name: '清空' });
    const confirm = screen.getAllByRole('button', { name: '清空全部数据' }).at(-1) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(field, { target: { value: '清空' } });
    fireEvent.click(confirm);
    expect(await screen.findByText('数据已清空')).toBeTruthy();
    expect(wipe).toHaveBeenCalledTimes(1);
  });
});
