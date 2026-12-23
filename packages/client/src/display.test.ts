import { describe, expect, it } from 'vitest';
import { clockTime, dayLabel, dayOf, formatBytes, groupByDay, parseBookmarksHtml, parseLinkList, readingMinutes, relativeTime, sessionDisplayName, splitTerms } from './index';

/** A moment in the user's own time zone. */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const NOW = at(2026, 12, 23, 1).getTime(); // one in the morning: where counting hours and counting days differ most

describe('days', () => {
  it('are named the way people do', () => {
    expect(dayLabel('2026-12-23', NOW)).toBe('今天');
    expect(dayLabel('2026-12-22', NOW)).toBe('昨天');
    expect(dayLabel('2026-12-20', NOW)).toBe('星期日');
    expect(dayLabel('2026-12-10', NOW)).toBe('12月10日 星期四');
    expect(dayLabel('2025-12-31', NOW)).toContain('2025年');
    expect(dayLabel('2026-12-10', NOW, 'en')).toBe('Thursday, Dec 10');
  });

  it('follow the calendar, not 24 hours', () => {
    expect(relativeTime(at(2026, 12, 23, 0, 59).toISOString(), NOW)).toBe('1 分钟前');
    expect(relativeTime(at(2026, 12, 22, 23).toISOString(), NOW)).toBe('2 小时前');
    expect(relativeTime(at(2026, 12, 22, 0, 30).toISOString(), NOW)).toBe('昨天');
    // 26 hours ago, but the day before yesterday
    expect(relativeTime(at(2026, 12, 21, 23).toISOString(), NOW)).toBe('2 天前');
    expect(relativeTime(at(2026, 12, 21, 23).toISOString(), NOW, 'en')).toBe('2 days ago');
    expect(relativeTime(at(2026, 11, 2).toISOString(), NOW)).toBe('2026年11月2日');
  });

  it('split a list that is in order of time', () => {
    const list = [at(2026, 12, 23, 0, 30), at(2026, 12, 22, 23, 30), at(2026, 12, 22, 8)].map((time) => time.toISOString());
    expect(groupByDay(list, (time) => time).map(({ day, entries }) => [day, entries.length])).toEqual([
      ['2026-12-23', 1],
      ['2026-12-22', 2],
    ]);
    expect(dayOf(list[0]!)).toBe('2026-12-23');
    expect(clockTime(list[1]!)).toBe('23:30');
  });
});

describe('names of batches', () => {
  const session = { name: null, createdAt: at(2026, 12, 20, 9, 5).toISOString(), itemCount: 8 };
  it('say where the pages came from', () => {
    expect(sessionDisplayName({ ...session, name: 'Rust 资料' })).toBe('Rust 资料');
    expect(sessionDisplayName({ ...session, source: 'auto' })).toBe('12月20日 看过的 8 个页面');
    expect(sessionDisplayName({ ...session, source: 'import' }, 'en')).toBe('Imported on Dec 20 (8)');
    expect(sessionDisplayName({ ...session, source: 'window' })).toBe('12月20日 09:05 收纳的 8 个标签页');
  });
});

describe('sizes', () => {
  it('are rounded to what matters', () => {
    expect(formatBytes(300)).toBe('300 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(25 * 1024 * 1024)).toBe('25 MB');
    expect(readingMinutes(60, 'zh')).toBe(1);
    expect(readingMinutes(4200, 'zh-CN')).toBe(10);
    expect(readingMinutes(2300, 'en')).toBe(10);
  });
});

describe('splitTerms', () => {
  const hits = (text: string, terms: string[]) => splitTerms(text, terms).filter((part) => part.hit).map((part) => part.text);

  it('marks words wherever they are, and gives back the whole text', () => {
    const parts = splitTerms('A guide to KV-Cache compression', ['kv cache']);
    expect(parts).toEqual([
      { text: 'A guide to ', hit: false },
      { text: 'KV-Cache', hit: true },
      { text: ' compression', hit: false },
    ]);
    expect(splitTerms('没有命中', ['别的']).map((part) => part.text).join('')).toBe('没有命中');
    expect(splitTerms('', ['a'])).toEqual([]);
  });

  it('prefers long words, starts only where a word starts, and joins neighbours', () => {
    expect(hits('稀疏注意力和注意力', ['注意力', '稀疏注意力'])).toEqual(['稀疏注意力', '注意力']);
    expect(hits('storage for RAG and rags', ['rag'])).toEqual(['RAG', 'rag']);
    expect(hits('组件什么时候重新渲染', ['重新', '渲染'])).toEqual(['重新渲染']);
    expect(hits('C++ (a.k.a. cpp)', ['c++', 'a.k.a.'])).toEqual(['C++', 'a.k.a.']); // nothing in a word is a pattern
  });
});

describe('links to import', () => {
  it('come out of a bookmark file, with their folders as tags', () => {
    const links = parseBookmarksHtml(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3>
        <DL><p>
          <DT><A HREF="https://a.example.com/?x=1&amp;y=2" ADD_DATE="1700000000">Tom &amp; Jerry</A>
          <DT><H3>论文</H3>
          <DL><p>
            <DT><A HREF="https://arxiv.org/abs/1" ADD_DATE="0">Attention</A>
            <DT><A HREF="javascript:alert(1)">小书签</A>
          </DL><p>
        </DL><p>
      </DL>`);
    expect(links).toEqual([
      { url: 'https://a.example.com/?x=1&y=2', title: 'Tom & Jerry', addedAt: '2023-11-14T22:13:20.000Z', tags: [] },
      { url: 'https://arxiv.org/abs/1', title: 'Attention', tags: ['论文'] },
    ]);
  });

  it('come out of notes in any form', () => {
    const list = ['https://a.example.com | OneTab 的格式', '1. 第一篇 https://b.example.com/x', '- [笔记](https://c.example.com) 和 [另一篇](https://d.example.com)', '没有链接的一行', 'https://e.example.com，后面是中文', '2024 年度总结：https://f.example.com', '3.5 版更新说明 https://g.example.com'];
    expect(parseLinkList(list.join('\n')).map(({ url, title }) => [url, title])).toEqual([
      ['https://a.example.com', 'OneTab 的格式'],
      ['https://b.example.com/x', '第一篇'],
      ['https://c.example.com', '笔记'],
      ['https://d.example.com', '另一篇'],
      ['https://e.example.com', '后面是中文'],
      ['https://f.example.com', '2024 年度总结'],
      ['https://g.example.com', '3.5 版更新说明'],
    ]);
  });
});
