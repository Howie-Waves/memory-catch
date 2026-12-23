import { beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, queuedJobs } from '../test/harness';
import { captureRequest, htmlTab, SAMPLE_PAGES } from '../test/fixtures';
import { CaptureService } from '../services/capture.service';
import { ItemsService } from '../services/items.service';
import { EmbeddingService } from '../embed/service';
import { FakeEmbedder } from '../embed/fake';
import type { Embedder } from '../embed/types';
import { SearchService } from './search.service';
import { queryConcepts, isUnspaced } from './concepts';
import { buildFtsQuery } from './fts-query';
import { makeSnippet } from './snippet';

let t: ReturnType<typeof createTestContext>;
let embeddings: EmbeddingService;
let search: SearchService;
let items: ItemsService;
let ids: Record<keyof typeof SAMPLE_PAGES, number>;

async function setup(embedder: Embedder | null = new FakeEmbedder()) {
  t = createTestContext();
  embeddings = new EmbeddingService(t.ctx, () => embedder);
  search = new SearchService(t.ctx, embeddings);
  items = new ItemsService(t.ctx, embeddings);
  const capture = new CaptureService(t.ctx);
  const keys = Object.keys(SAMPLE_PAGES) as (keyof typeof SAMPLE_PAGES)[];
  const res = capture.capture(captureRequest(keys.map((k) => htmlTab(SAMPLE_PAGES[k].url, SAMPLE_PAGES[k].title, SAMPLE_PAGES[k].text))));
  ids = Object.fromEntries(keys.map((k, i) => [k, res.results[i]!.itemId!])) as typeof ids;
  for (const id of Object.values(ids)) await embeddings.indexItem(id);
}

const top = async (q: string, extra = {}) => (await search.search({ q, ...extra })).hits.map((h) => h.item.id);

describe('SearchService', () => {
  beforeEach(async () => setup());

  it('finds Chinese content with a Chinese query', async () => {
    expect((await top('异步运行时'))[0]).toBe(ids.rustAsync);
    expect((await top('显存 量化'))[0]).toBe(ids.kvcache);
  });

  it('does not pad results with unrelated items', async () => {
    expect(await top('异步运行时')).toEqual([ids.rustAsync]);
    expect(await top('webhook signature')).toEqual([ids.webhook]);
  });

  it('finds English content through chunk text and reports how it matched', async () => {
    const res = await search.search({ q: 'hierarchical sparse strategy' });
    expect(res.hits[0]!.item.id).toBe(ids.sparse);
    expect(res.hits[0]!.matchedBy).toContain('keyword');
    expect(res.semantic).toBe(true);
  });

  it('matches stems and typing prefixes', async () => {
    expect((await top('signatures'))[0]).toBe(ids.webhook);
    expect((await top('webho'))[0]).toBe(ids.webhook);
  });

  it('applies kind, tag, domain and time filters', async () => {
    expect(await top('sparse OR 异步 OR webhook', { kind: ['paper'] })).toEqual([ids.sparse]);
    t.repos.items.setUserTags(ids.webhook, ['payments']);
    t.repos.items.syncFts(ids.webhook);
    expect(await top('signature', { tag: ['payments'] })).toEqual([ids.webhook]);
    expect(await top('signature', { domain: 'stripe.com' })).toEqual([ids.webhook]);
    expect(await top('signature', { from: '2030-01-01' })).toEqual([]);
  });

  it('finds archived pages too, unless they are left out on purpose', async () => {
    items.patch(ids.webhook, { status: 'archived' });
    expect(await top('webhook signature')).toContain(ids.webhook);
    expect(await top('webhook signature', { status: 'active' })).not.toContain(ids.webhook);
  });

  it('returns a snippet with highlights from the original text', async () => {
    const [hit] = (await search.search({ q: 'Tokio' })).hits;
    expect(hit!.item.id).toBe(ids.rustAsync);
    const [start, end] = hit!.highlights[0]!;
    expect(hit!.snippet!.slice(start, end)).toBe('Tokio');
  });

  it('never throws on FTS syntax characters', async () => {
    await expect(search.search({ q: '"(*) OR AND NEAR ^' })).resolves.toBeDefined();
  });

  it('finds items by tag edits and forgets deleted items', async () => {
    items.patch(ids.kvcache, { tags: ['推理优化'] });
    expect((await top('推理优化'))[0]).toBe(ids.kvcache);
    items.delete(ids.kvcache);
    expect(await top('推理优化 显存')).not.toContain(ids.kvcache);
  });
});

describe('semantic matching', () => {
  it('surfaces an item that only matches by meaning', async () => {
    // "payment" and "authenticity" appear in no document; the embedder maps them onto words the Stripe page uses
    await setup(new FakeEmbedder(256, { payment: 'stripe', authenticity: 'signature' }));
    const res = await search.search({ q: 'payment authenticity' });
    const hit = res.hits.find((h) => h.item.id === ids.webhook);
    expect(hit).toBeDefined();
    expect(hit!.matchedBy).toEqual(['semantic']);
  });

  it('degrades to keyword search without an embedder', async () => {
    await setup(null);
    const res = await search.search({ q: 'Tokio' });
    expect(res.semantic).toBe(false);
    expect(res.hits[0]!.item.id).toBe(ids.rustAsync);
  });
});

describe('helpers', () => {
  it('quotes terms and prefixes the last latin one', () => {
    expect(buildFtsQuery(['稀疏', 'atten'], { prefixLast: true })).toBe('"稀疏" OR "atten"*');
    expect(buildFtsQuery(['say "hi"'])).toBe('"say ""hi"""');
    expect(buildFtsQuery([])).toBeNull();
  });

  it('builds snippets around the first match', () => {
    const text = 'x'.repeat(300) + ' Tokio runtime ' + 'y'.repeat(300);
    const { snippet, highlights } = makeSnippet(text, ['tokio']);
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet.slice(highlights[0]![0], highlights[0]![1])).toBe('Tokio');
  });
});

describe('session previews', () => {
  it('leave archived items out of the library timeline', async () => {
    await setup();
    const { SessionsService } = await import('../services/sessions.service');
    const sessions = new SessionsService(t.ctx);
    items.patch(ids.webhook, { status: 'archived' });
    const [session] = sessions.list({}).sessions;
    expect(session!.preview.map((i) => i.id)).not.toContain(ids.webhook);
    expect(sessions.get(session!.id).items.map((i) => i.id)).toContain(ids.webhook);
  });
});

describe('query concepts', () => {
  const fts = (q: string) => queryConcepts(q).map((c) => c.fts);

  it('keeps short Chinese compounds together and splits everything else', () => {
    expect(fts('react 阅读速度')).toEqual(['"react"*', '"阅读 速度"']);
    const clause = fts('它的核心思路是什么');
    expect(clause.every((c) => !c.includes(' '))).toBe(true); // a clause, not a compound
  });

  it('knows which texts have no spaces between words', () => {
    expect(isUnspaced('看过')).toBe(true);
    expect(isUnspaced('rag')).toBe(false);
    expect(isUnspaced('歌')).toBe(false);
  });

  it('looks for filler words when there is nothing else', () => {
    expect(fts('看过')).toEqual(['"看 过"']);
    expect(fts('how to')).toEqual(['"how to"']);
    expect(fts('看过的 rust')).toEqual(['"rust"*']);
    expect(fts('？！')).toEqual([]);
  });

  it('also looks for the same term in the other language', () => {
    expect(fts('位置编码')).toEqual(['"位置 编码" OR "positional encoding" OR "position embedding"']);
    expect(queryConcepts('sparse attention')[0]!.words).toContain('稀疏注意力');
  });

  it('puts words back together that the segmenter does not know, and drops "那首歌"', () => {
    expect(fts('飞上海的航班')).toEqual(['"上海"', '"航 班"']);
    expect(fts('成都那首歌')).toEqual(['"成都"']);
  });
});

describe('keyword coverage', () => {
  it('ranks a page with the compound above one that merely contains its parts', async () => {
    await setup();
    const res = new CaptureService(t.ctx).capture(
      captureRequest([
        htmlTab('https://example.com/pe', 'Transformer 笔记', '自注意力本身不区分顺序，所以要加入位置编码，常见的有正弦位置编码和旋转位置编码。'),
        htmlTab('https://example.com/misc', '杂记', `这个按钮的位置可以调整。文件默认使用 UTF-8 编码保存。${'其他内容。'.repeat(20)}`),
      ]),
    );
    const [pe, misc] = res.results.map((r) => r.itemId!);
    for (const id of [pe!, misc!]) await embeddings.indexItem(id);
    const hits = (await search.search({ q: '位置编码' })).hits;
    expect(hits[0]!.item.id).toBe(pe);
    expect(hits[0]!.matchedBy).toContain('keyword');
    expect(hits.find((h) => h.item.id === misc)?.matchedBy ?? []).not.toContain('keyword');
  });
});

describe('item cards', () => {
  const understand = (id: number, summary: string, tags: string[], keywords: string[]) => {
    t.repos.items.update(id, { summary, keywords: JSON.stringify(keywords) });
    t.repos.items.setAiTags(id, tags);
    t.repos.items.syncFts(id);
  };

  it('let a Chinese question reach an English page through its Chinese summary', async () => {
    await setup();
    understand(ids.sparse, '提出原生可训练的稀疏注意力机制 NSA，兼顾长上下文效率与精度。', ['稀疏注意力', '长上下文'], ['稀疏注意力', 'sparse attention']);
    await embeddings.indexItem(ids.sparse);
    const card = t.repos.db.prepare('SELECT id, embedding IS NOT NULL AS embedded FROM chunks WHERE item_id = ? AND idx = -1').get(ids.sparse) as { id: number; embedded: number };
    expect(card.embedded).toBe(1);
    expect(t.repos.chunks.forItem(ids.sparse).every((c) => c.idx >= 0)).toBe(true); // passages only

    const vectors = (await embeddings.searchVectors('稀疏注意力 长上下文', { limit: 5 }))!;
    expect(vectors[0]).toMatchObject({ itemId: ids.sparse, chunkId: card.id });
    // only the summary says it in these words
    const [hit] = (await search.search({ q: '兼顾效率与精度 原生可训练' })).hits;
    expect(hit!.item.id).toBe(ids.sparse);
    expect(hit!.snippet).toContain('提出原生可训练的稀疏注意力机制'); // the summary, not the raw card
  });

  it('are refreshed when the user edits tags or the note', async () => {
    await setup();
    items.patch(ids.webhook, { note: '支付回调验签要用这个' });
    expect(queuedJobs(t.repos).some((j) => j.type === 'card' && j.item_id === ids.webhook)).toBe(true);
    await embeddings.indexCard(ids.webhook);
    const card = t.repos.db.prepare('SELECT text FROM chunks WHERE item_id = ? AND idx = -1').get(ids.webhook) as { text: string };
    expect(card.text).toContain('支付回调验签要用这个');
  });
});
