import { describe, expect, it } from 'vitest';
import { translate } from './index';
import { en } from './en';
import { zhCN, type MessageKey } from './zh-CN';

const names = (text: string) => [...new Set([...text.matchAll(/\{(\w+)[|}]/g)].map((match) => match[1]))].sort();

describe('translations', () => {
  it('fill in values and pick the right number', () => {
    expect(translate('en', 'library.pages', { n: 1 })).toBe('1 page');
    expect(translate('en', 'library.pages', { n: 12 })).toBe('12 pages');
    expect(translate('zh-CN', 'chat.openItems', { n: 1 })).toBe('打开这个页面');
    expect(translate('zh-CN', 'chat.openItems', { n: 3 })).toBe('打开这 3 个页面');
    expect(translate('zh-CN', 'omnibox.all', { q: '{n}' })).toBe('搜索「{n}」');
  });

  it('have the same texts with the same values in both languages', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort());
    for (const key of Object.keys(zhCN) as MessageKey[]) expect([key, names(en[key])]).toEqual([key, names(zhCN[key])]);
  });
});
