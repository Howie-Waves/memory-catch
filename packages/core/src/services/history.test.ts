import { describe, expect, it } from 'vitest';
import { createTestCore } from '../test/core-harness';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function withHistory(pages: { url: string; title: string; ago: number }[]) {
  const t = createTestCore();
  t.core.history.sync({ entries: pages.map((p) => ({ url: p.url, title: p.title, lastVisitAt: t.clock.now() - p.ago, visitCount: 1 })) });
  return t;
}

describe('browsing history', () => {
  it('is listed newest first, page by page, without gaps or repeats', async () => {
    const { core } = withHistory(Array.from({ length: 25 }, (_, i) => ({ url: `https://a.example/p/${i}`, title: `Page ${i}`, ago: Math.floor(i / 3) * HOUR })));
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = core.history.list({ limit: 10, cursor });
      seen.push(...page.entries.map((e) => e.title));
      cursor = page.nextCursor ?? undefined;
      expect(page.total).toBe(25);
    } while (cursor);
    expect(new Set(seen).size).toBe(25);
    expect(seen.indexOf('Page 0')).toBeLessThan(seen.indexOf('Page 24'));
    await core.close();
  });

  it('can be narrowed down by words, site and day', async () => {
    const { core, clock } = withHistory([
      { url: 'https://zhihu.com/q/1', title: '求职面经', ago: HOUR },
      { url: 'https://www.zhihu.com/q/2', title: '租房攻略', ago: 3 * DAY },
      { url: 'https://example.com/jobs', title: '求职网站', ago: 3 * DAY },
    ]);
    expect(core.history.list({ q: '求职' }).entries.map((e) => e.title)).toEqual(['求职面经', '求职网站']);
    expect(core.history.list({ q: '租' }).entries.map((e) => e.title)).toEqual(['租房攻略']); // while still typing
    expect(core.history.list({ domain: 'zhihu.com' }).entries).toHaveLength(2);
    const day = new Date(clock.now() - 3 * DAY);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    expect(core.history.list({ from: date, to: date }).entries.map((e) => e.title).sort()).toEqual(['求职网站', '租房攻略']);
    await core.close();
  });

  it('always finds a title that contains what was typed, letter by letter', async () => {
    const { core } = withHistory([
      { url: 'https://example.com/a', title: '看过的书单', ago: HOUR },
      { url: 'https://example.com/b', title: '100% 纯棉_衬衫', ago: 2 * HOUR },
      { url: 'https://example.com/c', title: '无关的页面', ago: 3 * HOUR },
    ]);
    const titles = (q: string) => core.history.list({ q }).entries.map((e) => e.title);
    expect(titles('看过')).toEqual(['看过的书单']);
    expect(titles('0% 纯棉_')).toEqual(['100% 纯棉_衬衫']);
    expect(titles('%')).toEqual(['100% 纯棉_衬衫']); // a character like any other, not "anything"
    expect(titles('_')).toEqual(['100% 纯棉_衬衫']);
    await core.close();
  });

  it('answers "last week\'s papers" with papers, and a search with words with everything that has them', async () => {
    const { core } = withHistory([
      { url: 'https://arxiv.org/abs/2502.11089', title: 'Native Sparse Attention', ago: 7 * DAY },
      { url: 'https://news.example.com/1', title: '论文造假事件', ago: 7 * DAY },
      { url: 'https://www.bilibili.com/video/BV1', title: '做饭', ago: 7 * DAY },
      { url: 'https://arxiv.org/abs/2401.00001', title: 'Too long ago', ago: 40 * DAY },
    ]);
    const found = async (q: string) => (await core.search.search({ q })).history.map((entry) => entry.title);
    expect(await found('上周的论文')).toEqual(['Native Sparse Attention']);
    expect(await found('上周的视频')).toEqual(['做饭']);
    expect(await found('论文造假')).toEqual(['论文造假事件']);
    await core.close();
  });

  it('can be put into the library', async () => {
    const { core } = withHistory([{ url: 'https://example.com/a', title: '一篇没存的文章', ago: HOUR }]);
    const [entry] = core.history.list({}).entries;
    const saved = core.history.save({ ids: [entry!.id] });
    const item = core.items.get(saved.results[0]!.itemId!);
    expect(item).toMatchObject({ title: '一篇没存的文章', origin: 'manual' });
    expect(core.history.list({}).entries[0]!.itemId).toBe(item.id);
    expect(() => core.history.save({ ids: [9999] })).toThrow('浏览记录');
    await core.close();
  });

  it('forgets single pages, or a whole site for good', async () => {
    const { core, clock } = withHistory([
      { url: 'https://bank.example/account', title: '账户', ago: HOUR },
      { url: 'https://www.bank.example/cards', title: '卡片', ago: HOUR },
      { url: 'https://notbank.example/x', title: '别的网站', ago: HOUR },
      { url: 'https://other.example/x', title: '其他', ago: HOUR },
    ]);
    const other = core.history.list({ q: '其他' }).entries[0]!;
    expect(core.history.forget({ ids: [other.id] })).toEqual({ removed: 1 });
    expect(core.history.forget({ domain: 'https://www.bank.example/', exclude: true })).toEqual({ removed: 2 });
    expect(core.history.list({}).entries.map((e) => e.title)).toEqual(['别的网站']);
    // the site is never recorded again
    expect(core.settings.captureSettings().excludedDomains).toContain('bank.example');
    expect(core.history.sync({ entries: [{ url: 'https://bank.example/account', title: '账户', lastVisitAt: clock.now() }] })).toEqual({ stored: 0, skipped: 1 });
    expect(() => core.history.forget({ domain: '%' })).toThrow();
    await core.close();
  });
});

describe('a pause', () => {
  it('keeps out what was visited during it, also when the browser reports it later', async () => {
    const { core, clock } = createTestCore();
    const start = clock.now();
    core.settings.update({ capture: { pausedUntil: new Date(start + 2 * HOUR).toISOString() } });
    clock.advance(HOUR);
    const capture = core.capture.capture({ clientSessionKey: 'auto-key-123', source: 'auto', tabs: [{ url: 'https://example.com/secret', title: 'x', content: { kind: 'html', text: '正文'.repeat(200) } }] });
    expect(capture.results[0]).toMatchObject({ status: 'skipped', reason: 'paused' });
    // the user ends the pause early
    core.settings.update({ capture: { pausedUntil: null } });
    clock.advance(HOUR);
    const visit = (at: number, name: string) => ({ url: `https://example.com/${name}`, title: name, lastVisitAt: at });
    expect(core.history.sync({ entries: [visit(start - 1, 'before'), visit(start + HOUR / 2, 'during'), visit(start + HOUR + 1, 'after')] })).toEqual({ stored: 2, skipped: 1 });
    expect(core.history.list({}).entries.map((e) => e.title)).toEqual(['after', 'before']);
    await core.close();
  });

  it('ends by itself, and pages saved on purpose are kept during it', async () => {
    const { core, clock } = createTestCore();
    core.settings.update({ capture: { pausedUntil: new Date(clock.now() + HOUR).toISOString() } });
    expect(core.settings.getPublic().capture.pausedUntil).not.toBeNull();
    const saved = core.capture.capture({ clientSessionKey: 'manual-key-1', source: 'tab', tabs: [{ url: 'https://example.com/a', title: 'A', content: { kind: 'html', text: 'text '.repeat(50) } }] });
    expect(saved.results[0]!.status).toBe('created');
    clock.advance(HOUR);
    expect(core.settings.getPublic().capture.pausedUntil).toBeNull();
    await core.close();
  });
});
