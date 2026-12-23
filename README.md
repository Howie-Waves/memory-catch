# Memory-Catch

**放心关掉标签页，想要时说一句话就能找回来。**

你在浏览器里认真看过的网页，Memory-Catch 会自动记住（连正文一起），存在你自己的电脑上。以后只要记得一点点——「上周那篇讲缓存占显存的」——就能找回来，还能接着问它问题。

![首页：搜索、今天看过的、最近在看的主题](docs/images/home.jpg)

| 用一句话搜索 | 网页弹窗里直接找 | 侧边栏：这一页我看过吗 |
| --- | --- | --- |
| ![搜索](docs/images/search.jpg) | ![弹窗](docs/images/popup.png) | ![侧边栏](docs/images/sidepanel.jpg) |

<details>
<summary>更多截图：主题、资料库、阅读页、对话、设置</summary>

| 内容相近的网页自动归成主题 | 资料库：按天看，或按批次看 |
| --- | --- |
| ![主题](docs/images/topics.jpg) | ![资料库](docs/images/library.jpg) |

| 存下来的正文重新排版，旁边是相关网页 | 问助手，回答里带出处 |
| --- | --- |
| ![阅读页](docs/images/item.jpg) | ![对话](docs/images/chat.jpg) |

![设置：看多久才记住、哪些网站不记](docs/images/settings.jpg)

</details>

## 能做什么

**不用管，它自己记**
- 一个网页看满 20 秒就会自动记住（时间可以改）；来回切换标签页时，时间会累加。
- 一闪而过、没存下来的网页，也能靠浏览历史找到。
- 舍不得关的标签页，一键全部收起来：先存好，再关闭，关错了可以撤销。
- 服务没启动时也能收，会先存在扩展里，之后自动补上。

**找得回来**
- 搜索框里直接说人话：「这个月看的讲显存的文章」会自动理解成时间 + 类型 + 内容，理解错了点一下就能去掉。
- 中文能找到英文网页，反过来也行。
- 到处都能找：网页弹窗（`Alt+Shift+F`）、地址栏（输入 `mc` 再按空格）、侧边栏（`Alt+Shift+M`）、网页版（`⌘K`）。
- 也可以交给对话助手：它会翻资料库和浏览历史，回答里带出处，点一下就能重新打开。

**想得起来**
- 自动把内容相近的网页归成主题。
- 首页会提醒你：哪些很久以前存的网页，正好和你最近在看的有关。
- 每个网页旁边都会列出你看过的相关网页。

**放得下心**
- 数据只在你电脑上（`~/.memory-catch`），没有账号，没有统计上报。
- 可以随时暂停记录，也可以指定哪些网站永远不记。无痕窗口、常见的邮箱、登录和支付网站默认不记；网上银行请自己加进去。
- 每天自动备份，数据升级前也会备份；可以导出，也可以导入书签和链接清单。
- 第一个连上的扩展会自动通过；之后再有别的扩展想连接，要你点「允许」才行。

## 快速开始

需要 Node.js ≥ 22.12、pnpm，以及 Chrome 或 Edge 123 以上。

**1. 安装、构建、启动**

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm start
```

然后打开 <http://localhost:7749>。

**2. 装浏览器扩展**

打开 `chrome://extensions`，开启「开发者模式」，点「加载已解压的扩展程序」，选择 `apps/extension/dist`。装好后网页会自动连上。

**3. 配置模型（可选）**

在 <http://localhost:7749/settings> 选服务商、填 API Key、点「测试连接」。支持任何兼容 OpenAI 或 Anthropic 接口的服务，内置智谱、DeepSeek、Kimi、通义、阶跃星辰、硅基流动、OpenRouter、Ollama 等预设。

不配模型也能用：自动记住、搜索、主题都照常，只是没有摘要，问助手时也只会列出搜索结果。搜索用的语义模型在本机运行，免费，第一次会下载约 135MB。

**想先看看效果？** 用一批假数据试用，不联网、不花钱：

```bash
pnpm seed:demo
```

```bash
pnpm start:demo
```

### 从旧版本更新

```bash
pnpm install
```

```bash
pnpm build
```

重新 `pnpm start`，再到 `chrome://extensions` 点扩展上的刷新按钮。旧数据会自动升级，升级前会先备份到 `~/.memory-catch/backups`。

### 登录后自动启动（macOS，可选）

```bash
pnpm service:install
```

查看状态用 `pnpm service:status`，取消用 `pnpm service:uninstall`。更新代码后先 `pnpm build`，再运行一次 `pnpm service:install`。

## 给别的 AI 工具用（MCP）

MCP 是一种让 AI 工具互相调用的通用接口。Memory-Catch 提供了只读的一组工具：搜资料库、读网页全文、找相关网页、看主题、查浏览历史。以 Claude Code 为例：

```bash
claude mcp add --transport http memory-catch http://localhost:7749/mcp
```

## 开发

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 同时启动服务（自动重启）、界面（<http://localhost:5173>，热更新）和扩展的监听构建。扩展弹窗的设置里把服务地址改成 `http://localhost:5173` |
| `pnpm check` | 类型检查、代码规范（含分层规则）和 430 多个单元/组件测试 |
| `pnpm test:e2e` | 在真的 Chromium 里装上扩展，跑完整流程 |
| `pnpm eval:search` | 搜索质量评测：88 个问题，看第一条就对的比例 |
| `pnpm eval:speed` | 造一个 4000 页的资料库，测各项操作要多久 |
| `pnpm smoke` | 用你配置的真实模型做一次小测试（几分钱，不动你的数据） |

**搜索质量**（真实的本地语义模型）：

| | v0.1 | v0.2 |
| --- | --- | --- |
| 调试时用的 50 个问题，第一条就对 | 60% | 98% |
| 之后另写的 38 个问题，第一条就对 | 55% | 87% |

第二行更接近真实水平。有两处中文分词的问题是看了这批题才修的，修之前是 84%。

**速度**（4000 个网页、2 万条历史）：一次搜索约 30 毫秒；在后台整理主题时，服务最久停顿不到 0.1 秒。

### 架构：界面可以随时整体重写

```
apps/web        React 界面（可替换）── 只依赖 ──▶ packages/client（与框架无关的 SDK）
apps/extension  浏览器扩展（记录 + 开关标签页）──▶ packages/client
                                                     │  HTTP + SSE，契约 v1
apps/server     HTTP 与 MCP 接口 + 托管界面 ──▶ packages/core（存储/检索/任务/模型/Agent）
packages/extract 从网页里取出正文，扩展和服务共用
                         全部共享 packages/contract（zod 契约，唯一事实来源，自动生成 OpenAPI）
```

- **契约即边界**：请求、响应、事件和扩展消息都由 `packages/contract` 定义。服务用它校验输入，测试用它校验输出；接口文档在 `/api/v1/openapi.json`。
- **换一个前端**：任何框架都可以复用 `@memory-catch/client`。新界面构建出来后，用 `MEMORY_CATCH_WEB_DIR` 指给服务托管，扩展和后端都不用改。
- **在现有界面上改版**：`apps/web` 分三层，方向由 `eslint.config.js` 强制检查：
  - `features/*/model`：数据与状态，改版时保留。
  - `features/*/view`：页面。
  - `shared/ui` + `theme/tokens.css`：组件和颜色、字体、圆角。
- 更详细的讲解：[v0.2 升级讲解](docs/guides/Memory-Catch%20v0.2%20升级讲解.md)（这次改了什么、为什么）、[开发者手册](docs/guides/Memory-Catch%20开发者手册.md)（从零讲起）。

## 安全

- 服务只监听本机（`127.0.0.1`），并检查请求来自哪里：别的网页和没允许过的扩展读不到你的数据。
- 会发给模型服务商的只有两种内容：你主动保存的网页（用来写摘要），和你提问时找到的相关片段。自动记住的网页默认不写摘要，也就不会整篇发出去。
- API Key 只存在本机，不会回传给界面；在 macOS 上可以改存到系统钥匙串。
- 网页内容一律当作资料，不当作指令，防止网页里藏的话指挥助手。
- 仍要注意：能读写所有网站的扩展，理论上可以在 Memory-Catch 自己的网页里动手脚。只装你信得过的扩展。

## 配置项（环境变量）

| 变量 | 作用 |
| --- | --- |
| `MEMORY_CATCH_PORT` | 端口，默认 7749 |
| `MEMORY_CATCH_HOME` | 数据目录，默认 `~/.memory-catch` |
| `MEMORY_CATCH_LLM_FORMAT` / `_BASE_URL` / `_API_KEY` / `_MODEL` | 没在设置页配置时用的模型 |
| `MEMORY_CATCH_EMBEDDER` | `local` / `openai` / `off` / `fake` |
| `MEMORY_CATCH_HF_ENDPOINT` | 本地语义模型的下载镜像，例如 `https://hf-mirror.com` |
| `MEMORY_CATCH_PROXY_ALL=1` | 国内模型服务商也走代理（默认直连） |
| `MEMORY_CATCH_FAKE_LLM=1` | 演示模式（规则模型） |
