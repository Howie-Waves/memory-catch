/**
 * Live check of the default local embedding model: downloads it (first run),
 * embeds a few bilingual texts and prints cosine similarities so the
 * semantic-search threshold can be calibrated.  Usage: pnpm tsx scripts/check-local-embedder.ts
 */
import { mkdtempSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LocalEmbedder } from '../packages/core/src/embed/local';

const cacheDir = process.env.MEMORY_CATCH_HOME ? join(process.env.MEMORY_CATCH_HOME, 'models') : join(homedir(), '.memory-catch', 'models');
const embedder = new LocalEmbedder('Xenova/multilingual-e5-small', { cacheDir, remoteHost: process.env.MEMORY_CATCH_HF_ENDPOINT });
embedder.onStatus((s) => {
  if (s.progress !== null) process.stdout.write(`\r${s.message} ${(s.progress * 100).toFixed(0)}%   `);
});

const passages = {
  sparse: 'Native Sparse Attention: a natively trainable sparse attention mechanism for efficient long-context modeling.',
  rust: 'Rust 异步编程入门：Future 是惰性的，Tokio 是最常用的异步运行时。',
  stripe: 'Stripe signs webhook events with a signature in the Stripe-Signature header so you can verify them.',
  kv: 'KV cache 量化：INT4/INT8 量化让大模型推理的显存占用减半。',
};
const queries = ['稀疏注意力机制的论文', 'how to verify webhook payloads', '异步运行时', 'reduce GPU memory for LLM inference', '红烧肉怎么做'];

const started = Date.now();
const pv = await embedder.embed(Object.values(passages), 'passage');
console.log(`\nloaded + embedded in ${Date.now() - started}ms, dims=${pv[0]!.length}`);
const qv = await embedder.embed(queries, 'query');
const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + v * b[i]!, 0);
for (const [qi, q] of queries.entries()) {
  const scores = Object.keys(passages).map((k, pi) => `${k}=${dot(qv[qi]!, pv[pi]!).toFixed(3)}`);
  console.log(q.padEnd(40), scores.join('  '));
}
void mkdtempSync;
