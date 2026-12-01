/**
 * Real-model smoke test (costs a few cents of tokens; never run automatically).
 *
 * Uses the chat model configured in Memory-Catch's settings page (read from
 * ~/.memory-catch/memory-catch.db, or MEMORY_CATCH_HOME), or the
 * MEMORY_CATCH_LLM_FORMAT / _BASE_URL / _API_KEY / _MODEL environment variables.
 * Runs on a throw-away in-memory library: it never touches your saved data.
 *
 *   pnpm smoke
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { ChatEvent, ProviderFormat } from '@memory-catch/contract';
import { createCore, createLogger, FakeEmbedder, type LlmEndpoint } from '../src/index';

function fromEnv(): LlmEndpoint | null {
  const { MEMORY_CATCH_LLM_FORMAT: format, MEMORY_CATCH_LLM_BASE_URL: baseUrl, MEMORY_CATCH_LLM_API_KEY: apiKey, MEMORY_CATCH_LLM_MODEL: model } = process.env;
  if (!format || !baseUrl || !model) return null;
  return { format: format as ProviderFormat, baseUrl, apiKey: apiKey ?? null, model };
}

function fromSettings(): LlmEndpoint | null {
  const file = join(process.env.MEMORY_CATCH_HOME ?? join(homedir(), '.memory-catch'), 'memory-catch.db');
  if (!existsSync(file)) return null;
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'llm.chat'").get() as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as LlmEndpoint | null) : null;
  } finally {
    db.close();
  }
}

const endpoint = fromEnv() ?? fromSettings();
if (!endpoint) {
  console.error('没有找到模型配置。请先在 Memory-Catch 的「设置」里配置对话模型，或设置 MEMORY_CATCH_LLM_* 环境变量。');
  process.exit(1);
}
console.log(`\n▶ 模型：${endpoint.model}（${endpoint.format} 兼容接口，${endpoint.baseUrl}）\n`);

const core = createCore({
  dataDir: join(homedir(), '.memory-catch-smoke'),
  dbPath: ':memory:',
  env: { llm: { format: endpoint.format, baseUrl: endpoint.baseUrl, apiKey: endpoint.apiKey ?? undefined, model: endpoint.model } },
  embedder: new FakeEmbedder(),
  logger: createLogger('warn'),
});

// 1. connection
const test = await core.testLlm(endpoint);
console.log(test.ok ? `✓ 连接成功（${test.latencyMs} ms）：${test.sample}` : `✗ 连接失败：${test.error?.message}`);
if (!test.ok) process.exit(1);

// 2. understanding three pages
const pages = [
  {
    url: 'https://arxiv.org/abs/2502.11089',
    title: 'Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention',
    text: 'Long-context modeling is crucial for next-generation language models. We present NSA, a natively trainable sparse attention mechanism that integrates algorithmic innovations with hardware-aligned optimizations. NSA employs a dynamic hierarchical sparse strategy, combining coarse-grained token compression with fine-grained token selection.',
  },
  {
    url: 'https://zhuanlan.zhihu.com/p/rust-async',
    title: 'Rust 异步编程入门：Future、async/await 与 Tokio',
    text: 'Future 是惰性的，只有被执行器轮询时才会推进。Tokio 是最常用的异步运行时，提供任务调度、定时器和网络 IO。理解 Pin 与 Waker 是掌握异步 Rust 的关键。',
  },
  {
    url: 'https://docs.stripe.com/webhooks/signature',
    title: 'Check the webhook signatures | Stripe Documentation',
    text: 'Stripe can sign the webhook events it sends to your endpoints by including a signature in each event’s Stripe-Signature header, so you can verify that the events were sent by Stripe.',
  },
];
core.capture.capture({
  clientSessionKey: `smoke-${Date.now()}`,
  source: 'window',
  tabs: pages.map((p) => ({ url: p.url, title: p.title, content: { kind: 'html' as const, text: p.text } })),
});
const started = Date.now();
await core.runner.drain();
console.log(`\n✓ 理解完成（${((Date.now() - started) / 1000).toFixed(1)} s）`);
for (const item of core.items.list({ limit: 10 }).items) {
  const detail = core.items.get(item.id);
  console.log(`\n  [#${item.id}] ${item.title}\n  类型：${item.kind}  标签：${item.tags.join('、')}\n  摘要：${item.summary}\n  关键词：${detail.keywords.join('、')}\n  状态：${JSON.stringify(item.processing)}`);
}

// 3. one conversational retrieval turn
const question = '我之前收藏过一篇讲稀疏注意力的论文，是哪篇？顺便告诉我它的核心思路。';
console.log(`\n▶ 提问：${question}\n`);
let answer = '';
await core.chat.send({ message: question, context: { surface: 'app', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }, (event: ChatEvent) => {
  if (event.type === 'tool_start') console.log(`  · ${event.label}`);
  if (event.type === 'text_delta') answer += event.delta;
  if (event.type === 'error') console.log(`  ✗ ${event.message}`);
  if (event.type === 'citations') console.log(`  · 引用：${event.items.map((i) => `[#${i.id}] ${i.title}`).join('；')}`);
});
console.log(`\n${answer}\n`);
await core.close();
