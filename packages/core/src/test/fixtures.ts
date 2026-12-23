import type { CaptureRequestInput, CaptureTabInput } from '@memory-catch/contract';
import type { NewItemRow } from '../repo/items.repo';
import { normalizeUrl } from '../url/normalize';

let counter = 0;

export function itemRow(overrides: Partial<NewItemRow> = {}): NewItemRow {
  counter++;
  const url = overrides.url ?? `https://example.com/page-${counter}`;
  const { urlKey, domain } = normalizeUrl(url);
  const now = Date.UTC(2026, 10, 30);
  return {
    url,
    url_key: urlKey,
    title: `Page ${counter}`,
    domain,
    favicon_url: null,
    kind: null,
    summary: null,
    key_points: '[]',
    keywords: '[]',
    lang: null,
    meta: '{}',
    text: null,
    text_format: 'plain',
    text_hash: null,
    text_truncated: 0,
    word_count: 0,
    content_source: 'extension',
    note: null,
    status: 'active',
    origin: 'manual',
    extract_state: 'done',
    enrich_state: 'pending',
    embed_state: 'pending',
    enriched_hash: null,
    last_error: null,
    first_captured_at: now,
    last_captured_at: now,
    capture_count: 1,
    last_session_id: null,
    open_count: 0,
    last_opened_at: null,
    updated_at: now,
    ...overrides,
  };
}

export function htmlTab(url: string, title: string, text: string, extra: Partial<CaptureTabInput> = {}): CaptureTabInput {
  return { url, title, content: { kind: 'html', text }, ...extra };
}

let keyCounter = 0;
export function captureRequest(tabs: CaptureTabInput[], extra: Partial<CaptureRequestInput> = {}): CaptureRequestInput {
  keyCounter++;
  return { clientSessionKey: `test-session-key-${keyCounter}`, source: 'window', tabs, ...extra };
}

export const SAMPLE_PAGES = {
  sparse: {
    url: 'https://arxiv.org/abs/2502.11089',
    title: 'Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention',
    text:
      'Long-context modeling is crucial for next-generation language models. We present NSA, a natively trainable sparse attention mechanism ' +
      'that integrates algorithmic innovations with hardware-aligned optimizations. NSA employs a dynamic hierarchical sparse strategy, ' +
      'combining coarse-grained token compression with fine-grained token selection to preserve both global context awareness and local precision.',
  },
  rustAsync: {
    url: 'https://zhuanlan.zhihu.com/p/rust-async',
    title: 'Rust 异步编程入门：Future、async/await 与 Tokio 运行时',
    text:
      '本文介绍 Rust 的异步编程模型。Future 是惰性的，只有被执行器轮询时才会推进。async/await 语法让异步代码看起来像同步代码。' +
      'Tokio 是最常用的异步运行时，提供了任务调度、定时器和网络 IO。理解 Pin 与 Waker 是掌握异步 Rust 的关键。',
  },
  webhook: {
    url: 'https://docs.stripe.com/webhooks/signature',
    title: 'Check the webhook signatures | Stripe Documentation',
    text:
      'Stripe can optionally sign the webhook events it sends to your endpoints by including a signature in each event’s Stripe-Signature header. ' +
      'This allows you to verify that the events were sent by Stripe, not by a third party. Verify signatures using the official libraries.',
  },
  kvcache: {
    url: 'https://blog.example.dev/kv-cache-quantization',
    title: 'KV Cache 量化：让大模型推理显存减半',
    text:
      'KV cache 在长上下文推理中占用大量显存。本文对比了 INT8 与 INT4 量化方案，并讨论了分组量化对精度的影响。' +
      '实验表明，KV cache quantization 可以在几乎不损失精度的情况下把显存占用降低一半。',
  },
};
