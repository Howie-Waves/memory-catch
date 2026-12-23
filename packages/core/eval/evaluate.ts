import type { Core } from '../src/core';
import type { ManualClock } from '../src/util/clock';
import { HISTORY, PAGES, QUERIES, type EvalQuery } from './corpus';

const DAY = 24 * 60 * 60 * 1000;

/** Fills an empty core with the evaluation library, as if it had been read over the last weeks. Returns item id / history url → key. */
export async function loadEvalLibrary(core: Core, clock: ManualClock): Promise<Map<string, string>> {
  const now = clock.now();
  const keys = new Map<string, string>();
  for (const page of [...PAGES].sort((a, b) => b.daysAgo - a.daysAgo)) {
    clock.set(now - page.daysAgo * DAY);
    const res = core.capture.capture({
      clientSessionKey: `eval-${page.key}`,
      source: page.understood ? 'tab' : 'auto',
      tabs: [{ url: page.url, title: page.title, content: { kind: 'html', text: page.text } }],
    });
    const id = res.results[0]!.itemId!;
    keys.set(`item:${id}`, page.key);
    if (page.understood) {
      const { kind, summary, tags, keywords } = page.understood;
      core.repos.items.update(id, { kind, summary, keywords: JSON.stringify(keywords), enrich_state: 'done' });
      core.repos.items.setAiTags(id, tags);
      core.repos.items.syncFts(id);
    }
    await core.embeddings.indexItem(id);
  }
  clock.set(now);
  core.history.sync({ entries: HISTORY.map((h) => ({ url: h.url, title: h.title, lastVisitAt: now - h.daysAgo * DAY, visitCount: 1 })) });
  for (const h of HISTORY) keys.set(`history:${h.url}`, h.key);
  return keys;
}

export interface QueryOutcome {
  query: EvalQuery;
  /** Keys in the order shown (saved pages first, then history). */
  got: string[];
  /** 1-based position of the first right answer; 0 = missing. For "nothing" queries: 1 when nothing came back. */
  rank: number;
}

export interface EvalReport {
  outcomes: QueryOutcome[];
  hit1: number;
  hit3: number;
  mrr: number;
}

export async function evaluate(core: Pick<Core, 'search'>, keys: Map<string, string>, queries: EvalQuery[] = QUERIES): Promise<EvalReport> {
  const outcomes: QueryOutcome[] = [];
  for (const query of queries) {
    const res = (await core.search.search({ q: query.q, limit: 10 })) as Awaited<ReturnType<Core['search']['search']>> & { history?: { url: string }[] };
    const got = [
      ...res.hits.map((h) => keys.get(`item:${h.item.id}`) ?? '?'),
      ...(res.history ?? []).map((h) => keys.get(`history:${h.url}`) ?? '?'),
    ];
    const rank = query.expect.length ? got.findIndex((k) => query.expect.includes(k)) + 1 : got.length === 0 ? 1 : 0;
    outcomes.push({ query, got, rank });
  }
  const share = (test: (o: QueryOutcome) => number) => outcomes.reduce((sum, o) => sum + test(o), 0) / outcomes.length;
  return {
    outcomes,
    hit1: share((o) => (o.rank === 1 ? 1 : 0)),
    hit3: share((o) => (o.rank >= 1 && o.rank <= 3 ? 1 : 0)),
    mrr: share((o) => (o.rank ? 1 / o.rank : 0)),
  };
}

export function formatReport(report: EvalReport, verbose = false): string {
  const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
  const lines: string[] = [];
  for (const group of [...new Set(report.outcomes.map((o) => o.query.group))]) {
    const list = report.outcomes.filter((o) => o.query.group === group);
    lines.push(`${group.padEnd(10)} 第一条就对 ${list.filter((o) => o.rank === 1).length}/${list.length}   前三条里有 ${list.filter((o) => o.rank >= 1 && o.rank <= 3).length}/${list.length}`);
    for (const o of list) {
      if (o.rank === 1 && !verbose) continue;
      lines.push(`   ${o.rank === 1 ? '✓' : o.rank ? `第 ${o.rank}` : '✗'}  ${o.query.q}  →  ${o.got.slice(0, 4).join(', ') || '（没有结果）'}${o.query.expect.length ? `   应为 ${o.query.expect.join(' / ')}` : '   应该没有结果'}`);
    }
  }
  lines.push('', `总计 ${report.outcomes.length} 个问题：第一条就对 ${pct(report.hit1)}，前三条里有 ${pct(report.hit3)}，MRR ${report.mrr.toFixed(3)}`);
  return lines.join('\n');
}
