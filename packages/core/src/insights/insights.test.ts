import { describe, expect, it } from 'vitest';
import { ScriptedLlm } from '../llm/fake';
import { chatOnce, createTestCore } from '../test/core-harness';
import { captureRequest, htmlTab } from '../test/fixtures';

const DAY = 24 * 60 * 60 * 1000;
type T = ReturnType<typeof createTestCore>;

const SUBJECTS: Record<string, { tag: string; words: string; titles: string[] }> = {
  rust: { tag: 'Rust', words: 'rust 所有权 借用 生命周期 tokio 异步 编译器 cargo', titles: ['Rust 所有权', 'Rust 异步', 'Rust 生命周期', 'Rust 与 cargo'] },
  baking: { tag: '烘焙', words: '黄油 面粉 烤箱 砂糖 鸡蛋 奶油 饼干 蛋糕', titles: ['曲奇配方', '芝士蛋糕', '黄油饼干', '戚风蛋糕'] },
  travel: { tag: '京都', words: '京都 红叶 寺庙 地铁 住宿 行程 清水寺 岚山', titles: ['京都红叶', '岚山行程', '清水寺攻略', '京都住宿'] },
};

/** Catches a page; `daysAgo` moves the clock back for a moment. */
async function save(t: T, name: string, title: string, words: string, opts: { daysAgo?: number; auto?: boolean; tag?: string } = {}) {
  const now = t.clock.now();
  t.clock.set(now - (opts.daysAgo ?? 0) * DAY);
  const request = captureRequest([htmlTab(`https://example.com/${encodeURIComponent(name)}`, title, `${title}。${words}。${words}`)]);
  const res = t.core.capture.capture(opts.auto ? { ...request, source: 'auto' } : request);
  const id = res.results[0]!.itemId!;
  if (opts.tag) {
    t.core.repos.items.setAiTags(id, [opts.tag]);
    t.core.repos.items.syncFts(id);
  }
  await t.core.embeddings.indexItem(id);
  t.clock.set(now);
  return id;
}

async function library(options: Parameters<typeof createTestCore>[0] = {}) {
  const t = createTestCore(options);
  const ids: Record<string, number[]> = {};
  for (const [key, { tag, words, titles }] of Object.entries(SUBJECTS)) {
    ids[key] = [];
    for (const [i, title] of titles.entries()) ids[key].push(await save(t, `${key}-${i}`, title, words, { tag, daysAgo: 40 + i }));
  }
  return { ...t, ids };
}

describe('topics', () => {
  it('appear by themselves, named after what their pages share', async () => {
    const t = await library();
    const events: string[] = [];
    t.core.bus.subscribe((event) => events.push(event.type));
    await t.core.topics.refresh();
    const { topics, unsorted, available } = t.core.topics.list();
    expect(available).toBe(true);
    expect(unsorted).toBe(0);
    expect(topics.map((topic) => topic.name).sort()).toEqual(['Rust', '京都', '烘焙'].sort());
    expect(topics.map((topic) => topic.itemCount)).toEqual([4, 4, 4]);
    expect(topics[0]!.preview.length).toBeGreaterThan(0);
    expect(events).toContain('topics.updated');
    const rust = topics.find((topic) => topic.name === 'Rust')!;
    expect(t.core.topics.get(rust.id).items.map((item) => item.id).sort()).toEqual(t.ids.rust!.sort());
    expect(t.core.items.get(t.ids.rust![0]!).topic).toEqual({ id: rust.id, name: 'Rust' });
    expect(t.core.items.list({ topicId: rust.id }).items).toHaveLength(4);
    await t.core.close();
  });

  it('keep their number and the name the user gave them as the library grows', async () => {
    const t = await library();
    await t.core.topics.refresh();
    const before = t.core.topics.list().topics;
    const baking = before.find((topic) => topic.name === '烘焙')!;
    expect(t.core.topics.rename(baking.id, { name: '周末做的点心' })).toMatchObject({ name: '周末做的点心', nameSource: 'user' });
    for (let i = 0; i < 6; i++) await save(t, `more-${i}`, `新的饼干 ${i}`, SUBJECTS.baking!.words, { tag: '烘焙' });
    await t.core.topics.refresh();
    const after = t.core.topics.list().topics;
    expect(after.map((topic) => topic.id).sort()).toEqual(before.map((topic) => topic.id).sort());
    expect(after.find((topic) => topic.id === baking.id)).toMatchObject({ name: '周末做的点心', itemCount: 10 });
    expect(after[0]!.id).toBe(baking.id); // the most recent first
    await t.core.close();
  });

  it('go away with their pages, and small libraries have none', async () => {
    const t = await library();
    await t.core.topics.refresh();
    for (const id of t.ids.travel!) t.core.items.delete(id);
    await t.core.topics.refresh();
    expect(t.core.topics.list().topics.map((topic) => topic.name).sort()).toEqual(['Rust', '烘焙'].sort());
    await t.core.close();

    const small = createTestCore();
    await save(small, 'one', '一篇', '只有 一篇');
    await small.core.topics.refresh();
    expect(small.core.topics.list()).toMatchObject({ topics: [], available: false, unsorted: 1 });
    await small.core.close();
  });

  it('leave out pages that are deleted or archived while they are being sorted', async () => {
    const t = await library();
    const sorting = t.core.topics.refresh();
    t.core.items.delete(t.ids.rust![0]!);
    t.core.items.patch(t.ids.baking![0]!, { status: 'archived' });
    await sorting;
    const { topics } = t.core.topics.list();
    expect(Object.fromEntries(topics.map((topic) => [topic.name, topic.itemCount]))).toEqual({ Rust: 3, 京都: 4, 烘焙: 3 });
    await t.core.close();
  });

  it('let others in while the titles of a large library are read', async () => {
    const t = createTestCore();
    const pages = Array.from({ length: 450 }, (_, i) => htmlTab(`https://example.com/many-${i}`, `第 ${i} 篇`, '一段短短的正文'));
    for (let i = 0; i < pages.length; i += 20) t.core.capture.capture(captureRequest(pages.slice(i, i + 20)));
    let turns = 0;
    let reading = true;
    const others = () => {
      if (!reading) return;
      turns++;
      setImmediate(others);
    };
    setImmediate(others);
    await t.core.topics['labelled']();
    reading = false;
    expect(turns).toBeGreaterThanOrEqual(2); // without pauses nobody gets an answer for seconds
    await t.core.close();
  });

  it('get a better name from the model, which only sees titles of pages saved on purpose', async () => {
    const llm = new ScriptedLlm((req) => ({ text: String((req.messages[0] as { content: string }).content).includes('Rust') ? '「Rust 语言学习」' : '' }));
    const t = await library({ llm });
    await save(t, 'private', '自动记住的私密页面', SUBJECTS.rust!.words, { auto: true, tag: 'Rust' });
    await t.core.topics.refresh();
    const names = t.core.topics.list().topics.map((topic) => topic.name);
    expect(names).toContain('Rust 语言学习');
    expect(names).toContain('烘焙'); // an empty answer keeps the name found by counting
    expect(JSON.stringify(llm.requests)).not.toContain('私密');
    const asked = llm.requests.length;
    await t.core.topics.refresh();
    expect(llm.requests).toHaveLength(asked); // not asked again
    await t.core.close();
  });

  it('can be what a conversation is about', async () => {
    const llm = new ScriptedLlm(() => ({ text: '这个主题讲的是烘焙。' }));
    const t = await library();
    await t.core.topics.refresh();
    await t.core.close();
    const u = await library({ llm });
    await u.core.topics.refresh();
    const topic = u.core.topics.list().topics.find((x) => x.keywords.includes('烘焙'))!;
    const { conversationId } = await chatOnce(u.core, { message: '这些讲了什么？', context: { surface: 'app', focus: { type: 'topic', id: topic.id } } });
    const turn = (llm.requests.at(-1)!.messages.at(-1) as { content: string }).content;
    expect(turn).toContain('正在讨论的主题');
    expect(turn).toContain('芝士蛋糕');
    expect(u.core.chat.get(conversationId).focus).toMatchObject({ type: 'topic', id: topic.id, title: topic.name });
    await u.core.close();
  });
});

describe('related pages', () => {
  it('are close in meaning, best first, and never the page itself or archived ones', async () => {
    const t = await library();
    const [first, second] = t.ids.rust!;
    const related = t.core.insights.related(first!, { limit: 10 }).related;
    expect(related.map((r) => r.item.id).sort()).toEqual(t.ids.rust!.slice(1).sort());
    expect(related[0]!.score).toBeGreaterThanOrEqual(related.at(-1)!.score);
    t.core.items.patch(second!, { status: 'archived' });
    expect(t.core.insights.related(first!, {}).related.map((r) => r.item.id)).not.toContain(second);
    expect(() => t.core.insights.related(999, {})).toThrow();
    await t.core.close();
  });

  it('fall back to shared tags without semantic search', async () => {
    const t = await library({ embedder: undefined, env: { embedder: 'off' } });
    expect(t.core.embeddings.current).toBeNull();
    expect(t.core.insights.related(t.ids.baking![0]!, {}).related.map((r) => r.item.id).sort()).toEqual(t.ids.baking!.slice(1).sort());
    await t.core.close();
  });

  it('are found for the page that is open in the browser, saved or not', async () => {
    const t = await library();
    const open = await t.core.insights.pageContext({ url: 'https://elsewhere.example/new', title: 'tokio 与 rust 异步 所有权' });
    expect(open.item).toBeNull();
    expect(open.excluded).toBe(false);
    expect(open.related.map((r) => r.item.id).every((id) => t.ids.rust!.includes(id))).toBe(true);
    expect(open.related.length).toBeGreaterThan(0);
    const saved = await t.core.insights.pageContext({ url: 'https://example.com/baking-0#part', title: '曲奇配方' });
    expect(saved.item?.id).toBe(t.ids.baking![0]);
    expect(await t.core.insights.pageContext({ url: 'https://mail.google.com/mail/u/0', title: 'rust 异步 所有权 — 收件箱' })).toEqual({ item: null, related: [], excluded: true });
    expect(await t.core.insights.pageContext({ url: 'chrome://settings', title: '设置' })).toEqual({ item: null, related: [], excluded: true });
    await t.core.close();
  });
});

describe('the first page', () => {
  it('brings up old pages that fit what is being read now, and says why', async () => {
    const t = await library();
    const recent = await save(t, 'today', '今天看的 rust 文章', SUBJECTS.rust!.words, { auto: true });
    const { items } = t.core.insights.resurface({ limit: 4 });
    expect(t.ids.rust).toContain(items[0]!.item.id);
    expect(items[0]!.because).toEqual({ id: recent, title: '今天看的 rust 文章' });
    expect(items.map((i) => i.item.id)).not.toContain(recent);
    // the same ones all day, and "not now" is respected
    expect(t.core.insights.resurface({ limit: 4 })).toEqual({ items });
    t.core.insights.snooze(items[0]!.item.id);
    expect(t.core.insights.resurface({ limit: 4 }).items.map((i) => i.item.id)).not.toContain(items[0]!.item.id);
    await t.core.close();
  });

  it('has nothing to bring up when everything is new or was just opened', async () => {
    const t = createTestCore();
    const id = await save(t, 'new', '新的', '内容');
    expect(t.core.insights.resurface({}).items).toEqual([]);
    t.clock.advance(20 * DAY);
    expect(t.core.insights.resurface({}).items.map((i) => i.item.id)).toEqual([id]);
    t.core.items.markOpened(id);
    expect(t.core.insights.resurface({}).items).toEqual([]);
    await t.core.close();
  });

  it('counts what was read and saved, day by day', async () => {
    const t = createTestCore();
    await save(t, 'a', 'A', 'x', { daysAgo: 1, auto: true });
    await save(t, 'b', 'B', 'x', { daysAgo: 1 });
    await save(t, 'c', 'C', 'x');
    await save(t, 'old', 'D', 'x', { daysAgo: 30 });
    const { days } = t.core.insights.activity({ days: 7 });
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toMatchObject({ read: 0, saved: 1 });
    expect(days.at(-2)).toMatchObject({ read: 1, saved: 1 });
    expect(days.slice(0, 5).every((d) => d.read + d.saved === 0)).toBe(true);
    await t.core.close();
  });
});
