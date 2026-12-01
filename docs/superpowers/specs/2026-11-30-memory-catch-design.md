# Memory-Catch 设计文档（v0.1）

- 日期：2026-11-30
- 状态：已确认（用户于 2026-11-30 批准设计方向）
- 范围：v0.1 MVP（本地优先，单用户）

---

## 1. 产品定义

### 1.1 一句话

**放心关掉标签页，想要时说一句话就能找回来。**

Memory-Catch 是一个"对话式浏览器标签页收纳与检索 Agent"：把大量舍不得关的标签页（论文、技术博客、API 文档）连同正文一起收纳到本地知识库，再用自然语言把它们找回来、重新打开。

### 1.2 目标用户与场景

| 画像 | 典型行为 | 痛点 |
| --- | --- | --- |
| 研究生 / 科研人员 | 同时开着 30+ 篇论文 PDF、arXiv 页、综述博客 | 浏览器卡；一周后只记得"那篇讲稀疏注意力的"，找不回 |
| 工程师 | API 文档、GitHub issue、Stack Overflow、技术博客混开 | 关了怕找不到，不关又卡；书签夹只有标题，搜不到内容 |
| 自学者 | 一个主题开一窗口，几十个教程 | 主题之间来回切换，旧窗口一直挂着 |

### 1.3 核心闭环

收纳（Catch）→ 理解（Understand）→ 找回（Recall）→ 重开（Resume）

### 1.4 产品原则

1. **零丢失**：标签页只有在内容被持久化（服务端确认，或扩展本地预写日志 WAL）之后才会被关闭。
2. **低摩擦**：一键、快捷键、一句话即可收纳；主动发现闲置标签页。
3. **找得回**：语义 + 关键词 + 时间 + 上下文（收纳批次、标签组）多路检索，对话式回答并给出可点击的引用。
4. **本地优先**：数据只存本机；只把必要的内容发给用户自己选择的模型服务商；无遥测。
5. **没配模型也能用**：收纳、关键词检索、浏览照常工作，对话退化为检索结果列表。
6. **界面可替换**：界面只通过版本化 API 契约与后端通信，可整体重写而不影响扩展与后端。

### 1.5 竞品与差异化

| 产品 | 做法 | Memory-Catch 的差异 |
| --- | --- | --- |
| OneTab / Toby | 把标签页列表化保存 | 保存正文 + 语义理解 + 对话找回 |
| 浏览器书签 / Raindrop | 标题/标签管理，全文检索需付费或缺失 | 自动摘要、标签、中英双语关键词，跨语言检索 |
| Recall / Readwise 类 | 云端收藏 + AI 摘要 | 本地优先、针对"标签页囤积"工作流（批量收纳、闲置检测、对话式收纳、整批重开） |

### 1.6 成功指标（仅本地统计，不上报）

- 激活：首次使用当天完成一次 ≥5 个标签页的收纳。
- 减负：首页展示"已帮你关闭 N 个标签页"，一周内打开的标签页数量下降。
- 找回：对话回答中引用条目被点击打开的比例；找回耗时中位数 < 15 秒。
- 信任：服务端确认的收纳 == 实际存储的收纳（零丢失）。

---

## 2. 范围

### 2.1 v0.1 包含

**收纳**
- C1 收纳当前标签页（弹窗按钮 / 快捷键 / 右键菜单），可附一句备注"为什么存它"。
- C2 收纳当前窗口全部标签页（默认排除固定标签页），收纳后在该窗口打开本次收纳的批次页面，避免窗口被关闭。
- C3 收纳闲置标签页：`lastAccessed` 早于阈值（6 小时 / 1 天 / 3 天 / 7 天，默认 1 天），排除活动、固定、正在播放声音的标签页。
- C4 对话式收纳：在侧边栏对 Agent 说"把关于 Rust 的标签都收起来"，Agent 从当前窗口挑出候选，交给用户勾选确认后执行。
- C5 内容抓取：在用户看到的页面上运行 Readability 得到正文；附带论文元数据（`citation_*` meta）、OpenGraph、语言、标签组名、最后访问时间。PDF：由扩展携带 Cookie 下载后上传给服务端解析；服务端在未收到上传时自行下载兜底。已卸载（discarded）的标签页：服务端抓取兜底。`chrome://` 等特殊页面跳过并告知原因。
- C6 去重：URL 规范化（去跟踪参数、去锚点、arXiv/OpenReview 的 abs 与 pdf 视为同一篇）。重复收纳会更新内容、追加收纳记录，不产生重复条目。
- C7 离线可用：服务未启动时，收纳写入扩展本地 WAL，服务恢复后自动同步。

**理解（服务端后台任务）**
- U1 模型生成：标题清洗、1–2 句摘要（中文）、类型、3–6 个主题标签（优先复用已有标签）、8–15 个中英双语检索关键词、3–5 条要点、语言。
- U2 批次命名：一次收纳 ≥2 个标签页时，为这一批起一个主题名（如"LLM 推理加速调研"）。
- U3 语义向量：正文分块后生成向量；默认本地多语言模型，可切换为 OpenAI 兼容 embedding 接口或关闭。
- U4 任务队列：持久化、可重试（指数退避）、服务重启后继续；更换模型配置后可一键重新处理。

**找回**
- R1 资料库：按收纳批次分组的时间线；按类型、标签、域名、时间、状态筛选；即时搜索框（混合检索）。
- R2 条目详情：摘要、要点、标签（可编辑）、备注（可编辑）、阅读模式正文、元数据、收纳历史；打开原网页、归档、删除、重新处理。
- R3 对话 Agent：多轮、流式输出、展示检索过程（"正在搜索：稀疏注意力"），用 `[#编号]` 引用条目，引用渲染为卡片，可一键打开 / 全部打开；会话历史列表。
- R4 无模型降级：对话直接返回检索结果列表，并提示去配置模型。

**重开**
- O1 打开单个条目；打开一整批（在新窗口中恢复为一个以批次名命名的标签组）。扩展不可用时降级为 `window.open`。

**设置与引导**
- S1 模型设置：两种接口格式（Anthropic 兼容 / OpenAI 兼容），服务商预设（阶跃星辰、DeepSeek、Kimi、智谱、通义、硅基流动、OpenRouter、Ollama、OpenAI、Anthropic、本机 CC Switch 代理、自定义），"测试连接"、"拉取模型列表"；对话模型与后台模型分开配置（后台默认复用对话模型）。
- S2 向量设置：本地 / OpenAI 兼容 / 关闭；显示模型下载与索引进度；"重建索引"。
- S3 数据：导出全部数据（JSON）、清空数据；显示数据目录位置。
- S4 首次引导：检查清单（服务运行 ✓ → 安装扩展 → 配置模型（可跳过）→ 收纳第一批标签页）。

### 2.2 v0.1 不包含（后续版本候选）

云同步与账号、Firefox/Safari、移动端、划线批注、导入 OneTab/书签/历史记录、定时自动收纳、知识图谱视图、作为 MCP 服务对外提供检索（v0.2 首选：让 Claude Code 等 Agent 也能查用户的收藏）、桌面托盘应用打包、PDF 原件归档。

---

## 3. 关键用户流程

### 3.1 收纳当前窗口（C2）
1. 用户点击扩展弹窗"收纳本窗口（18）"。
2. 扩展并发（4 路）抓取每个标签页正文；PDF 标记为待上传；特殊页面跳过。
3. 扩展生成 `clientSessionKey`，把请求写入 WAL，再分批（每批 ≤10 个）发给服务端。
4. 服务端在一个事务内建批次、去重写入条目与收纳记录，返回条目 ID；为 PDF 返回 `needsPdfUpload`。
5. 扩展上传 PDF；删除 WAL 记录；在该窗口打开批次页面 `http://localhost:7749/sessions/:id`，然后关闭已收纳的标签页。
6. 后台任务依次完成抽取 → 理解 → 向量化；界面通过 SSE 实时更新每个条目的处理状态。
7. 服务端不可用：WAL 已落盘即视为安全，照常关闭标签页；弹窗显示"3 批待同步"，由 `chrome.alarms` 每分钟重试。

### 3.2 对话找回（R3）
1. 用户问"上周看的那篇讲 KV cache 量化的论文是哪个？"
2. Agent 调用 `search_memories({query: "KV cache 量化", kinds: ["paper"], from: <上周一>})`，必要时换英文关键词再搜一次。
3. 流式回答："应该是这篇 [#128] …"，下方出现引用卡片，可点击"打开"。

### 3.3 对话式收纳（C4）
1. 侧边栏中，界面随消息附带当前窗口的标签页列表（id、标题、域名、闲置时长）。
2. 用户说"把和论文无关的都收起来"。Agent 调用 `propose_catch({tabIds, sessionName})`。
3. 界面渲染确认卡片（可逐项取消勾选）→ 用户确认 → 通过扩展桥接执行收纳与关闭 → 结果回写到会话中。

---

## 4. 架构

### 4.1 组件

```
浏览器（Chrome / Edge）
├── Web 界面（React SPA，由本地服务托管）  ← 可整体替换
│     ├── 普通标签页：完整应用
│     └── 侧边栏：扩展页面以 iframe 嵌入（?surface=sidepanel）
└── 浏览器扩展（MV3，"传感器 + 执行器"）
      ├── background service worker：收纳引擎、WAL、标签页操作、桥接路由、快捷键、右键菜单
      ├── extractor（按需注入）：Readability + 元数据
      ├── bridge 内容脚本（仅注入 Memory-Catch 自己的页面）
      ├── popup：快捷操作与状态
      └── sidepanel：iframe 宿主 + 桥接
            │  HTTP JSON + SSE（API 契约 v1），127.0.0.1:7749
本地服务（Node 22）
├── apps/server：Hono 路由、安全中间件、静态托管、SSE（组合根）
└── packages/core：存储（SQLite+FTS5）、收纳、抽取、任务队列、理解、向量、检索、Agent、模型适配层、设置
            │  仅出站
第三方模型 API（Anthropic 兼容 / OpenAI 兼容，任意服务商）
```

### 4.2 仓库结构（pnpm workspace，TypeScript strict）

```
memory-catch/
├── packages/
│   ├── contract/   @memory-catch/contract  zod 契约：实体、请求/响应、SSE 事件、桥接协议、路由表、服务商预设
│   ├── client/     @memory-catch/client    与框架无关的 SDK：REST、SSE 解析、chatReducer、BrowserBridge
│   └── core/       @memory-catch/core      领域逻辑（不含 HTTP）
├── apps/
│   ├── server/     @memory-catch/server    Hono HTTP 适配层 + 静态托管 + 进程入口
│   ├── web/        @memory-catch/web       React 界面（可替换）
│   └── extension/  @memory-catch/extension Chrome MV3 扩展
├── e2e/            Playwright 端到端测试 + 测试页面
├── scripts/        smoke.ts（真实模型冒烟测试）、图标生成等
└── docs/           PRD、架构、API、设计与计划
```

内部包以 TypeScript 源码形式被引用（`exports` 指向 `src/index.ts`），由 Vite / esbuild / Vitest / tsx 直接编译，无需单独构建步骤。

### 4.3 依赖规则（由 ESLint 强制）

- `contract` 不依赖任何内部包；`client` 只依赖 `contract`；`core` 只依赖 `contract`。
- `server` 依赖 `core` + `contract`；`web` 只依赖 `client` + `contract`；`extension` 只依赖 `client` + `contract`。
- `web` 内部：`features/*/view` 不得直接引用 `@memory-catch/client` 或 `shared/api`（只能通过 model hooks）；`features/*/model` 不得引用 view 与 `shared/ui`；`shared/ui` 不得引用 features 与 api。

### 4.4 为"界面频繁大改版"所做的分离

1. **契约即边界**：所有请求/响应、SSE 事件、桥接消息都在 `contract` 中用 zod 定义，服务端用它校验输入，测试中用它校验输出；`/api/v1/openapi.json` 自动生成 OpenAPI 文档。破坏性变更只能通过 `/api/v2` 引入。
2. **框架无关的 SDK**：`client` 提供 `createApiClient()`（全部 REST 方法）、`streamChat()`（SSE 解析）、`chatReducer`（流事件 → 消息状态的纯函数）、`createBrowserBridge()`（与扩展通信）、展示辅助函数（处理状态汇总、类型中文名等）。换 Vue/Svelte/原生界面时直接复用。
3. **界面内部三层**：`model`（数据与状态 hooks）→ `view`（纯展示组件）→ `shared/ui` + `theme`（设计系统组件与设计 token）。大改版通常只重写 view、ui 与 theme；model 层保持不变。
4. **界面托管在服务端**：服务端托管 `apps/web/dist`（可通过 `MEMORY_CATCH_WEB_DIR` 指向任意新界面构建产物）；侧边栏只是 iframe。界面改版不需要重新发布扩展。
5. **扩展几乎不变**：扩展只负责采集与标签页操作，产品界面只有一个极简弹窗。

---

## 5. API 契约 v1

基础路径 `/api/v1`，JSON；时间统一为 ISO 8601 字符串（UTC）；条目 ID 为整数。

### 5.1 实体

```ts
ItemKind = 'paper'|'article'|'docs'|'repo'|'video'|'discussion'|'news'|'product'|'reference'|'other'
StageState = 'pending'|'running'|'done'|'failed'|'skipped'

ItemSummary = {
  id, url, title, domain, faviconUrl|null, kind|null, summary|null, tags: string[], note|null,
  status: 'active'|'archived', lang|null, wordCount, contentSource: 'extension'|'server_fetch'|'pdf'|'none',
  processing: { extract: StageState, enrich: StageState, embed: StageState, error: string|null },
  firstCapturedAt, lastCapturedAt, captureCount, lastSessionId|null, openCount
}
ItemDetail = ItemSummary & {
  keyPoints: string[], keywords: string[],
  meta: { description?, siteName?, byline?, publishedAt?, authors?: string[], doi?, pdfUrl?, journal?, arxivId?, canonicalUrl? },
  text: string|null, textTruncated: boolean,
  captures: { sessionId, sessionName|null, capturedAt, groupTitle|null }[]
}
Session = { id, name|null, nameSource: 'none'|'user'|'ai', source: SessionSource, createdAt, itemCount, preview: ItemSummary[] }
SessionSource = 'tab'|'window'|'idle'|'selection'|'agent'|'context_menu'|'link'
SearchHit = { item: ItemSummary, score, snippet: string|null, highlights: [start,end][], matchedBy: ('keyword'|'semantic')[] }
```

### 5.2 端点

| 方法与路径 | 作用 |
| --- | --- |
| `GET /health` | 版本、模型是否已配置、向量状态、条目数（扩展用于探活） |
| `POST /captures` | 批量收纳（见 5.3） |
| `PUT /items/:id/pdf` | 上传 PDF 原始字节（`application/pdf`，≤50MB） |
| `GET /items` | 浏览：筛选 + 游标分页（按最近收纳排序） |
| `GET /search` | 混合检索：`q` + 筛选，返回 `SearchHit[]` |
| `GET /items/:id` · `PATCH /items/:id` · `DELETE /items/:id` | 详情 / 编辑（标题、备注、标签、状态、类型）/ 删除 |
| `POST /items/:id/reprocess` · `POST /items/:id/opened` | 重新处理 / 记录被打开（本地统计） |
| `POST /items/bulk` | 批量：归档、取消归档、删除、加/减标签、重新处理 |
| `GET /sessions` · `GET /sessions/:id` · `PATCH /sessions/:id` | 批次列表（含预览）/ 详情 / 改名 |
| `GET /facets` | 类型、标签、域名的计数（筛选面板用） |
| `GET /stats` | 总数、本周收纳、已关闭标签页数、找回次数、任务队列状态 |
| `POST /chat` | 发送消息，返回 SSE 流（见 5.4） |
| `GET /conversations` · `GET /conversations/:id` · `DELETE /conversations/:id` | 会话 |
| `POST /conversations/:id/actions/:actionId` | 回写动作结果（已执行 / 已取消 + 结果摘要） |
| `GET /settings` · `PUT /settings` | 读取（密钥打码）/ 更新设置 |
| `POST /settings/test-llm` · `POST /settings/list-models` | 测试连接 / 拉取模型列表 |
| `POST /settings/reindex` · `POST /settings/reprocess-all` | 重建向量 / 全部重新理解 |
| `GET /events` | 全局 SSE：`item.updated`、`item.deleted`、`session.updated`、`jobs.status`、`embedder.status` |
| `GET /export` · `POST /danger/wipe` | 导出全部数据 / 清空（需 `{confirm: "WIPE"}`） |
| `GET /openapi.json` | 自动生成的 OpenAPI 3.1 文档 |

错误统一为 `{ error: { code, message, details? } }`，`code` 取值：`bad_request`、`not_found`、`forbidden`、`conflict`、`payload_too_large`、`llm_not_configured`、`llm_error`、`internal`。

### 5.3 收纳请求

```ts
CaptureRequest = {
  clientSessionKey: string   // 一次收纳操作的 UUID；分批请求共用；用于幂等
  source: SessionSource
  sessionName?: string
  tabs: CaptureTab[]         // 每批 1–20 个
}
CaptureTab = {
  url, title, favIconUrl?, note?,
  tabMeta?: { tabId?, windowId?, groupTitle?, pinned?, lastAccessed?(epoch ms), closed?: boolean },
  content:
    | { kind: 'html', text, title?, byline?, excerpt?, lang?, siteName?, publishedTime?, meta? }
    | { kind: 'pdf' }                                        // 字节随后上传
    | { kind: 'unavailable', reason: 'discarded'|'restricted'|'error'|'timeout', message? }
}
CaptureResponse = { sessionId, results: { index, itemId|null, status: 'created'|'updated'|'skipped', needsPdfUpload, reason? }[] }
```

幂等：批次以 `clientSessionKey` 唯一；收纳记录以 `(itemId, sessionId)` 唯一，重试不会重复计数。

### 5.4 对话 SSE

请求：`{ conversationId?, message, context?: { surface: 'app'|'sidepanel', timezone?, openTabs?: OpenTab[] } }`

事件（`event: <type>`，`data: JSON`）：

| type | 数据 |
| --- | --- |
| `start` | `{ conversationId, userMessageId, assistantMessageId }` |
| `tool_start` | `{ id, name, label }`（如"搜索：稀疏注意力"） |
| `tool_end` | `{ id, ok, summary }`（如"找到 6 条"） |
| `text_delta` | `{ delta }` |
| `citations` | `{ items: ItemSummary[] }` |
| `action` | `{ action: AgentAction }` |
| `done` | `{ message: UIMessage }` |
| `error` | `{ code, message }` |

```ts
AgentAction =
  | { id, type: 'open_items', itemIds: number[], groupTitle?: string, state: 'proposed'|'done'|'dismissed', result? }
  | { id, type: 'catch_tabs', tabs: {tabId, title, url}[], sessionName?, closeAfter: boolean, state, result? }
UIMessage = { id, role: 'user'|'assistant', text, createdAt, citations: ItemSummary[], actions: AgentAction[],
              toolTrace: {id, name, label, ok, summary}[], status: 'complete'|'error'|'aborted', error? }
```

### 5.5 浏览器桥接协议（Web 界面 ↔ 扩展）

传输：
- 普通标签页：`window.postMessage` ↔ bridge 内容脚本 ↔ `chrome.runtime.sendMessage`。内容脚本只在 `location.origin` 等于配置的服务地址时激活。
- 侧边栏：iframe 内页面 `parent.postMessage` ↔ 侧边栏宿主页（直接调用 chrome API），宿主只回复给服务地址同源的 iframe。

消息：`{ source: 'memory-catch-web', id, method, params }` → `{ source: 'memory-catch-ext', id, ok, result | error }`；扩展加载后主动发送 `hello { version, capabilities }`。

| method | 参数 → 结果 |
| --- | --- |
| `getInfo` | → `{ version, serverUrl, queue: { pending } }` |
| `getOpenTabs` | `{ scope: 'window'|'all' }` → `OpenTab[]`（tabId、windowId、title、url、favIconUrl、active、pinned、audible、discarded、groupTitle、lastAccessed） |
| `catchTabs` | `{ tabIds, close, source, sessionName? }` → `{ sessionId|null, captured, skipped: {title, reason}[], closed, queued }` |
| `openUrls` | `{ urls, newWindow?, groupTitle? }` → `{ opened }` |

---

## 6. 数据模型（SQLite，`~/.memory-catch/memory-catch.db`）

| 表 | 关键字段 |
| --- | --- |
| `sessions` | id, name, name_source, source, client_session_key UNIQUE, created_at |
| `items` | id, url, url_key UNIQUE, title, domain, favicon_url, kind, summary, key_points(JSON), keywords(JSON), lang, meta(JSON), text, text_hash, word_count, content_source, note, status, extract_state, enrich_state, embed_state, last_error, first/last_captured_at, capture_count, last_session_id, open_count, last_opened_at, updated_at |
| `item_tags` | (item_id, tag) PK, source('ai'\|'user') |
| `captures` | id, item_id, session_id, captured_at, tab_meta(JSON)，UNIQUE(item_id, session_id) |
| `chunks` | id, item_id, idx, text, embedding(BLOB float32，已归一化), embed_model |
| `items_fts` | FTS5(title, summary, keywords, tags, note, url)，rowid = items.id，存分词后文本 |
| `chunks_fts` | FTS5(text)，rowid = chunks.id，存分词后文本 |
| `jobs` | id, type, item_id, session_id, payload, state, attempts, max_attempts, run_after, last_error，部分唯一索引防重复排队 |
| `conversations` / `messages` | 会话；messages 存 `ui`（UIMessage JSON）与 `llm`（与服务商无关的转录 + 原始块） |
| `settings` | key → JSON value（含密钥，仅本地） |
| `schema_migrations` | 版本化迁移 |

---

## 7. 核心子系统

### 7.1 URL 规范化（`url_key`）
小写协议与主机、去默认端口、去 `www.`、去尾部 `/`；删除跟踪参数（`utm_*`、`fbclid`、`gclid`、`msclkid`、`spm`、`vd_source`、`ref`、`ref_src`、`si`、`share_source`、`mc_cid`、`mc_eid`、`igshid`、`_hsenc`、`_hsmi` 等），其余参数排序；去掉锚点（`#/`、`#!` 开头的路由锚点保留）。特例：`arxiv.org/{abs,pdf}/<id>[vN][.pdf]` → `arxiv:<id>`；`openreview.net/{forum,pdf}?id=<id>` → `openreview:<id>`。

### 7.2 内容抽取
- **扩展侧（主路径）**：`chrome.scripting.executeScript` 注入 extractor，克隆 DOM 跑 Readability；正文过短（<200 字）时退回 `body.innerText`；收集 meta；正文上限 500k 字符；单页超时 8 秒。
- **PDF**：extractor 检测 `document.contentType === 'application/pdf'` → 扩展用 `fetch(url, {credentials: 'include'})` 下载（≤50MB）→ `PUT /items/:id/pdf` → 服务端用 `unpdf` 抽文本。同时服务端排一个延迟 90 秒的 `extract` 任务（模式为服务端下载）兜底，届时已有文本则跳过。
- **服务端抓取兜底**：discarded 等无内容情形，服务端 `fetch` 页面（10 秒超时，≤10MB，跟随代理环境变量），HTML 用 `linkedom` + Readability，PDF 用 `unpdf`；失败则保留标题与 URL，`extract_state=failed` 但条目仍可被检索。

### 7.3 任务队列
- 类型与优先级：`extract`（PDF 解析/服务端抓取）> `enrich` > `embed` > `name_session`。
- 并发：抽取 3、模型调用 2、向量 1；轮询 + 入队即唤醒。
- 失败重试：最多 3 次，退避 5s / 30s / 120s；最终失败写入 `last_error`。
- 启动时把 `running` 复位为 `queued`（崩溃恢复）。
- 前置条件：`enrich` 需模型已配置，否则条目标记 `skipped`；配置模型后自动为 `skipped`/`failed` 条目重新排队。`embed` 在向量关闭时标记 `skipped`。

### 7.4 理解（Enrichment）
- 输入：标题、URL、域名、meta、正文前 12,000 字符；外加库中最常用的 40 个标签（提示优先复用，保持标签一致）。
- 输出（严格 JSON）：`{ title?, summary, kind, tags[3–6], keywords[8–15，中英双语], keyPoints[3–5], language }`；摘要与要点用中文（可在设置中改为英文）。
- 解析：去代码块围栏 → 提取首个 JSON 对象 → zod 校验并纠正（未知类型 → `other`，截断超长数组）→ 失败则带错误信息重试一次。
- 正文哈希未变时，重复收纳不再重复理解。

### 7.5 分块与向量
- 估算 token：CJK 字符记 1，其余字符每 4 个记 1。按段落累积到约 350 token 一块，超长段落按句切分，块间重叠约 50 token；每条目最多 400 块。
- 嵌入输入为 `"<标题>\n<块文本>"`；e5 类模型加 `passage: ` / `query: ` 前缀。
- 本地模型：`@huggingface/transformers`，默认 `Xenova/multilingual-e5-small`（384 维，q8 量化，首次下载约 120MB，缓存在 `~/.memory-catch/models`，支持 `MEMORY_CATCH_HF_ENDPOINT` 镜像）。
- 向量存 BLOB 并在内存中维护一个连续 Float32Array 索引；查询时暴力点积（个人规模 5 万块约 20ms）。更换向量模型后，旧模型的向量不参与检索并自动排队重建。

### 7.6 混合检索
- 查询分词：`Intl.Segmenter('zh', {granularity: 'word'})`（已验证 Node 22 内置 ICU 对中文分词效果良好），去停用词，构造 FTS5 `"词1" OR "词2" …`。
- 三路召回：① `items_fts` BM25（权重：标题 5、备注 4、摘要 3、关键词 3、标签 3、URL 1）前 50；② `chunks_fts` BM25 前 100，聚合到条目；③ 向量相似度前 100 块，聚合到条目（取最大值）。
- 融合：RRF（k=60）；筛选条件（类型/标签/域名/时间/状态/批次）先用 SQL 求出允许的条目集合，再约束三路召回。
- 摘录：取最佳匹配块的原文，围绕首个命中词截取约 160 字，返回高亮区间。

### 7.7 对话 Agent
- 自己实现的工具调用循环（不依赖托管 Agent 服务，以兼容任意第三方模型并保证数据本地）；每条用户消息最多 6 轮工具调用。
- 工具（输入 schema 用 zod 定义，转换为 JSON Schema，两种接口格式通用）：

| 工具 | 说明 |
| --- | --- |
| `search_memories` | query + 可选 kinds/tags/domain/from/to/limit/includeArchived → 结果（id、标题、域名、类型、收纳时间、摘要、标签、摘录） |
| `list_memories` | 按时间/类型/标签/批次浏览（无 query） |
| `get_memory` | 详情 + 要点 + 元数据；可选 `focus` 返回与之最相关的 3 个正文片段（用于回答内容细节） |
| `list_sessions` | 按时间列出收纳批次 |
| `get_library_overview` | 类型/标签/域名分布与最近批次 |
| `update_memories` | 加/减标签、归档、写备注（可逆，直接执行） |
| `propose_open` | 提议打开若干条目（界面确认执行） |
| `propose_catch` | 提议收纳若干打开的标签页（仅当上下文含标签页列表；界面确认执行） |

- 系统提示词固定不变（利于服务商侧前缀缓存）；当前时间、时区、界面、打开的标签页列表（最多 60 个，与上一轮相同则只写"同上"）放在本轮用户消息的 `<context>` 中。
- 历史只追加不改写（兼容会校验历史的思考型模型）；Anthropic 格式会原样保留并回放原始内容块。会话超过约 12 万字符时提示开启新会话。
- 引用：模型以 `[#id]` 引用；服务端解析并校验存在性，只为真实存在的条目推送 `citations`。
- 无模型时：直接检索并以模板回答（附引用），提示去设置模型。
- 客户端断开连接即中止本轮，部分结果以 `aborted` 状态保存。

### 7.8 模型适配层
统一接口：

```ts
interface LlmClient {
  stream(req: { system, messages: LlmMessage[], tools?: LlmToolSpec[], maxTokens?, signal? }): AsyncIterable<LlmStreamEvent>
  complete(req): Promise<{ text, usage? }>
  listModels(): Promise<string[]>
}
LlmMessage = user{content} | assistant{content, toolCalls?, raw?} | tool_results{results[]}
LlmStreamEvent = text{delta} | tool_call{call} | done{stopReason, message, usage?}
```

- **Anthropic 兼容**：官方 `@anthropic-ai/sdk`，自定义 `baseURL`；鉴权在官方地址只发 `x-api-key`，第三方地址同时发 `x-api-key` 与 `Authorization: Bearer`；流式用 `client.messages.stream()` + `finalMessage()`；不发送任何 beta 参数（保证第三方兼容）；`stop_reason: refusal` 转为友好错误。
- **OpenAI 兼容**：官方 `openai` SDK，自定义 `baseURL`；`chat.completions` 流式，按 index 累积 `tool_calls` 增量，容错解析参数 JSON（失败则把解析错误作为工具结果返回给模型重试）；忽略 `reasoning_content`。
- **Fake**：可脚本化的假模型（测试）与基于规则的假模型（`MEMORY_CATCH_FAKE_LLM=1`，用于 E2E 与演示）。
- 错误统一映射为 `LlmError { code: 'auth'|'not_found'|'rate_limit'|'connection'|'bad_request'|'server'|'refusal'|'timeout'|'unknown' }`，界面给出可操作的中文提示。
- 默认 `maxTokens`：对话 4096，理解 1500。

### 7.9 设置与密钥
- 存于 SQLite `settings` 表；API Key 只写不读：`GET /settings` 只返回 `hasKey` 与末 4 位提示。
- 环境变量可做初始值（数据库未配置时生效）：`MEMORY_CATCH_LLM_FORMAT/BASE_URL/API_KEY/MODEL`、`MEMORY_CATCH_EMBEDDER=local|openai|fake|off`。
- 运行参数：`MEMORY_CATCH_HOME`（默认 `~/.memory-catch`）、`MEMORY_CATCH_PORT`（默认 7749）、`MEMORY_CATCH_WEB_DIR`、`MEMORY_CATCH_FAKE_LLM`、`MEMORY_CATCH_HF_ENDPOINT`。
- 若存在 `HTTPS_PROXY`/`HTTP_PROXY`，服务端出站请求（模型下载、页面抓取）走代理，遵守 `NO_PROXY`。

---

## 8. 浏览器扩展

- 权限：`tabs`、`tabGroups`、`scripting`、`storage`、`unlimitedStorage`、`contextMenus`、`sidePanel`、`alarms`；`host_permissions: ["<all_urls>"]`（注入抽取脚本、带 Cookie 下载 PDF、访问本地服务）。
- 快捷键：`Alt+Shift+S` 收纳当前标签页，`Alt+Shift+W` 收纳当前窗口。
- 右键菜单：收纳此页 / 收纳此链接（只存 URL，由服务端抓取）。
- 弹窗：服务状态、当前窗口与全部标签页计数、闲置数（阈值可选）、"收纳当前 / 本窗口 / 闲置"、"收纳后关闭"开关、可选备注、待同步数量与重试、打开应用、打开侧边栏。
- 侧边栏：iframe 嵌入 `http://localhost:7749/?surface=sidepanel`，服务不可用时显示启动指引。
- 设置（`chrome.storage.local`）：服务地址、默认闲置阈值、收纳后是否关闭。
- 永不收纳 Memory-Catch 自身页面；永不在未持久化前关闭标签页；关闭窗口内最后一批标签页前先打开批次页面。

---

## 9. Web 界面

- 技术：React 19 + Vite + TanStack Query + React Router + Tailwind CSS v4（映射到 `theme/tokens.css` 中的 CSS 变量）+ lucide 图标；中英文字典式 i18n（默认中文）；亮/暗色。
- 路由：`/`（资料库：搜索栏 + 筛选 + 按批次分组时间线 + 统计卡片 + 首次引导清单）、`/search?q=`、`/items/:id`、`/sessions/:id`、`/chat`、`/chat/:id`、`/settings`。
- 侧边栏形态（`?surface=sidepanel`）：紧凑布局，三个页签：对话（默认）、收纳（当前窗口标签页勾选收纳，可按闲置筛选）、搜索。
- 实时：订阅 `/events`，增量更新查询缓存。
- 无障碍：语义化标签、键盘可达、焦点样式、`prefers-reduced-motion`。

---

## 10. 安全与隐私

- 服务只监听 `127.0.0.1`。
- 防 DNS 重绑定：校验 `Host` 必须为 `localhost|127.0.0.1|[::1]:<port>`。
- 防跨站调用：存在 `Origin` 时只允许服务自身源与 `chrome-extension://`；开发模式额外允许 Vite 开发服务器。
- 写操作要求 `Content-Type: application/json`（PDF 上传为 `application/pdf`），挡住表单式 CSRF。
- 页面 CSP：`default-src 'self'`；`frame-ancestors 'self' chrome-extension:`（允许侧边栏嵌入）。
- 桥接：内容脚本只在服务源激活；侧边栏宿主只响应来自服务源的 iframe 消息。
- 密钥只存本地、不回传；日志中打码。
- 无遥测；导出与清空由用户掌控。

---

## 11. 错误处理与边界状态

| 情况 | 行为 |
| --- | --- |
| 服务未启动 | 弹窗红点 + 启动命令；收纳进 WAL；侧边栏显示指引 |
| 未配置模型 | 条目处理状态显示"待配置模型"；对话降级为检索；首页引导 |
| 模型调用失败 | 条目 `failed` + 原因 + "重试"；对话流内 `error` 事件 + 中文可操作提示 |
| 抽取失败 / 特殊页面 | 保留标题与 URL；弹窗汇总"跳过 2 个（浏览器内部页面）" |
| 向量模型下载失败 | 退化为关键词检索 + 设置页提示与重试 |
| 超大页面 | 正文截断到 500k 字符，详情标注"已截断" |
| 重复收纳 | 合并为同一条目，收纳次数 +1，归档条目恢复为活跃 |

---

## 12. 测试策略

| 层级 | 工具 | 覆盖 |
| --- | --- | --- |
| 单元 | Vitest | URL 规范化、分词、分块、FTS 查询构造、RRF、理解结果解析、chatReducer、SSE 解析、扩展收纳引擎（模拟 chrome API）、WAL |
| 适配器 | Vitest + 本地模拟服务 | Anthropic 与 OpenAI 两种格式：请求映射、流式解析、工具调用累积、错误映射 |
| 集成 | Vitest + `app.request()` | 收纳 → 后台任务 → 检索 → 对话（假模型）全链路；安全中间件；设置打码；契约校验所有响应 |
| 界面 | Vitest + Testing Library | 资料库渲染、对话流式与引用、设置表单 |
| 端到端 | Playwright（Chromium 加载扩展） | 打开测试页 → 收纳窗口 → 标签页被关闭 → 资料库可见 → 搜索命中 → 对话引用 → 一键重开 |
| 冒烟 | `pnpm smoke` | 用户配置真实模型后手动运行（不在自动化测试中调用真实模型） |

---

## 13. 里程碑

| 里程碑 | 交付 | 验收 |
| --- | --- | --- |
| M1 | monorepo、contract、存储/收纳/检索/任务队列、server API 与安全中间件 | 单元 + 集成测试通过；curl 可收纳与检索 |
| M2 | 模型适配层、理解、向量、对话 Agent、设置接口 | 适配器与对话集成测试通过（假模型 + 模拟服务） |
| M3 | 浏览器扩展 | 单元测试通过；可在 Chrome 中加载并收纳 |
| M4 | Web 界面 | 组件测试通过；内置浏览器目视检查 |
| M5 | E2E、文档（README/PRD/架构/API）、冒烟脚本 | Playwright 全绿；文档完整 |

每个里程碑结束在本地 git 提交一次（不推送）。
