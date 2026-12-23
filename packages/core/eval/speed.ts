/**
 * How fast is Memory-Catch with a big library? Builds one (made-up pages, no model needed) and times what people wait for.
 *   pnpm eval:speed                     4000 pages, 20000 history entries
 *   pnpm eval:speed 10000 50000         another size
 *   pnpm eval:speed 4000 20000 <dir>    keep the library in a folder, e.g. to open it with the app
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createCore } from '../src/core';
import { FakeEmbedder } from '../src/embed/fake';
import { ManualClock } from '../src/util/clock';
import { silentLogger } from '../src/util/logger';
import { HELD_OUT, PAGES, QUERIES } from './corpus';

const [pages = 4000, visits = 20000] = process.argv.slice(2, 4).map(Number);
const keep = process.argv[4];
const dataDir = keep ?? mkdtempSync(join(tmpdir(), 'memory-catch-speed-'));
const DAY = 24 * 60 * 60 * 1000;

/** The same numbers on every run, so that two runs can be compared. */
let seed = 42;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

const sentences = PAGES.flatMap((page) => page.text.split(/(?<=[。.！？!?])\s*/).filter((s) => s.length > 12));
const words = [...new Set(PAGES.flatMap((page) => page.title.split(/[\s，。：:、|–-]+/)).filter((w) => w.length > 1))];
const text = () => Array.from({ length: 8 + Math.floor(random() * 40) }, () => pick(sentences)).join('\n\n');
const title = () => Array.from({ length: 3 + Math.floor(random() * 3) }, () => pick(words)).join(' ');

const clock = new ManualClock();
const now = clock.now();
const open = () => createCore({ dataDir, clock, logger: silentLogger, embedder: new FakeEmbedder(384) });
const rows: [string, string][] = [];
const ms = (n: number) => (n < 10 ? n.toFixed(1) : n.toFixed(0)) + ' ms';
async function time<T>(name: string, run: () => T | Promise<T>, times = 1): Promise<T> {
  const took: number[] = [];
  let result!: T;
  for (let i = 0; i < times; i++) {
    const start = performance.now();
    result = await run();
    took.push(performance.now() - start);
  }
  took.sort((a, b) => a - b);
  rows.push([name, times === 1 ? ms(took[0]!) : `一般 ${ms(took[Math.floor(times / 2)]!)}，最慢 ${ms(took.at(-1)!)}`]);
  return result;
}

let core = open();
const building = performance.now();
for (let done = 0; done < pages; done += 20) {
  clock.set(now - (1 - done / pages) * 400 * DAY);
  const tabs = Array.from({ length: Math.min(20, pages - done) }, (_, i) => ({
    url: `https://${pick(['blog', 'docs', 'news', 'wiki'])}.site${Math.floor(random() * 300)}.example/p/${done + i}`,
    title: title(),
    content: { kind: 'html' as const, text: text() },
  }));
  const saved = core.capture.capture({ clientSessionKey: `speed-batch-${done}`, source: random() < 0.5 ? 'window' : 'auto', tabs });
  for (const { itemId } of saved.results) await core.embeddings.indexItem(itemId!);
}
clock.set(now);
for (let done = 0; done < visits; done += 1000) {
  core.history.sync({
    entries: Array.from({ length: Math.min(1000, visits - done) }, (_, i) => ({
      url: `https://site${Math.floor(random() * 900)}.example/h/${done + i}`,
      title: title(),
      lastVisitAt: now - random() * 90 * DAY,
      visitCount: 1 + Math.floor(random() * 5),
    })),
  });
}
console.log(`造好了 ${pages} 个网页、${visits} 条历史（${((performance.now() - building) / 1000).toFixed(0)} 秒）\n`);
await core.close();

core = await time('启动（打开数据库）', open);
await time('第一次搜索（要先载入向量）', () => core.search.search({ q: '注意力', limit: 20 }));
const questions = [...QUERIES, ...HELD_OUT].map((query) => query.q);
let next = 0;
await time('搜索', () => core.search.search({ q: questions[next++ % questions.length]!, limit: 20 }), questions.length);
await time('只搜最近一个月', () => core.search.search({ q: '最近一个月看过的教程', limit: 20 }), 10);
await time('网页列表第一页', () => core.items.list({ limit: 40 }), 10);
const first = core.items.list({ limit: 1 }).items[0]!;
await time('打开一个网页', () => core.items.get(first.id), 10);
await time('相关网页', () => core.insights.related(first.id, { limit: 5 }), 10);
await time('批次列表', () => core.sessions.list({}), 5);
await time('统计', () => core.stats.stats(), 5);
await time('筛选项（标签、网站）', () => core.items.facets(), 5);
await time('首页的「再看看」', () => core.insights.resurface({}), 5);
await time('按天统计', () => core.insights.activity({}), 5);
await time('保存 20 个标签页', () =>
  core.capture.capture({ clientSessionKey: `speed-batch-new-${next++}`, source: 'window', tabs: Array.from({ length: 20 }, (_, i) => ({ url: `https://new.example/${next}/${i}`, title: title(), content: { kind: 'html' as const, text: text() } })) }), 5);
// the one long job: what counts is that the service keeps answering meanwhile
const pauses = monitorEventLoopDelay({ resolution: 1 });
pauses.enable();
await time('整理主题（在后台）', () => core.topics.refresh());
await new Promise((resolve) => setTimeout(resolve, 5));
pauses.disable();
rows.push(['　其间最久没空回应', ms(pauses.max / 1e6)]);
await time('备份', () => core.backups.create());
const width = Math.max(...rows.map(([name]) => name.length));
for (const [name, value] of rows) console.log(`${name.padEnd(width, '　')}  ${value}`);
await core.close();
if (!keep) rmSync(dataDir, { recursive: true, force: true });
