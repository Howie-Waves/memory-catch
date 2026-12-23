/**
 * Chinese ↔ English terms that mean the same thing, so that a word in one language also finds pages that
 * only use the other ("协程" → "coroutine"). Semantic search covers meaning in general; this covers exact
 * technical terms, where it is weakest.
 *
 * One group per line, forms separated by "=". After ">" come forms that are only searched *for*: they are too
 * ambiguous to trigger the group themselves ("进程 > process": 进程 also finds "process", not the other way round).
 */
const GROUPS = `
大语言模型 = 大模型 = llm = large language model
注意力机制 = 注意力 = attention mechanism > attention
稀疏注意力 = sparse attention
自注意力 = self attention
多头注意力 = multi head attention
分页注意力 = paged attention = pagedattention
上下文窗口 = context window
长上下文 = long context
混合专家 = mixture of experts > moe
预训练 = pretraining = pre training
微调 = fine tuning = finetuning = fine tune
低秩 = low rank
量化 = quantization = quantisation
蒸馏 = distillation
推理加速 = inference acceleration
推理 > inference = reasoning
思维链 = chain of thought
强化学习 = reinforcement learning > rlhf
对齐 > alignment
提示词 = prompt engineering > prompt
提示注入 = prompt injection
智能体 = ai agent > agent
工具调用 = 函数调用 = function calling = tool calling = tool use
检索增强生成 = 检索增强 = rag = retrieval augmented generation
向量数据库 = vector database = vector store
向量检索 = 语义检索 = 语义搜索 = semantic search = vector search
词嵌入 = 嵌入向量 = embeddings = embedding
召回率 = recall
精确率 = precision
重排 = 重排序 = reranking = reranker = rerank
幻觉 = hallucination
分词 = tokenization = tokenizer
困惑度 = perplexity
扩散模型 = diffusion model
生成对抗网络 = generative adversarial network > gan
卷积神经网络 = convolutional neural network > cnn
循环神经网络 = recurrent neural network > rnn
神经网络 = neural network
深度学习 = deep learning
机器学习 = machine learning
计算机视觉 = computer vision
目标检测 = object detection
图像分割 = image segmentation
自然语言处理 = natural language processing = nlp
机器翻译 = machine translation
情感分析 = sentiment analysis
知识图谱 = knowledge graph
推荐系统 = recommender system = recommendation system
迁移学习 = transfer learning
联邦学习 = federated learning
过拟合 = overfitting
正则化 = regularization = regularisation
梯度下降 = gradient descent
反向传播 = backpropagation = back propagation
损失函数 = loss function
激活函数 = activation function
学习率 = learning rate
归一化 = normalization = normalisation
残差 = residual
位置编码 = positional encoding = position embedding
显存 = gpu memory = vram > kv cache memory
基准测试 = benchmark
数据集 = dataset
消融实验 = ablation study > ablation
决策树 = decision tree
随机森林 = random forest
支持向量机 = support vector machine
聚类 = clustering
降维 = dimensionality reduction
主成分分析 = principal component analysis > pca
回归分析 = regression analysis > regression
线性回归 = linear regression
逻辑回归 = logistic regression
贝叶斯 = bayesian > bayes
马尔可夫 = markov
蒙特卡洛 = monte carlo
假设检验 = hypothesis testing = hypothesis test
置信区间 = confidence interval
显著性 = statistical significance > significance
标准差 = standard deviation
方差 = variance
相关性 = correlation
因果推断 = causal inference
时间序列 = time series
异步编程 = asynchronous programming > async
异步 = asynchronous = async
并发 = concurrency = concurrent = concurrently
并行 = parallelism > parallel
协程 = coroutine
线程池 = thread pool
多线程 = multithreading = multi threading
线程 > thread
多进程 = multiprocessing
进程 > process
死锁 = deadlock
竞态 = 竞态条件 = race condition
互斥锁 = mutex
全局解释器锁 = global interpreter lock = gil
事件循环 = event loop
运行时 = runtime
垃圾回收 = garbage collection
内存泄漏 = memory leak
内存管理 = memory management
所有权 = ownership
生命周期 = lifetime = lifecycle
借用检查 = borrow checker
指针 = pointer
泛型 = generics
闭包 = closure
装饰器 = decorator
迭代器 = iterator
生成器 > generator
递归 = recursion
动态规划 = dynamic programming
二叉树 = binary tree
哈希表 = hash table = hash map = hashmap
链表 = linked list
图算法 = graph algorithm
排序算法 = sorting algorithm
时间复杂度 = time complexity
编译器 = compiler
解释器 = interpreter
正则表达式 = regular expression = regex
类型系统 = type system
静态类型 = static typing
面向对象 = object oriented
函数式编程 = functional programming
设计模式 = design pattern
依赖注入 = dependency injection
重构 = refactoring > refactor
单元测试 = unit test = unit testing
集成测试 = integration test = integration testing
端到端测试 = end to end test = e2e test
代码审查 = code review
调试 = debugging > debug
日志 > logging = logs = log
监控 > monitoring
性能优化 = performance optimization = performance tuning
负载均衡 = load balancing = load balancer
反向代理 = reverse proxy
消息队列 = message queue
缓存 = cache = caching
分布式 = distributed
微服务 = microservice = microservices
一致性 = consistency
共识算法 = consensus algorithm > consensus
高可用 = high availability
限流 = rate limiting = rate limit
熔断 = circuit breaker
幂等 = 幂等性 = idempotency = idempotent
重试 > retry = retries
超时 = timeout > deadline
事务 = transaction
隔离级别 = isolation level
索引 = database index > index
全表扫描 = full table scan = sequential scan
查询优化 = query optimization = query planner
预写日志 = write ahead log = write ahead logging > wal
分库分表 = sharding
分区 = partitioning > partition
主从复制 = replication
备份 = backup
迁移 > migration
聚合 = aggregation > aggregate
分组 = group by = groupby
窗口函数 = window function
数据库 = database
数据仓库 = data warehouse
数据清洗 = data cleaning
数据可视化 = data visualization = data visualisation
爬虫 = web scraping = web crawler = crawler = scraper
容器 = container
镜像 > docker image = image
构建缓存 = build cache
编排 = orchestration
集群 = cluster
探针 = probe
存活探针 = liveness probe
就绪探针 = readiness probe
持续集成 = continuous integration > ci
部署 = deployment > deploy
回滚 = rollback
变基 = rebase
合并冲突 = merge conflict
版本控制 = version control
操作系统 = operating system
虚拟内存 = virtual memory
文件系统 = file system = filesystem
系统调用 = system call = syscall
守护进程 = daemon
开机自启 = 自动启动 = launch at login = autostart
命令行 = command line = cli
终端 = terminal
网络协议 = network protocol
跨域 = cross origin = cors
同源策略 = same origin policy
预检请求 = preflight request
服务器推送 = 服务端推送 = server sent events > sse
长连接 = persistent connection = keep alive
身份验证 = 认证 = authentication
授权 = authorization = authorisation
单点登录 = single sign on = sso
令牌 = access token > token
签名 = signature
加密 = encryption
哈希 = hash
漏洞 = vulnerability
跨站脚本 = cross site scripting = xss
跨站请求伪造 = csrf = cross site request forgery
注入攻击 = injection attack
重放攻击 = replay attack
防火墙 = firewall
回调 > callback
网关 = api gateway > gateway
接口文档 = api reference = api documentation
前端 = front end = frontend
后端 = back end = backend
组件 = component
状态管理 = state management
副作用 = side effect > effect
渲染 = rendering > render
服务端渲染 = server side rendering = ssr
响应式布局 = 响应式设计 = responsive design = responsive layout
网格布局 = css grid = grid layout
弹性布局 = flexbox
选择器 = selector
动画 = animation
打包 = bundling = bundler
懒加载 = lazy loading
虚拟列表 = virtual list = virtualized list
无障碍 = accessibility
浏览器扩展 = 浏览器插件 = browser extension = chrome extension
插件 = plugin
脚手架 = scaffold = boilerplate
包管理器 = package manager
开源 = open source
许可证 = license
路线图 = roadmap
产品经理 = product manager
用户体验 = user experience > ux
用户增长 = user growth
商业模式 = business model
定价 = pricing
订阅 > subscription
退款 = refund
扣款 > charge = payment
支付 = payment
创业 = startup
融资 = fundraising
估值 = valuation
财报 = earnings report
通货膨胀 = inflation
利率 = interest rate
股票 = stock market > stocks
供应链 = supply chain
简历 = resume = curriculum vitae
面试 = job interview > interview
求职 = job hunting = job search
实习 = internship
学生签证 = student visa
签证 = visa
打工 = part time job = part time work
奖学金 = scholarship
学位论文 = 毕业论文 = thesis = dissertation
论文写作 = academic writing
文献综述 = literature review
参考文献 = bibliography
同行评审 = peer review
答辩 = thesis defense = thesis defence = viva
时间管理 = time management
笔记 = note taking
番茄工作法 = pomodoro
睡眠 = sleep
健身 = workout = fitness
减脂 = 减肥 = weight loss = fat loss
蛋白质 = protein
食谱 = 菜谱 = recipe
烘焙 = baking
咖啡 = coffee
旅行 = 旅游 = travel
行程 = itinerary
机票 = flight ticket = plane ticket = airfare > flights
酒店 = hotel
租房 = rental > renting = rent
降噪耳机 = noise cancelling headphones = noise canceling headphones
耳机 = headphones = earphones = earbuds
键盘 = keyboard
显示器 = monitor display > monitor
相机 = camera
评测 = 测评 = review > evaluation = benchmark
教程 = tutorial
入门 = getting started = beginner guide > introduction = beginner
最佳实践 = best practices = best practice
速查表 = cheat sheet = cheatsheet
常见问题 = faq
对比 = comparison
红叶 = 赏枫 = autumn leaves = fall foliage
歌词 = lyrics
电影 = movie = film
播客 = podcast
新闻 > news
量子计算 = quantum computing
区块链 = blockchain
物联网 = internet of things > iot
自动驾驶 = autonomous driving = self driving
机器人 = robot = robotics
气候变化 = climate change
可再生能源 = renewable energy
`;

const HAN = /\p{Script=Han}/u;

/** Every way to say a term → the other ways to say it (lower case; English words separated by single spaces). */
function parse(): Map<string, string[]> {
  const entries = new Map<string, string[]>();
  for (const line of GROUPS.trim().split('\n')) {
    const [both = '', onlyTarget = ''] = line.split('>');
    const split = (part: string) => part.split('=').map((form) => form.trim()).filter(Boolean);
    const triggers = split(both);
    const all = [...triggers, ...split(onlyTarget)];
    for (const form of triggers) {
      entries.set(form, [...new Set([...(entries.get(form) ?? []), ...all.filter((other) => other !== form)])]);
    }
  }
  return entries;
}

const ENTRIES = parse();
/** How far to look ahead: characters of the longest Chinese form, words of the longest English one. */
const MAX_HAN = Math.max(...[...ENTRIES.keys()].filter((form) => HAN.test(form)).map((form) => form.length));
const MAX_WORDS = Math.max(...[...ENTRIES.keys()].filter((form) => !HAN.test(form)).map((form) => form.split(' ').length));

/** Runs of Chinese, and single words of any other script ("RAG检索" → RAG, 检索). */
const TOKEN = /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu;

export interface GlossaryMatch {
  /** Where the term is in the text. */
  start: number;
  end: number;
  /** The term as written, then its other forms. */
  forms: string[];
}

/** The other forms of an English term, also when it is written in the plural. */
const lookupWords = (form: string) => ENTRIES.get(form) ?? ENTRIES.get(form.replace(/s$/, '')) ?? ENTRIES.get(form.replace(/es$/, ''));

/**
 * Finds known terms in a text, longest first, without overlaps. English terms match whole words, with a space or
 * a hyphen between them. A lookup per position: one pattern of all terms takes the regex engine seconds to build.
 */
export function glossaryMatches(text: string): GlossaryMatch[] {
  const matches: GlossaryMatch[] = [];
  const add = (start: number, end: number, others: string[]) => matches.push({ start, end, forms: [text.slice(start, end).toLowerCase(), ...others] });
  const tokens = [...text.matchAll(TOKEN)].map((match) => ({ start: match.index, end: match.index + match[0].length, han: HAN.test(match[0]) }));
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.han) {
      for (let at = token.start; at < token.end; at++) {
        for (let end = Math.min(token.end, at + MAX_HAN); end > at; end--) {
          const others = ENTRIES.get(text.slice(at, end));
          if (!others) continue;
          add(at, end, others);
          at = end - 1;
          break;
        }
      }
      continue;
    }
    // how many of the following words belong together: "chain-of thought", but not "chain, of thought"
    let last = i;
    while (last + 1 < tokens.length && last - i + 1 < MAX_WORDS && !tokens[last + 1]!.han && /^[\s-]+$/.test(text.slice(tokens[last]!.end, tokens[last + 1]!.start))) last++;
    for (; last >= i; last--) {
      const form = tokens.slice(i, last + 1).map((word) => text.slice(word.start, word.end).toLowerCase()).join(' ');
      const others = lookupWords(form);
      if (!others) continue;
      add(token.start, tokens[last]!.end, others);
      i = last;
      break;
    }
  }
  return matches;
}

/** Number of terms that can be looked up (for tests). */
export const glossarySize = ENTRIES.size;
