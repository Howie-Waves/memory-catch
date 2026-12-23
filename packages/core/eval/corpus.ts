/**
 * A small library with known answers, for measuring search quality (`pnpm eval:search`).
 * Texts are written for this purpose. `understood` pages carry what a model would have written about them;
 * the others are pages remembered automatically: original text only, no summary.
 */
export interface EvalPage {
  key: string;
  url: string;
  title: string;
  text: string;
  /** How many days before "now" the page was read. */
  daysAgo: number;
  understood?: { kind: string; summary: string; tags: string[]; keywords: string[] };
}

export const PAGES: EvalPage[] = [
  // ---- language models ----
  { key: 'nsa', url: 'https://arxiv.org/abs/2502.11089', daysAgo: 6, title: 'Native Sparse Attention: Hardware-Aligned and Natively Trainable Sparse Attention',
    text: 'Long-context modeling is crucial for next-generation language models, but standard attention is expensive. We present NSA, a natively trainable sparse attention mechanism. A dynamic hierarchical strategy combines coarse-grained token compression with fine-grained token selection, keeping global context and local precision. Models pretrained this way match full attention on long-context tasks.',
    understood: { kind: 'paper', summary: '提出可原生训练的稀疏注意力 NSA，用粗粒度压缩加细粒度选择降低长上下文的计算量。', tags: ['稀疏注意力', '长上下文'], keywords: ['稀疏注意力', 'sparse attention', 'NSA', '长上下文', 'long context'] } },
  { key: 'paged', url: 'https://arxiv.org/abs/2309.06180', daysAgo: 20, title: 'Efficient Memory Management for Large Language Model Serving with PagedAttention',
    text: 'Serving large language models at high throughput requires batching many requests, yet the key-value cache of each request is huge and grows dynamically. PagedAttention is inspired by virtual memory and paging in operating systems. On top of it we build vLLM, which achieves near-zero waste in KV cache memory and improves throughput by two to four times.' },
  { key: 'kvquant', url: 'https://blog.example.dev/kv-cache-quantization', daysAgo: 5, title: 'KV Cache 量化：让大模型推理显存减半',
    text: 'KV cache 在长上下文推理中占用大量显存，往往比模型权重本身还多。本文对比了 INT8 与 INT4 两种量化方案，并讨论了按通道分组量化对精度的影响。实验表明，在几乎不损失精度的情况下可以把显存占用降低一半，文末给出了在推理框架中开启的配置方法。',
    understood: { kind: 'article', summary: '对比 KV cache 的 INT8 和 INT4 量化方案，显存占用减半而精度几乎不变。', tags: ['大模型推理', '量化'], keywords: ['KV cache', '量化', 'quantization', '显存', '推理'] } },
  { key: 'moe', url: 'https://blog.example.dev/mixture-of-experts', daysAgo: 40, title: 'Mixture of Experts explained',
    text: 'A mixture-of-experts layer routes every token to a few expert networks instead of running all of them. The router learns which experts to use, and a balancing loss keeps the load even. This lets a model hold far more parameters while the cost of each token stays small.' },
  { key: 'lora', url: 'https://zhuanlan.zhihu.com/p/lora-notes', daysAgo: 33, title: 'LoRA 微调笔记：为什么低秩矩阵就够了',
    text: 'LoRA 冻结原模型的权重，只训练两个低秩矩阵的乘积。参数量少、显存占用低，一张消费级显卡就能微调七十亿参数的模型。秩 r 通常取 8 到 64，学习率要比全量微调大一些。合并权重后推理没有额外开销。' },
  // ---- retrieval ----
  { key: 'rageval', url: 'https://blog.example.dev/rag-evaluation', daysAgo: 12, title: 'How we evaluate retrieval-augmented generation',
    text: 'We measure a RAG system in two halves. For retrieval we label a hundred questions and track recall at five and mean reciprocal rank. For generation we check whether every claim is supported by the retrieved passages. Most failures come from retrieval: the right chunk was never found.',
    understood: { kind: 'article', summary: '把 RAG 评测拆成检索和生成两半：检索看召回率和 MRR，生成看每句话是否有依据。', tags: ['RAG', '评测'], keywords: ['检索增强生成', 'RAG', '评测', 'evaluation', '召回率', 'recall'] } },
  { key: 'bm25', url: 'https://notes.example.org/bm25', daysAgo: 50, title: 'BM25 是怎么打分的',
    text: 'BM25 由三个直觉组成：一个词出现得越多越相关，但收益递减；越稀有的词越有区分度；长文档天然包含更多的词，所以要按长度打折。k1 控制词频饱和的速度，b 控制长度归一化的力度。' },
  { key: 'vectordb', url: 'https://docs.example-vector.io/hnsw', daysAgo: 15, title: 'HNSW index parameters',
    text: 'HNSW builds a layered graph of nearest neighbours. M sets how many links each node keeps, efConstruction trades build time for quality, and ef controls recall at query time. For fewer than a hundred thousand vectors, an exact scan is usually fast enough and always correct.' },
  // ---- rust ----
  { key: 'rustasync', url: 'https://zhuanlan.zhihu.com/p/rust-async-intro', daysAgo: 7, title: 'Rust 异步编程入门：Future、async/await 与 Tokio 运行时',
    text: '本文介绍 Rust 的异步编程模型。Future 是惰性的，只有被执行器轮询时才会推进。async/await 语法让异步代码看起来像同步代码。Tokio 是最常用的异步运行时，提供任务调度、定时器和网络 IO。理解 Pin 与 Waker 是掌握异步 Rust 的关键。',
    understood: { kind: 'article', summary: '用 Future 的惰性、轮询和 Waker 讲清 Rust 异步模型，并介绍 Tokio 运行时。', tags: ['Rust', '异步编程'], keywords: ['Rust', '异步', 'async', 'Tokio', 'Future', 'Pin', 'Waker'] } },
  { key: 'tokiospawn', url: 'https://tokio.rs/tokio/tutorial/spawning', daysAgo: 7, title: 'Spawning | Tokio - An asynchronous Rust runtime',
    text: 'Tokio tasks are lightweight green threads created by passing an async block to tokio::spawn. A spawned task may run on another thread, so it must not borrow data owned outside the task. Move ownership into the task, or share it behind an Arc.' },
  { key: 'miniredis', url: 'https://github.com/tokio-rs/mini-redis', daysAgo: 8, title: 'tokio-rs/mini-redis: Incomplete Redis client and server implementation using Tokio',
    text: 'mini-redis is an idiomatic but incomplete implementation of a Redis client and server built with Tokio. It is meant as a larger learning example and covers framing, connection handling, graceful shutdown and publish/subscribe.' },
  { key: 'borrow', url: 'https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html', daysAgo: 60, title: 'References and Borrowing - The Rust Programming Language',
    text: 'A reference lets you refer to a value without taking ownership of it. At any time you can have either one mutable reference or any number of immutable references. The compiler rejects dangling references, so a reference never outlives the data it points to.' },
  // ---- python ----
  { key: 'asyncio', url: 'https://docs.python.org/3/library/asyncio-task.html', daysAgo: 9, title: 'Coroutines and Tasks — Python documentation',
    text: 'asyncio.gather runs awaitables concurrently and returns their results in order. asyncio.timeout limits how long a block may take and cancels it when the deadline passes. A TaskGroup waits for all of its tasks and cancels the rest when one of them fails.' },
  { key: 'pandas', url: 'https://pandas.example.org/groupby', daysAgo: 28, title: 'Group by: split-apply-combine',
    text: 'Group by means splitting the data into groups, applying a function to each group independently and combining the results. Use agg for summary statistics, transform to keep the original shape and filter to drop whole groups.' },
  { key: 'gil', url: 'https://sspai.example.com/python-gil', daysAgo: 45, title: 'Python 的全局解释器锁到底影响了什么',
    text: '全局解释器锁让同一时刻只有一个线程执行字节码，所以计算密集的多线程程序并不会更快。等待网络和磁盘时锁会释放，爬虫一类的程序用多线程仍然有效。计算密集的任务应该用多进程，或者把热点放进 C 扩展。' },
  // ---- web and payments ----
  { key: 'webhook', url: 'https://docs.stripe.com/webhooks/signature', daysAgo: 11, title: 'Check the webhook signatures | Stripe Documentation',
    text: 'Stripe signs the webhook events it sends to your endpoint by including a signature in the Stripe-Signature header. Verify it with your endpoint secret, using the raw request body, so you know the event was sent by Stripe and not by a third party. Reject events whose timestamp is too old to prevent replay attacks.' },
  { key: 'idempotency', url: 'https://blog.example.dev/idempotency-keys', daysAgo: 26, title: '支付接口的幂等性设计',
    text: '网络超时以后客户端会重试，如果服务端不做处理，用户就会被扣两次钱。常见做法是由客户端生成幂等键，服务端把第一次的结果存下来，同一个键再来时直接返回旧结果。要注意并发到达的两个相同请求，需要靠数据库的唯一约束兜底。',
    understood: { kind: 'article', summary: '用幂等键加唯一约束，避免支付重试导致重复扣款。', tags: ['支付', '后端'], keywords: ['幂等', 'idempotency', '重试', '支付', '唯一约束'] } },
  { key: 'sse', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events', daysAgo: 13, title: 'Using server-sent events - Web APIs | MDN',
    text: 'With server-sent events a page receives a stream of messages over one long-lived HTTP response. The browser reconnects by itself when the connection drops and sends the id of the last event it saw. The stream is one-way: use fetch to send data back.' },
  { key: 'cors', url: 'https://juejin.cn/post/cors-explained', daysAgo: 38, title: '跨域请求被拦截了？一文讲清 CORS',
    text: '浏览器的同源策略不允许脚本读取别的网站返回的数据。服务端通过 Access-Control-Allow-Origin 响应头声明允许谁来读。带自定义头或者 JSON 内容的请求会先发一次预检 OPTIONS。携带 Cookie 时不能使用通配符。' },
  { key: 'csrgrid', url: 'https://css.example.org/grid-guide', daysAgo: 70, title: 'A guide to CSS grid layout',
    text: 'Grid lays out content in rows and columns at the same time. Define tracks with grid-template-columns, let items span several tracks, and use minmax with auto-fit to build responsive galleries without media queries.' },
  { key: 'reactfx', url: 'https://react.dev/learn/you-might-not-need-an-effect', daysAgo: 18, title: 'You Might Not Need an Effect – React',
    text: 'Effects are an escape hatch for synchronising with systems outside React. If you can calculate something during rendering, you do not need an effect. To reset state when a prop changes, pass a different key. Fetching data in an effect needs cleanup to avoid race conditions.' },
  // ---- databases and systems ----
  { key: 'sqlitewal', url: 'https://www.sqlite.org/wal.html', daysAgo: 22, title: 'Write-Ahead Logging',
    text: 'In WAL mode changes are appended to a separate log file and later moved into the database by a checkpoint. Readers do not block writers and a writer does not block readers. All processes using the database must be on the same machine, because the index is kept in shared memory.' },
  { key: 'pgindex', url: 'https://blog.example.dev/postgres-index', daysAgo: 55, title: '为什么 Postgres 没有用上你的索引',
    text: '查询规划器估算走索引比全表扫描更贵时，就不会使用索引。常见原因有：条件命中的行太多、对列做了函数运算、统计信息过期。用 EXPLAIN ANALYZE 看实际行数和估计行数的差距，再决定是更新统计信息还是建表达式索引。' },
  { key: 'dockerlayer', url: 'https://docs.docker.example/build-cache', daysAgo: 16, title: 'Optimize cache usage in builds',
    text: 'Every instruction in a Dockerfile creates a layer, and a changed layer invalidates everything after it. Copy the lock file and install dependencies before copying the source code, so that editing code does not reinstall packages. Multi-stage builds keep the final image small.' },
  { key: 'k8sprobe', url: 'https://kubernetes.example/probes', daysAgo: 48, title: 'Configure liveness, readiness and startup probes',
    text: 'A liveness probe restarts a container that has stopped responding. A readiness probe decides whether a pod receives traffic. A startup probe protects slow starting applications from being killed before they are up.' },
  { key: 'launchd', url: 'https://notes.example.org/launchd', daysAgo: 30, title: 'macOS 开机自启：launchd 与 plist 入门',
    text: 'launchd 负责在开机或登录时启动后台程序。把 plist 文件放进 LaunchAgents 目录，RunAtLoad 表示登录时启动，KeepAlive 表示退出后自动拉起。用 launchctl print 查看状态，日志路径由 StandardOutPath 指定。' },
  // ---- study and life ----
  { key: 'thesis', url: 'https://guide.example.edu.cn/thesis-writing', daysAgo: 10, title: '学位论文写作指南：从开题到答辩',
    text: '开题阶段要讲清楚研究问题、已有工作的不足和你的切入点。写作时先完成方法和实验，再写引言。每一章开头用一段话说明这一章回答什么问题。答辩前准备好三分钟版本，并预想评委会问的十个问题。' },
  { key: 'ttest', url: 'https://stats.example.org/t-test', daysAgo: 35, title: 'p 值与 t 检验的直观理解',
    text: 'p 值是在原假设成立的前提下，观察到当前或更极端结果的概率，它不是原假设为真的概率。样本量很大时，微小而没有意义的差异也会显著，所以要同时报告效应量和置信区间。' },
  { key: 'noise', url: 'https://www.bilibili.com/video/BV1noise', daysAgo: 4, title: '降噪耳机横评：地铁、飞机和办公室哪款更合适',
    text: '这期视频测试了六款降噪耳机在地铁、飞机和办公室三个场景的表现，并对比了佩戴两小时后的舒适度、通话质量和续航。低频降噪最好的一款在人声环境下反而不占优势。' },
  { key: 'cookies', url: 'https://food.example.com/butter-cookies', daysAgo: 3, title: '黄油曲奇的做法',
    text: '黄油提前软化，加糖粉打发到颜色变浅，分两次加入蛋液，最后筛入低筋面粉拌匀。挤花后冷藏十分钟，一百七十度烤十五分钟左右，边缘上色即可出炉。' },
  { key: 'kyoto', url: 'https://travel.example.com/kyoto-autumn', daysAgo: 75, title: '京都赏枫四日行程',
    text: '第一天去岚山和竹林，傍晚在渡月桥看日落。第二天清早去清水寺，人会少很多。第三天安排东福寺和伏见稻荷大社。十一月下旬是红叶最好的时候，住处最好提前两个月订。' },
  { key: 'visa', url: 'https://immi.example.gov.au/student-visa', daysAgo: 21, title: 'Student visa: work conditions',
    text: 'Student visa holders can work a limited number of hours per fortnight while their course is in session and without a limit during scheduled breaks. Volunteer work that is part of the course does not count towards the limit.' },
  { key: 'gitrebase', url: 'https://stackoverflow.com/questions/undo-a-git-rebase', daysAgo: 14, title: 'Undoing a git rebase - Stack Overflow',
    text: 'The easiest way is to find the commit the branch pointed at before the rebase in the reflog, then reset the branch to it with git reset --hard. ORIG_HEAD usually still points at it if you have done nothing else since.' },
  // ---- look-alikes: same subject as a page above, but another time, site or type ----
  { key: 'anc-guide', url: 'https://sspai.example.com/anc-guide', daysAgo: 65, title: '降噪耳机选购指南：原理、参数和误区',
    text: '主动降噪靠麦克风拾取环境噪声，再播放相反的声波把它抵消。标称的降噪深度只反映单一频点，不能代表实际体验。选购时先确定使用场景，再看佩戴方式、续航和通话麦克风。' },
  { key: 'flashattn', url: 'https://blog.example.dev/flash-attention', daysAgo: 90, title: 'FlashAttention 和稀疏注意力有什么区别',
    text: 'FlashAttention 并没有减少计算量，而是通过分块减少显存读写，结果和标准注意力完全一致。稀疏注意力则是主动放弃一部分位置，用近似换速度。两者可以同时使用。' },
  { key: 'rustcourse', url: 'https://course.example.rs/advance/async', daysAgo: 52, title: 'Rust 语言圣经：async/await 异步编程',
    text: '异步编程允许同时处理大量网络连接而不必创建大量线程。async 标记的函数返回一个 Future，调用它并不会立即执行。使用 await 可以等待另一个 Future 完成，期间线程可以去执行别的任务。' },
  { key: 'redisdocs', url: 'https://redis.example.io/persistence', daysAgo: 8, title: 'Redis persistence: RDB snapshots and the append-only file',
    text: 'RDB persistence writes point-in-time snapshots of the dataset at intervals. The append-only file logs every write and replays it at startup. Use both for the best durability; use neither when Redis is only a cache.' },
  { key: 'cheesecake', url: 'https://food.example.com/basque-cheesecake', daysAgo: 44, title: '巴斯克芝士蛋糕的做法',
    text: '奶油奶酪室温软化后加糖搅拌顺滑，依次加入鸡蛋、淡奶油和少量淀粉，过筛倒入垫好油纸的模具。二百二十度烤二十五分钟，表面深色、中心还会晃动就可以取出，冷藏一夜再切。' },
  { key: 'defense', url: 'https://www.bilibili.com/video/BV1defense', daysAgo: 9, title: '论文答辩 PPT 怎么做才清楚',
    text: '这期视频讲答辩幻灯片的结构：一页讲清背景，两页讲方法，实验结果只放最关键的一张图。每页一个结论，字号不要小于二十四。最后留一页备用，回答评委可能追问的细节。' },
];

/** Pages that were only glanced at: in the browser history, never saved. */
export const HISTORY = [
  { key: 'h-lyrics', url: 'https://music.example.com/lyrics/chengdu', title: '成都 - 歌词 - 在线音乐', daysAgo: 2 },
  { key: 'h-flight', url: 'https://flights.example.com/mel-pvg', title: '墨尔本到上海机票查询', daysAgo: 1 },
  { key: 'h-tmux', url: 'https://github.com/tmux/tmux/wiki/Getting-Started', title: 'Getting Started · tmux/tmux Wiki', daysAgo: 9 },
];

export interface EvalQuery {
  q: string;
  group: 'words' | 'vague' | 'zh→en' | 'en→zh' | 'time' | 'type+site' | 'history' | 'nothing';
  /** Any of these on top is right. Empty = nothing relevant exists, so nothing should be returned. */
  expect: string[];
}

export const QUERIES: EvalQuery[] = [
  { group: 'words', q: 'sparse attention', expect: ['nsa'] },
  { group: 'words', q: 'KV cache 量化', expect: ['kvquant'] },
  { group: 'words', q: 'Tokio spawn', expect: ['tokiospawn'] },
  { group: 'words', q: 'webhook signature', expect: ['webhook'] },
  { group: 'words', q: '全局解释器锁', expect: ['gil'] },
  { group: 'words', q: 'EXPLAIN ANALYZE', expect: ['pgindex'] },
  { group: 'words', q: 'liveness probe', expect: ['k8sprobe'] },
  { group: 'words', q: 'PagedAttention', expect: ['paged'] },
  { group: 'vague', q: '怎么避免用户被重复扣款', expect: ['idempotency'] },
  { group: 'vague', q: '一张普通显卡怎么微调大模型', expect: ['lora'] },
  { group: 'vague', q: '为什么数据库查询还是全表扫描', expect: ['pgindex'] },
  { group: 'vague', q: 'how to undo a rebase that went wrong', expect: ['gitrebase'] },
  { group: 'vague', q: 'only run a few networks per token to save compute', expect: ['moe'] },
  { group: 'vague', q: '答辩要怎么准备', expect: ['thesis', 'defense'] },
  { group: 'vague', q: '让程序登录后自动启动', expect: ['launchd'] },
  { group: 'zh→en', q: '协程 并发 超时', expect: ['asyncio'] },
  { group: 'zh→en', q: '混合专家模型', expect: ['moe'] },
  { group: 'zh→en', q: '学生签证每周能打工多少小时', expect: ['visa'] },
  { group: 'zh→en', q: 'Docker 构建缓存怎么利用', expect: ['dockerlayer'] },
  { group: 'zh→en', q: '分页注意力 显存管理', expect: ['paged'] },
  { group: 'zh→en', q: '分组聚合统计', expect: ['pandas'] },
  { group: 'zh→en', q: '预写日志 读写不互相阻塞', expect: ['sqlitewal'] },
  { group: 'en→zh', q: 'cross-origin requests blocked by the browser', expect: ['cors'] },
  { group: 'en→zh', q: 'autumn leaves trip itinerary in Kyoto', expect: ['kyoto'] },
  { group: 'en→zh', q: 'what does a p-value really mean', expect: ['ttest'] },
  { group: 'en→zh', q: 'fine-tuning with low-rank matrices', expect: ['lora'] },
  { group: 'time', q: '上周看的那篇讲稀疏注意力的论文', expect: ['nsa'] },
  { group: 'time', q: '前几天看的耳机评测', expect: ['noise'] },
  { group: 'time', q: '上周看过的 Rust 资料', expect: ['rustasync', 'tokiospawn', 'miniredis'] },
  { group: 'time', q: '三天前看的那个做法', expect: ['cookies'] },
  { group: 'time', q: '上周的论文', expect: ['nsa'] },
  { group: 'time', q: '上个月看的讲 p 值的文章', expect: ['ttest'] },
  { group: 'time', q: '两个月前看的耳机选购文章', expect: ['anc-guide'] },
  { group: 'type+site', q: '讲 KV cache 的论文', expect: ['paged'] },
  { group: 'type+site', q: 'B站那个讲答辩的视频', expect: ['defense'] },
  { group: 'type+site', q: 'Stack Overflow 上怎么撤销 rebase', expect: ['gitrebase'] },
  { group: 'type+site', q: '知乎上讲 Rust 的文章', expect: ['rustasync'] },
  { group: 'type+site', q: 'GitHub 上那个用 Tokio 写的 redis 项目', expect: ['miniredis'] },
  { group: 'type+site', q: 'B站那个讲耳机的视频', expect: ['noise'] },
  { group: 'type+site', q: 'site:stackoverflow.com rebase', expect: ['gitrebase'] },
  { group: 'history', q: '成都 歌词', expect: ['h-lyrics'] },
  { group: 'history', q: '墨尔本 机票', expect: ['h-flight'] },
  { group: 'history', q: 'tmux wiki', expect: ['h-tmux'] },
  { group: 'history', q: '昨天看的机票', expect: ['h-flight'] },
  { group: 'nothing', q: '红烧肉怎么做', expect: [] },
  { group: 'nothing', q: 'how to train a puppy', expect: [] },
  { group: 'nothing', q: '量子纠缠实验', expect: [] },
  { group: 'nothing', q: 'mortgage interest rates', expect: [] },
  { group: 'nothing', q: '考驾照科目二技巧', expect: [] },
  { group: 'nothing', q: 'symptoms of iron deficiency', expect: [] },
];

/** Written after the search was tuned, without looking at how it works, to check that it did not just learn the list above. */
export const HELD_OUT: EvalQuery[] = [
  { group: 'vague', q: '显存不够怎么办', expect: ['kvquant', 'lora'] },
  { group: 'words', q: 'vLLM', expect: ['paged'] },
  { group: 'vague', q: '长文本处理的注意力优化', expect: ['nsa', 'flashattn'] },
  { group: 'vague', q: 'how to find the nearest neighbours quickly', expect: ['vectordb'] },
  { group: 'words', q: 'k1 和 b 参数', expect: ['bm25'] },
  { group: 'zh→en', q: '检索质量怎么评估', expect: ['rageval'] },
  { group: 'words', q: 'green threads', expect: ['tokiospawn'] },
  { group: 'zh→en', q: '可变引用只能有一个', expect: ['borrow'] },
  { group: 'vague', q: 'Python 多线程为什么不快', expect: ['gil'] },
  { group: 'vague', q: 'cancel a task when it takes too long', expect: ['asyncio'] },
  { group: 'zh→en', q: '验证请求是不是 Stripe 发来的', expect: ['webhook'] },
  { group: 'en→zh', q: 'user charged twice after a timeout', expect: ['idempotency'] },
  { group: 'zh→en', q: '浏览器自动重连的消息推送', expect: ['sse'] },
  { group: 'en→zh', q: 'OPTIONS request before POST', expect: ['cors'] },
  { group: 'zh→en', q: '画廊布局', expect: ['csrgrid'] },
  { group: 'zh→en', q: '切换用户时重置组件状态', expect: ['reactfx'] },
  { group: 'zh→en', q: '数据库写的时候能不能读', expect: ['sqlitewal'] },
  { group: 'en→zh', q: 'why is my index not used', expect: ['pgindex'] },
  { group: 'zh→en', q: '改一行代码就重新安装依赖', expect: ['dockerlayer'] },
  { group: 'zh→en', q: '容器启动太慢被杀掉', expect: ['k8sprobe'] },
  { group: 'en→zh', q: 'run a script at login on a mac', expect: ['launchd'] },
  { group: 'vague', q: '论文引言什么时候写', expect: ['thesis'] },
  { group: 'words', q: '样本量大 显著', expect: ['ttest'] },
  { group: 'vague', q: '烤饼干', expect: ['cookies'] },
  { group: 'en→zh', q: 'Basque cake recipe', expect: ['cheesecake'] },
  { group: 'words', q: '岚山 竹林', expect: ['kyoto'] },
  { group: 'zh→en', q: '留学生打工限制', expect: ['visa'] },
  { group: 'words', q: 'reflog', expect: ['gitrebase'] },
  { group: 'zh→en', q: 'RDB 和 AOF 的区别', expect: ['redisdocs'] },
  { group: 'time', q: '九月看的京都攻略', expect: ['kyoto'] },
  { group: 'time', q: '上个月在知乎看的微调笔记', expect: ['lora'] },
  { group: 'time', q: '两周前看的 git 问题', expect: ['gitrebase'] },
  { group: 'type+site', q: 'React 官网讲 effect 的文章', expect: ['reactfx'] },
  { group: 'history', q: '成都那首歌', expect: ['h-lyrics'] },
  { group: 'history', q: '飞上海的航班', expect: ['h-flight'] },
  { group: 'nothing', q: '刚买的相机说明书', expect: [] },
  { group: 'nothing', q: '世界杯 决赛 比分', expect: [] },
  { group: 'nothing', q: 'guitar chords for beginners', expect: [] },
];
