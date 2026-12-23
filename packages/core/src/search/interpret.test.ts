import { describe, expect, it } from 'vitest';
import { interpretQuery } from './interpret';

/** Wednesday 2 December 2026, 10:00 local time. */
const NOW = new Date(2026, 11, 2, 10).getTime();
const read = (q: string) => interpretQuery(q, NOW);
const day = (ms: number | undefined) => {
  if (ms === undefined) return undefined;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const range = (q: string) => [day(read(q).from), day(read(q).to)];

describe('reading the time out of a question', () => {
  it.each([
    ['今天看的', ['12/2', '12/2']],
    ['昨天晚上看的视频', ['12/1', '12/1']],
    ['前天那篇', ['11/30', '11/30']],
    ['大前天收藏的', ['11/29', '11/29']],
    ['上周看的文章', ['11/23', '11/29']],
    ['这周存的', ['11/30', '12/6']],
    ['上周末看的菜谱', ['11/28', '11/29']],
    ['上周三看的论文', ['11/25', '11/25']],
    ['周一看的那篇', ['11/30', '11/30']],
    ['上个月存的', ['11/1', '11/30']],
    ['去年看的', ['1/1', '12/31']],
    ['最近一周的论文', ['11/25', '12/2']],
    ['11月20号看的', ['11/20', '11/20']],
    ['2026-11-20 看的', ['11/20', '11/20']],
    ['yesterday', ['12/1', '12/1']],
    ['papers from last week', ['11/23', '11/29']],
    ['what did I read last monday', ['11/30', '11/30']],
  ])('%s', (q, expected) => {
    expect(range(q)).toEqual(expected);
  });

  it('is wider the longer ago it was: "三个月前" is a memory, not a date', () => {
    const { from, to } = read('三个月前看的 rust 教程');
    const days = (to! - from!) / 86_400_000;
    expect(days).toBeGreaterThan(25);
    expect(from!).toBeLessThan(NOW - 85 * 86_400_000);
    expect(to!).toBeGreaterThan(NOW - 95 * 86_400_000);
    expect(read('三个月前看的 rust 教程').text).toBe('rust 教程');
  });

  it('says what it took as a time, so that the user can undo it', () => {
    expect(read('上周看的稀疏注意力').parts).toEqual([{ type: 'time', label: '上周', match: '上周' }]);
    expect(read('稀疏注意力').parts).toEqual([]);
    expect(range('稀疏注意力')).toEqual([undefined, undefined]);
  });

  it('leaves words alone that only look like a time', () => {
    for (const q of ['最近邻搜索', '最近公共祖先', '今日头条的推荐算法', '周末去哪玩', '三月桃花', '日志分析']) {
      expect(range(q), q).toEqual([undefined, undefined]);
      expect(read(q).text).toBe(q);
    }
  });
});

describe('reading site, type and tags', () => {
  it('finds the site and the kind of page', () => {
    expect(read('知乎上关于求职的回答')).toMatchObject({ text: '求职', domains: ['zhihu.com'], kinds: ['discussion'] });
    expect(read('上周看的那篇讲稀疏注意力的论文')).toMatchObject({ text: '稀疏注意力', kinds: ['paper'] });
    expect(read('B站上的装机视频')).toMatchObject({ text: '装机', domains: ['bilibili.com', 'b23.tv'], kinds: ['video'] });
    expect(read('papers about sparse attention')).toMatchObject({ text: 'sparse attention', kinds: ['paper'] });
    expect(read('site:arxiv.org attention')).toMatchObject({ text: 'attention', domains: ['arxiv.org'] });
    expect(read('#rust 异步')).toMatchObject({ text: '异步', tags: ['rust'] });
    expect(read('"exactly once" kafka')).toMatchObject({ phrases: ['exactly once'], text: 'exactly once kafka' });
  });

  it('does not mistake a subject for a site or a type', () => {
    expect(read('github actions 缓存')).toMatchObject({ domains: [], text: 'github actions 缓存' });
    expect(read('论文写作指南')).toMatchObject({ kinds: [], text: '论文写作指南' });
    expect(read('毕业论文')).toMatchObject({ kinds: [], text: '毕业论文' });
    expect(read('notion 替代品').domains).toEqual([]);
  });
});

describe('leaving out the words around the subject', () => {
  it.each([
    ['我之前看过的一篇关于向量数据库的文章在哪', '向量数据库'],
    ['帮我找一下 docker 分层缓存', 'docker 分层缓存'],
    ['那个讲 KV cache 的', 'KV cache'],
    ['有没有关于签证的资料', '签证'],
    ['what did I read about sourdough', 'sourdough'],
    ['show me the article about http caching', 'http caching'],
    ['有个讲 React 状态管理的网页', 'React 状态管理'],
  ])('%s → %s', (q, text) => {
    expect(read(q).text).toBe(text);
  });

  it('keeps words that merely start like a filler', () => {
    for (const q of ['找工作', '请求头', '查询优化', '过拟合', '讲座', '帮派', '有机化学', '看板管理', '听力练习', 'on-call', 'thesis']) expect(read(q).text, q).toBe(q);
  });

  it('never ends up with nothing to go by', () => {
    expect(read('上周看的')).toMatchObject({ text: '', parts: [{ type: 'time' }] }); // the time is enough
    expect(read('的').text).toBe('的');
    expect(read('  ').text).toBe('');
  });

  it('is quick enough for every key press', () => {
    const start = performance.now();
    for (let i = 0; i < 500; i++) read(`上周看的那篇讲稀疏注意力的论文${i}`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
