import { describe, expect, it } from 'vitest';
import { ScriptedLlm } from '../llm/fake';
import { chatOnce, createTestCore } from '../test/core-harness';
import { captureRequest, htmlTab, SAMPLE_PAGES } from '../test/fixtures';

type T = ReturnType<typeof createTestCore>;
const exported = (t: T) => JSON.parse(JSON.stringify(t.core.data.export()));

async function filled() {
  const llm = new ScriptedLlm((req) => {
    const id = /\[#(\d+)\]/.exec(JSON.stringify(req.messages))?.[1];
    return { text: `见 [#${id}]。` };
  });
  const t = createTestCore({ llm });
  const res = t.core.capture.capture(captureRequest(Object.values(SAMPLE_PAGES).map((p) => htmlTab(p.url, p.title, p.text, { tabMeta: { groupTitle: '学习' } })), { source: 'window' }));
  const ids = res.results.map((r) => r.itemId!);
  t.core.items.patch(ids[0]!, { note: '读完了', tags: ['注意力'] });
  t.core.repos.items.update(ids[1]!, { summary: '讲 Rust 异步', keywords: '["rust"]', enrich_state: 'done' });
  t.core.items.patch(ids[2]!, { status: 'archived' });
  t.core.sessions.rename(res.sessionId, '周一的学习');
  await chatOnce(t.core, { message: '第一篇讲什么', context: { surface: 'app', focus: { type: 'item', id: ids[0]! } } });
  return { ...t, ids, sessionId: res.sessionId };
}

describe('bringing an export back in', () => {
  it('restores everything into an empty library, also when page numbers differ', async () => {
    const old = await filled();
    const file = exported(old);
    const oldId = old.ids[0]!;
    await old.core.close();

    const t = createTestCore();
    t.core.capture.capture(captureRequest([htmlTab('https://example.com/already-here', '已经有的', '正文')])); // takes number 1
    const result = t.core.imports.importDocument(file);
    expect(result).toEqual({ added: Object.keys(SAMPLE_PAGES).length, existing: 0, skipped: 0, conversations: 1 });

    const items = t.core.items.list({ status: 'all', limit: 100 }).items;
    const first = items.find((item) => item.url === SAMPLE_PAGES.sparse.url)!;
    expect(first.id).not.toBe(oldId);
    expect(first).toMatchObject({ title: SAMPLE_PAGES.sparse.title, note: '读完了', tags: ['注意力'], origin: 'manual' });
    expect(items.find((item) => item.url === SAMPLE_PAGES.rustAsync.url)).toMatchObject({ summary: '讲 Rust 异步' });
    expect(items.find((item) => item.url === SAMPLE_PAGES.webhook.url)).toMatchObject({ status: 'archived' });
    const session = t.core.sessions.list({}).sessions.find((s) => s.name === '周一的学习')!;
    expect(session.itemCount).toBe(Object.keys(SAMPLE_PAGES).length);
    expect(t.core.items.get(first.id).captures[0]).toMatchObject({ groupTitle: '学习' });

    // the conversation cites the page under its new number
    const [conversation] = t.core.chat.list().conversations;
    const answer = t.core.chat.get(conversation!.id).messages.at(-1)!;
    expect(answer.text).toBe(`见 [#${first.id}]。`);
    expect(answer.citations.map((c) => c.id)).toEqual([first.id]);

    await t.core.runner.drain();
    expect((await t.core.search.search({ q: 'webhook 签名', status: 'all' })).hits[0]!.item.url).toBe(SAMPLE_PAGES.webhook.url);
    await t.core.close();
  });

  it('can be repeated: nothing is doubled and nothing of today is overwritten', async () => {
    const t = await filled();
    const file = exported(t);
    t.core.items.patch(t.ids[0]!, { note: '后来改过的备注' });
    const sessions = t.core.sessions.list({}).sessions.length;
    expect(t.core.imports.importDocument(file)).toEqual({ added: 0, existing: t.ids.length, skipped: 0, conversations: 0 });
    expect(t.core.items.get(t.ids[0]!).note).toBe('后来改过的备注');
    expect(t.core.sessions.list({}).sessions).toHaveLength(sessions);
    await t.core.close();
  });

  it('copes with files from other versions and refuses anything else', async () => {
    const t = createTestCore();
    const minimal = { format: 'memory-catch-export', version: 1, items: [{ id: 7, url: 'https://example.com/a', title: 'A', somethingNew: true }, { id: 8, url: 'chrome://flags', title: 'x' }] };
    expect(t.core.imports.importDocument(minimal)).toEqual({ added: 1, existing: 0, skipped: 1, conversations: 0 });
    const [item] = t.core.items.list({}).items;
    expect(item).toMatchObject({ title: 'A', domain: 'example.com' });
    expect(t.core.items.get(item!.id).captures).toHaveLength(1); // found when filtering by time
    expect(() => t.core.imports.importDocument({ format: 'something-else' })).toThrow();
    expect(() => t.core.imports.importDocument([])).toThrow();
    await t.core.close();
  });
});

describe('importing bookmarks', () => {
  const links = [
    { url: 'https://example.com/old', title: '老书签', addedAt: '2024-03-01T00:00:00.000Z', tags: ['工作'] },
    { url: 'https://example.com/old#again', title: '同一个页面', tags: [] },
    { url: 'javascript:alert(1)', title: '小工具', tags: [] },
    { url: 'https://example.com/untitled', title: '', tags: [] },
  ];

  it('adds them with their folders and dates, without calling the model', async () => {
    let calls = 0;
    const t = createTestCore({ llm: new ScriptedLlm(() => (calls++, { text: '{}' })) });
    expect(t.core.imports.importLinks({ name: '浏览器书签', links, fetchContent: false })).toEqual({ added: 2, existing: 1, skipped: 1, conversations: 0 });
    await t.core.runner.drain();
    const items = t.core.items.list({}).items;
    expect(items.find((i) => i.title === '老书签')).toMatchObject({ origin: 'import', tags: ['工作'], lastCapturedAt: '2024-03-01T00:00:00.000Z', processing: { extract: 'skipped', enrich: 'skipped', embed: 'done' } });
    expect(items.find((i) => i.url.endsWith('untitled'))!.title).toContain('example.com');
    expect(calls).toBe(0);
    expect(t.core.sessions.list({}).sessions[0]).toMatchObject({ name: '浏览器书签', source: 'import', itemCount: 2 });
    // an import is not reading
    expect(t.core.insights.activity({ days: 30 }).days.every((d) => d.read + d.saved === 0)).toBe(true);
    await t.core.close();
  });

  it('downloads their text in the background, behind everything else', async () => {
    const t = createTestCore();
    t.core.imports.importLinks({ links: links.slice(0, 1) });
    t.core.capture.capture(captureRequest([htmlTab('https://example.com/now', '刚存的', '正文 '.repeat(50))]));
    const jobs = t.core.repos.db.prepare("SELECT type, priority, item_id FROM jobs WHERE state = 'queued' ORDER BY priority, run_after, id").all() as { type: string; item_id: number; priority: number }[];
    const saved = t.core.items.list({}).items.find((i) => i.title === '刚存的')!;
    expect(jobs[0]!.item_id).toBe(saved.id);
    expect(jobs.at(-1)).toMatchObject({ priority: 80 });
    expect(jobs.some((job) => job.type === 'extract' && job.priority === 80)).toBe(true);
    await t.core.close();
  });
});
