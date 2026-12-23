import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { PatchItemRequest } from '@memory-catch/contract';
import { makeDetail } from '../../test/fixtures';
import { renderPage } from '../../test/render';
import { ItemPage } from './view/ItemPage';

const item = makeDetail(3, {
  title: '渲染笔记',
  text: '## 三个原因\n\n- 状态变了\n- 父组件渲染了\n\n```js\nlet a = 1;\n```\n\n状态是最常见的原因。',
  textFormat: 'markdown',
});
const at = (path = '/items/3') => ({ path, route: '/items/:id' });

describe('ItemPage', () => {
  it('shows the structure of the saved text instead of its markers', async () => {
    renderPage(<ItemPage />, { api: { getItem: vi.fn(async () => item) }, ...at() });
    expect(await screen.findByRole('heading', { name: '三个原因' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(expect.arrayContaining(['状态变了', '父组件渲染了']));
    expect(document.body.textContent).not.toContain('##');
  });

  it('marks what was searched for and steps through it', async () => {
    const { address } = renderPage(<ItemPage />, { api: { getItem: vi.fn(async () => item) }, ...at('/items/3?hl=状态') });
    expect(await screen.findByText('标出 2 处')).toBeTruthy();
    expect(document.querySelectorAll('mark')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: '下一处' }));
    expect(screen.getByText('第 1 处')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(address()).toBe('/items/3'));
    expect(document.querySelectorAll('mark')).toHaveLength(0);
  });

  it('keeps notes and tags', async () => {
    const patchItem = vi.fn(async (_id: number, patch: PatchItemRequest) => ({ ...item, ...patch }) as typeof item);
    renderPage(<ItemPage />, { api: { getItem: vi.fn(async () => item), patchItem }, ...at() });
    const note = await screen.findByRole('textbox', { name: '备注' });
    fireEvent.change(note, { target: { value: ' 答辩要用 ' } });
    fireEvent.blur(note);
    expect(await screen.findByText('备注已保存')).toBeTruthy();
    expect(patchItem).toHaveBeenLastCalledWith(3, { note: '答辩要用' });
    const tag = screen.getByRole('combobox', { name: '添加标签' });
    fireEvent.change(tag, { target: { value: '#react' } });
    fireEvent.keyDown(tag, { key: 'Enter' });
    await waitFor(() => expect(patchItem).toHaveBeenLastCalledWith(3, { tags: ['rust', 'react'] }));
  });

  it('says so when the page is gone', async () => {
    renderPage(<ItemPage />, { api: { getItem: vi.fn(async () => Promise.reject(new Error('404'))) }, ...at() });
    expect(await screen.findByText('这个页面不存在，或已经删除')).toBeTruthy();
  });
});
