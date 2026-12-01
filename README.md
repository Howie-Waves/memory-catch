# Memory-Catch

**放心关掉标签页，想要时说一句话就能找回来。**

Memory-Catch 是一个对话式浏览器标签页收纳与检索 Agent。它把舍不得关的论文、技术博客、API 文档连同正文一起收进本地资料库，然后关掉这些标签页；以后用一句模糊的话就能把它们找回来、重新打开。

![资料库](docs/images/library.jpg)

| 对话找回 | 浏览器侧边栏 | 条目详情 |
| --- | --- | --- |
| ![对话](docs/images/chat.jpg) | ![侧边栏](docs/images/sidepanel.jpg) | ![详情](docs/images/item.jpg) |

## 功能

- **一键收纳**：可以收当前标签页、整个窗口，或闲置超过 N 小时的标签页（快捷键 `Alt+Shift+S` / `Alt+Shift+W`，也可以用右键菜单）。`Alt+Shift+M` 打开侧边栏。
- **对话式收纳**：在侧边栏说"把和论文无关的标签都收起来"，助手会挑出候选标签页，你确认后再执行。
- **抓的是你看到的正文**：
  - 用 Readability 抽取正文，支持登录后的页面和前端渲染的页面。
  - 带上论文元数据（作者、DOI、arXiv ID）。
  - PDF 由扩展下载后交给服务端解析；arXiv 的 abs 页和 pdf 页会自动合并成一条。
- **零丢失**：内容先落盘（服务端确认，或扩展本地预写日志）才会关闭标签页；服务没启动也能收纳，恢复后自动同步。
- **后台理解**：模型自动生成中文摘要、类型、主题标签、中英双语关键词、要点，还会给每批收纳起名字。
- **混合检索**：关键词（中文分词 + BM25）、本地语义向量和时间、类型、标签、网站筛选，三路融合排序。
- **对话找回**：Agent 会多次检索、按时间过滤，回答里带可点击的引用 `[1][2]`，一键重新打开（多个页面会恢复成一个标签组）。
- **本地优先**：数据只存在本机（`~/.memory-catch`），只把必要内容发给你自己选的模型服务商。不配模型也能用：收纳和检索照常，对话会退化为检索结果列表。

## 快速开始

需要 Node.js ≥ 22.12 和 pnpm。

**1. 安装、构建、启动服务**

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm start
```

服务启动后打开 <http://localhost:7749>。

**2. 加载浏览器扩展**

Chrome 或 Edge 打开 `chrome://extensions`，开启"开发者模式"，点"加载已解压的扩展程序"，选择 `apps/extension/dist`。

**3. 配置模型（可选）**

在 <http://localhost:7749/settings> 选择服务商，填 API Key，点"测试连接"后保存。

模型接入：
- 支持任何兼容 OpenAI 或 Anthropic 接口的服务。内置预设：阶跃星辰、DeepSeek、Kimi、智谱、通义、硅基流动、OpenRouter、Ollama、OpenAI、Anthropic。
- 想复用 CC Switch 的配置：选"本机 CC Switch 代理"（`http://127.0.0.1:15721`），需要先在 CC Switch 里开启代理。
- API Key 只保存在本机，设置页面永远不会把它回传给界面。

语义检索：
- 默认用本地多语言模型，免费、离线，首次使用会下载约 120MB。
- 也可以在设置里换成 OpenAI 兼容的 Embedding 接口，比如硅基流动的 `BAAI/bge-m3`。

**4. 想先试试、不配模型**

用演示模式：内置规则模型，不联网、不花钱。

```bash
pnpm start:demo
```

```bash
pnpm seed:demo
```

**5. 配好真实模型后做一次冒烟测试**

只会花几分钱，而且不会动你的资料库：

```bash
pnpm smoke
```

**6. 登录后自动启动（macOS，可选）**

让服务常驻后台：登录时自动启动，意外退出会自动重启，日志在 `~/.memory-catch/logs/server.log`。

```bash
pnpm service:install
```

查看状态用 `pnpm service:status`，取消用 `pnpm service:uninstall`。更新代码后重新 `pnpm build`，再运行一次 `pnpm service:install`。

## 开发

```bash
pnpm dev
```

会同时启动 API（自动重启）、Vite（http://localhost:5173，热更新）和扩展的监听构建。开发时，在扩展弹窗的设置里把服务地址改成 `http://localhost:5173`。

```bash
pnpm check
```

依次运行类型检查、lint（含架构分层规则）和单元/集成/组件测试，共 150+ 个用例。

```bash
pnpm test:e2e
```

用 Playwright 启动真实 Chromium 并加载扩展，测完整链路：收纳 → 检索 → 对话 → 重开 → 离线同步。

## 架构：界面可以随时整体重写

```
apps/web        React 界面（可替换）── 只依赖 ──▶ packages/client（与框架无关的 SDK）
apps/extension  MV3 扩展（采集 + 开关标签页）──▶ packages/client
                                                     │  HTTP + SSE，契约 v1
apps/server     Hono 适配层 + 托管界面 ──▶ packages/core（存储/检索/任务/模型/Agent）
                         全部共享 packages/contract（zod 契约，唯一事实来源，自动生成 OpenAPI）
```

- **契约即边界**：所有请求、响应、SSE 事件和扩展桥接消息都由 `packages/contract` 定义。服务端用它做校验，测试用它校验响应；API 文档在 `/api/v1/openapi.json`。
- **换一个前端**：任何框架都可以复用 `@memory-catch/client`，里面有 `createApiClient`、`streamChat`、`chatReducer`、`subscribeServerEvents` 和 `createBrowserBridge`。新界面构建出来后，用 `MEMORY_CATCH_WEB_DIR` 指给服务端托管即可，扩展和后端都不用改。
- **在现有界面上改版**：`apps/web` 分三层：
  - `features/*/model`：数据与状态，改版时保留。
  - `features/*/view`：页面。
  - `shared/ui` + `theme/tokens.css`：设计系统和设计 token。

  依赖方向由 `eslint.config.js` 强制检查。
- 完整的设计说明见 [docs/superpowers/specs](docs/superpowers/specs/2026-11-30-memory-catch-design.md)。

## 安全与隐私

- 服务只监听 `127.0.0.1`。
- 校验 Host（防 DNS 重绑定）和 Origin（只允许 Memory-Catch 自身和浏览器扩展）。
- 写操作必须是 JSON，防表单式 CSRF。
- 页面带 CSP。
- 没有任何遥测；可以在设置页导出或清空全部数据。

## 配置项（环境变量）

| 变量 | 作用 |
| --- | --- |
| `MEMORY_CATCH_PORT` | 端口，默认 7749 |
| `MEMORY_CATCH_HOME` | 数据目录，默认 `~/.memory-catch` |
| `MEMORY_CATCH_LLM_FORMAT` / `_BASE_URL` / `_API_KEY` / `_MODEL` | 未在设置页配置时使用的默认模型 |
| `MEMORY_CATCH_EMBEDDER` | `local` / `openai` / `off` / `fake` |
| `MEMORY_CATCH_HF_ENDPOINT` | 本地向量模型的下载镜像，例如 `https://hf-mirror.com` |
| `MEMORY_CATCH_FAKE_LLM=1` | 演示模式（规则模型） |
