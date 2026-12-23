/**
 * Measures search quality on the evaluation library.
 *   pnpm eval:search            with the real local embedding model (downloads it on first use)
 *   pnpm eval:search --fake     with the deterministic test embedder (no download)
 */
import { join } from 'node:path';
import { createCore } from '../src/core';
import { FakeEmbedder } from '../src/embed/fake';
import { ManualClock } from '../src/util/clock';
import { silentLogger } from '../src/util/logger';
import { HELD_OUT } from './corpus';
import { SearchService } from '../src/search/search.service';
import { evaluate, formatReport, loadEvalLibrary } from './evaluate';

const fake = process.argv.includes('--fake');
const verbose = process.argv.includes('--verbose');
const clock = new ManualClock();
const core = createCore({
  dataDir: process.env.MEMORY_CATCH_EVAL_HOME ?? join(process.cwd(), '../../.demo-data'),
  dbPath: ':memory:',
  clock,
  logger: silentLogger,
  hfEndpoint: process.env.MEMORY_CATCH_HF_ENDPOINT,
  ...(fake ? { embedder: new FakeEmbedder() } : {}),
});
const keys = await loadEvalLibrary(core, clock);
console.log(formatReport(await evaluate(core, keys), verbose));
console.log(`\n—— 另一批问题（调参之后才写的，用来检查有没有"背答案"） ——\n`);
console.log(formatReport(await evaluate(core, keys, HELD_OUT), verbose));
if (process.argv.includes('--rrf')) {
  console.log('\nRRF 常数 K 的影响：');
  for (const k of [1, 10, 30, 60, 100, 200]) {
    const search = new SearchService(core.ctx, core.embeddings, core.history, k);
    const [a, b] = [await evaluate({ search }, keys), await evaluate({ search }, keys, HELD_OUT)];
    console.log(`  K = ${String(k).padEnd(4)} MRR ${a.mrr.toFixed(3)} / ${b.mrr.toFixed(3)}   第一条就对 ${(a.hit1 * 100).toFixed(0)}% / ${(b.hit1 * 100).toFixed(0)}%`);
  }
}
await core.close();
