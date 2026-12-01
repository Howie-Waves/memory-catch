/**
 * Fills a running Memory-Catch service with a few realistic capture sessions,
 * for demos and UI work.  Usage: node scripts/seed-demo.mjs [http://localhost:7749]
 */
const base = (process.argv[2] ?? 'http://localhost:7749').replace(/\/$/, '');

const sessions = [
  {
    source: 'window',
    tabs: [
      {
        url: 'https://arxiv.org/abs/2502.11089',
        title: 'Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention',
        text: 'Long-context modeling is crucial for next-generation language models, yet the high computational cost of standard attention mechanisms poses significant computational challenges. Sparse attention offers a promising direction for improving efficiency while maintaining model capabilities. We present NSA, a Natively trainable Sparse Attention mechanism that integrates algorithmic innovations with hardware-aligned optimizations to achieve efficient long-context modeling.\n\nNSA employs a dynamic hierarchical sparse strategy, combining coarse-grained token compression with fine-grained token selection to preserve both global context awareness and local precision. Experiments show that models pretrained with NSA maintain or exceed Full Attention models across general benchmarks, long-context tasks, and instruction-based reasoning.',
        meta: { authors: ['Jingyang Yuan', 'Huazuo Gao', 'Damai Dai'], arxivId: '2502.11089', publishedAt: '2025-02-16' },
      },
      {
        url: 'https://arxiv.org/abs/2309.06180',
        title: 'Efficient Memory Management for Large Language Model Serving with PagedAttention',
        text: 'High throughput serving of large language models requires batching sufficiently many requests at a time. However, existing systems struggle because the key-value cache (KV cache) memory for each request is huge and grows and shrinks dynamically. We propose PagedAttention, an attention algorithm inspired by the classical virtual memory and paging techniques in operating systems. On top of it, we build vLLM, an LLM serving system that achieves near-zero waste in KV cache memory and flexible sharing of KV cache within and across requests.\n\nOur evaluations show that vLLM improves the throughput of popular LLMs by 2-4x with the same level of latency compared to the state-of-the-art systems.',
        meta: { authors: ['Woosuk Kwon', 'Zhuohan Li'], arxivId: '2309.06180', publishedAt: '2023-09-12' },
      },
      {
        url: 'https://blog.example.dev/kv-cache-quantization',
        title: 'KV Cache 量化：让大模型推理显存减半',
        text: 'KV cache 在长上下文推理中占用大量显存，往往比模型权重本身还多。本文对比了 INT8 与 INT4 两种量化方案，并讨论了按通道分组量化对精度的影响。\n\n实验表明，KV cache quantization 可以在几乎不损失精度的情况下把显存占用降低一半，配合 PagedAttention 能进一步提升吞吐。文末给出了在 vLLM 中开启 FP8 KV cache 的配置方法。',
      },
    ],
  },
  {
    source: 'idle',
    tabs: [
      {
        url: 'https://zhuanlan.zhihu.com/p/rust-async-intro',
        title: 'Rust 异步编程入门：Future、async/await 与 Tokio 运行时',
        text: '本文介绍 Rust 的异步编程模型。Future 是惰性的，只有被执行器轮询时才会推进。async/await 语法让异步代码看起来像同步代码。\n\nTokio 是最常用的异步运行时，提供了任务调度、定时器和网络 IO。理解 Pin 与 Waker 是掌握异步 Rust 的关键：Waker 负责在 IO 就绪时唤醒任务，Pin 保证自引用的 Future 不会被移动。',
      },
      {
        url: 'https://tokio.rs/tokio/tutorial/spawning',
        title: 'Spawning | Tokio - An asynchronous Rust runtime',
        text: 'Tokio tasks are asynchronous green threads. They are created by passing an async block to tokio::spawn. The spawned task may execute on the current thread or another runtime thread. Tasks in Tokio are very lightweight: under the hood they require only a single allocation and 64 bytes of memory.\n\nWhen you spawn a task on the Tokio runtime, its type lifetime must be static. This means the spawned task must not contain any references to data owned outside the task.',
      },
      {
        url: 'https://github.com/tokio-rs/mini-redis',
        title: 'tokio-rs/mini-redis: Incomplete Redis client and server implementation using Tokio',
        text: 'mini-redis is an incomplete, idiomatic implementation of a Redis client and server built with Tokio. The intent of this project is to provide a larger example of writing a Tokio application. It covers framing, connection handling, graceful shutdown and pub/sub.',
      },
    ],
  },
  {
    source: 'tab',
    tabs: [
      {
        url: 'https://docs.stripe.com/webhooks/signature',
        title: 'Check the webhook signatures | Stripe Documentation',
        text: 'Stripe can optionally sign the webhook events it sends to your endpoints by including a signature in each event’s Stripe-Signature header. This allows you to verify that the events were sent by Stripe, not by a third party. You can verify signatures either using our official libraries, or manually using your own solution.\n\nBefore you can verify signatures, you need to retrieve your endpoint’s secret from your Dashboard’s Webhooks settings. Stripe generates a unique secret key for each endpoint.',
      },
      {
        url: 'https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events',
        title: 'Using server-sent events - Web APIs | MDN',
        text: 'Developing a web application that uses server-sent events is straightforward. You need a bit of code on the server to stream events to the front-end, but the client side code works almost identically to websockets in part of handling incoming events. This is a one-way connection, so you cannot send events from a client to a server.\n\nThe server-side script that sends events needs to respond using the MIME type text/event-stream. Each notification is sent as a block of text terminated by a pair of newlines.',
      },
    ],
  },
];

let key = Date.now();
for (const session of sessions) {
  const body = {
    clientSessionKey: `demo-${key++}`,
    source: session.source,
    tabs: session.tabs.map((tab) => ({
      url: tab.url,
      title: tab.title,
      tabMeta: { closed: true },
      content: { kind: 'html', text: tab.text, ...(tab.meta ? { meta: tab.meta } : {}) },
    })),
  };
  const response = await fetch(`${base}/api/v1/captures`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`capture failed: ${response.status} ${await response.text()}`);
  const result = await response.json();
  console.log(`session ${result.sessionId}: ${result.results.length} tabs`);
}
