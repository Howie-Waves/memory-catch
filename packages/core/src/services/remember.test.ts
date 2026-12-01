import { describe, expect, it } from 'vitest';
import { chatOnce, createTestCore } from '../test/core-harness';
import { captureRequest, htmlTab } from '../test/fixtures';
import { queuedJobs } from '../test/harness';
import { ScriptedLlm } from '../llm/fake';

const LYRICS = 'https://www.kugou.com/mixsong/chengdu.html';
// placeholder text standing in for a lyrics page (no real lyrics)
const lyricsText = '歌曲《成都》的歌词页：民谣，作词作曲赵雷，讲在成都街头的回忆与告别。页面上有歌手介绍、专辑信息和完整歌词（此处为测试用占位文字）。'.repeat(3);
const hour = 60 * 60_000;

describe('browser history mirror', () => {
  it('stores visited pages (not search pages or excluded sites) and finds them by title', async () => {
    const { core, clock } = createTestCore();
    const now = clock.now();
    const res = core.history.sync({
      entries: [
        { url: LYRICS, title: '成都 - 赵雷 - 歌词', lastVisitAt: now - hour, visitCount: 1 },
        { url: 'https://www.google.com/search?q=%E6%88%90%E9%83%BD+%E6%AD%8C%E8%AF%8D', title: '成都 歌词 - Google 搜索', lastVisitAt: now - 2 * hour },
        { url: 'https://mail.google.com/mail/u/0/#inbox', title: '收件箱', lastVisitAt: now - 3 * hour },
      ],
    });
    expect(res).toEqual({ stored: 1, skipped: 2 });
    // later visits update the same page
    core.history.sync({ entries: [{ url: LYRICS, title: '', lastVisitAt: now, visitCount: 3 }] });
    const [hit] = core.history.search('成都 歌词');
    expect(hit).toMatchObject({ url: LYRICS, title: '成都 - 赵雷 - 歌词', visitCount: 3, itemId: null });
    expect(core.history.search('成都', { from: now + hour })).toEqual([]);
    await core.close();
  });

  it('is left alone when the user turned it off', async () => {
    const { core, clock } = createTestCore();
    core.settings.update({ capture: { syncHistory: false } });
    expect(core.history.sync({ entries: [{ url: LYRICS, title: 'x', lastVisitAt: clock.now() }] })).toEqual({ stored: 0, skipped: 1 });
    await core.close();
  });
});

describe('pages remembered while reading', () => {
  const remember = (core: ReturnType<typeof createTestCore>['core'], url = LYRICS, title = '成都 - 赵雷 - 歌词', text = lyricsText) =>
    core.capture.capture({ ...captureRequest([htmlTab(url, title, text)]), clientSessionKey: 'auto-2026-11-30', source: 'auto' });

  it('are saved on this machine without calling the model, one session per day', async () => {
    let calls = 0;
    const { core } = createTestCore({ llm: new ScriptedLlm(() => (calls++, { text: '{}' })) });
    const first = remember(core);
    const second = remember(core, 'https://example.org/another-page', 'Rust 所有权', 'Rust 的所有权规则决定了值何时被释放。'.repeat(5));
    expect(second.sessionId).toBe(first.sessionId);
    await core.runner.drain();
    const item = core.items.get(first.results[0]!.itemId!);
    expect(item).toMatchObject({ origin: 'auto', processing: { extract: 'done', enrich: 'skipped', embed: 'done' } });
    expect(calls).toBe(0);
    expect(queuedJobs(core.repos).some((j) => j.type === 'name_session')).toBe(false);
    // and they are found like any other page
    expect((await core.search.search({ q: '成都 民谣' })).hits[0]!.item.id).toBe(item.id);
    await core.close();
  });

  it('skip excluded sites and never touch pages saved on purpose', async () => {
    const { core } = createTestCore();
    expect(remember(core, 'https://mail.google.com/mail/u/0').results[0]).toMatchObject({ status: 'skipped', reason: 'excluded' });
    const saved = core.capture.capture(captureRequest([htmlTab('https://example.org/paper', 'A paper I saved', 'Important text about attention. '.repeat(10))]));
    const id = saved.results[0]!.itemId!;
    const again = core.capture.capture({ ...captureRequest([htmlTab('https://example.org/paper', 'Changed title', 'other')]), clientSessionKey: 'auto-2026-11-30', source: 'auto' });
    expect(again.results[0]).toMatchObject({ itemId: id, status: 'updated' });
    expect(core.items.get(id)).toMatchObject({ origin: 'manual', title: 'A paper I saved', captureCount: 1 });
    await core.close();
  });

  it('become regular saved items, understood by the model, when caught on purpose', async () => {
    let calls = 0;
    const { core } = createTestCore({
      llm: new ScriptedLlm(() => {
        calls++;
        return { text: JSON.stringify({ summary: '赵雷《成都》的歌词。', kind: 'other', tags: ['民谣'], keywords: ['成都', '赵雷'], keyPoints: [] }) };
      }),
    });
    const id = remember(core).results[0]!.itemId!;
    await core.runner.drain();
    core.capture.capture(captureRequest([htmlTab(LYRICS, '成都 - 赵雷 - 歌词', lyricsText)]));
    await core.runner.drain();
    expect(core.items.get(id)).toMatchObject({ origin: 'manual', summary: '赵雷《成都》的歌词。', processing: { enrich: 'done' } });
    expect(calls).toBe(1);
    await core.close();
  });

  it('are understood by the model too when the user allows it', async () => {
    let calls = 0;
    const { core } = createTestCore({ llm: new ScriptedLlm(() => (calls++, { text: JSON.stringify({ summary: 's', kind: 'other', tags: [], keywords: [], keyPoints: [] }) })) });
    core.settings.update({ capture: { understandAuto: true } });
    remember(core);
    await core.runner.drain();
    expect(calls).toBe(1);
    await core.close();
  });
});

describe('the assistant and pages that were never saved', () => {
  it('finds a closed tab in the browser history and offers to open it', async () => {
    const llm = new ScriptedLlm((req, i) => {
      if (i === 0) return { toolCalls: [{ name: 'search_memories', input: { query: '成都 歌词' } }] };
      if (i === 1) return { text: '收藏里没有，我去浏览历史里找找：', toolCalls: [{ name: 'search_history', input: { query: '成都 歌词' } }] };
      if (i === 2) {
        const last = req.messages.at(-1) as { results: { content: string }[] };
        const [hit] = (JSON.parse(last.results[0]!.content) as { results: { historyId: number }[] }).results;
        return { text: '找到了，是你一小时前看过的赵雷《成都》歌词页：', toolCalls: [{ name: 'propose_open', input: { historyIds: [hit!.historyId] } }] };
      }
      return { text: '' };
    });
    const { core, clock } = createTestCore({ llm });
    core.history.sync({ entries: [{ url: LYRICS, title: '成都 - 赵雷 - 歌词', lastVisitAt: clock.now() - hour }] });
    const { done } = await chatOnce(core, { message: '我之前好像找了一首叫《成都》的歌的歌词，是吗？你把那个标签也给我打开。', context: { surface: 'app', extension: 'connected' } });
    const firstSearch = JSON.parse((llm.requests[1]!.messages.at(-1) as { results: { content: string }[] }).results[0]!.content);
    expect(firstSearch).toMatchObject({ results: [], libraryTotal: 0 });
    // the narration before the history lookup goes into the steps, not the answer
    expect(done.message.toolTrace.map((t) => t.label)).toEqual(['搜索：成都 歌词', '收藏里没有，我去浏览历史里找找：', '搜索浏览历史：成都 歌词', '准备打开 1 个页面']);
    expect(done.message.text).toBe('找到了，是你一小时前看过的赵雷《成都》歌词页：');
    expect(done.message.actions[0]).toMatchObject({ type: 'open_items', itemIds: [], pages: [{ url: LYRICS, title: '成都 - 赵雷 - 歌词' }] });
    await core.close();
  });

  it('is told when the extension is missing and how much there is to search', async () => {
    const llm = new ScriptedLlm(() => ({ text: '好的' }));
    const { core } = createTestCore({ llm });
    await chatOnce(core, { message: '你好', context: { surface: 'app', extension: 'missing' } });
    const turn = (llm.requests[0]!.messages.at(-1) as { content: string }).content;
    expect(turn).toContain('浏览器扩展：未连接');
    expect(turn).toContain('资料库：0 条收藏；浏览历史：0 条');
    await core.close();
  });
});
