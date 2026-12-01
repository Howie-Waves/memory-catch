# Memory-Catch v0.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Execution note:** this plan is executed inline (superpowers:executing-plans) by the same agent that wrote the spec, in one session, at the user's explicit request ("直接开工，一路做到测试通过"). Tasks therefore pin down files, interfaces, test cases and commands precisely, but full implementation code lives in the repository rather than being duplicated here.

**Goal:** Build Memory-Catch v0.1 — a local-first, conversational tab catching & recall agent (Chrome MV3 extension + local Node service + replaceable React UI) as specified in `docs/superpowers/specs/2026-11-30-memory-catch-design.md`.

**Architecture:** pnpm TypeScript monorepo. `packages/contract` (zod API contract) is the single boundary; `packages/core` holds all domain logic over SQLite (FTS5 + in-memory vectors) with a persistent job queue, provider-neutral LLM adapters (Anthropic-compatible / OpenAI-compatible / fake) and an agent tool loop; `apps/server` is a thin Hono adapter that also hosts the web build; `apps/web` is a React UI that talks only through `packages/client`; `apps/extension` is a thin capture/tab-action connector.

**Tech Stack:** Node 22.22, pnpm 11, TypeScript 5.9.3, zod 4.6, Hono 4.13 + @hono/node-server 2.1, better-sqlite3 13.2, @anthropic-ai/sdk 1.15, openai 7.66, @huggingface/transformers 4.3, unpdf 2.2, linkedom 0.18, @mozilla/readability 0.6, undici 8.14, React 19.3, Vite 8.4, React Router 8.5, TanStack Query 5.108, Tailwind 4.3, lucide-react, Vitest 5.1, Testing Library 16, jsdom 31, Playwright 1.65, esbuild 0.28, ESLint 10 + typescript-eslint 8.74.

---

## File Structure

```
package.json · pnpm-workspace.yaml · tsconfig.base.json · vitest.config.ts · eslint.config.js · .gitignore · .editorconfig · README.md
packages/contract/src/
  common.ts      ItemKind, StageState, SessionSource, ErrorBody, Iso date schema
  items.ts       ItemSummary, ItemDetail, ListItemsQuery/Response, PatchItem, BulkItems, SearchQuery, SearchHit, Facets
  captures.ts    CaptureTab, CaptureRequest, CaptureResponse
  sessions.ts    Session, SessionDetail, ListSessions, PatchSession
  chat.ts        OpenTab, ChatRequest, AgentAction, UIMessage, ChatEvent, Conversation*, ActionResult
  settings.ts    ProviderFormat, EndpointInput/Public, Settings, SettingsUpdate, TestLlm*, ListModels*
  stats.ts       Health, Stats
  events.ts      ServerEvent union (GET /events)
  bridge.ts      Bridge envelope + method params/results
  presets.ts     PROVIDER_PRESETS
  routes.ts      ROUTES table (method, path, summary, query, body, response)
  openapi.ts     buildOpenApiDocument()
  index.ts
packages/client/src/
  http.ts        createHttp(), ApiError
  api.ts         createApiClient()  (one method per route)
  sse.ts         parseSSE()
  chat.ts        streamChat(), chatReducer(), initialChatState
  events.ts      subscribeServerEvents()
  bridge.ts      createBrowserBridge()
  display.ts     kindLabel(), stageSummary(), sessionDisplayName(), splitCitations(), relativeTime()
  index.ts
packages/core/src/
  core.ts / index.ts            createCore(options) → Core facade
  util/{clock,ids,errors,text,logger}.ts
  db/{database,migrations}.ts
  events/bus.ts
  text/{segment,chunk}.ts
  url/normalize.ts
  repo/{items,sessions,captures,chunks,jobs,conversations,settings}.repo.ts
  services/{capture,items,sessions,search,stats,settings,export}.service.ts
  search/{fts-query,hybrid,snippet}.ts
  jobs/{runner,types}.ts
  extract/{fetcher,html,pdf,extract.job}.ts
  enrich/{prompt,parse,enrich.job,session-name.job}.ts
  embed/{types,local,openai,fake,vector-index,embed.job,factory}.ts
  llm/{types,errors,json,anthropic,openai,fake,rule-based,factory}.ts
  agent/{prompt,tools,loop,citations,fallback,chat.service}.ts
  net/proxy.ts
apps/server/src/
  main.ts · config.ts · app.ts · static.ts
  http/{security,errors,validate}.ts
  routes/{health,captures,items,search,sessions,stats,chat,conversations,settings,events,data,openapi}.ts
  build.mjs
apps/web/  index.html · vite.config.ts · src/
  main.tsx · index.css · theme/tokens.css
  app/{App,routes}.tsx · app/layouts/{AppLayout,SidePanelLayout}.tsx
  shared/api/{client,queryKeys,useServerEvents}.ts · shared/bridge/{BridgeProvider.tsx,useBridge.ts}
  shared/i18n/{zh-CN,en,index}.ts(x) · shared/ui/*.tsx
  features/{library,search,item,session,chat,capture,settings,open}/{model,view}/*
apps/extension/  manifest.json · build.mjs · icons/ · src/
  background/{index,capture,wal,api,tabs,bridge-router,settings,badge}.ts
  content/{extractor,bridge}.ts · popup/{popup.html,popup.ts,popup.css} · sidepanel/{sidepanel.html,sidepanel.ts}
  shared/{i18n,messages}.ts · test/chrome-mock.ts
e2e/  playwright.config.ts · global-setup.ts · fixtures/site/* · tests/catch-and-recall.spec.ts
scripts/  smoke.ts · make-icons.mjs · make-fixture-pdf.mjs
docs/  product/PRD.md · architecture.md · api.md
```

Tests are colocated as `*.test.ts(x)`.

---

## M1 — Foundation

### Task 1: Workspace scaffold

**Files:** root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`, `.editorconfig`; `packages/{contract,client,core}/package.json` + `tsconfig.json`; `apps/server/package.json` + `tsconfig.json`.

- [ ] Root scripts: `dev`, `build`, `start`, `test`, `test:e2e`, `typecheck`, `lint`, `smoke`.
- [ ] `pnpm-workspace.yaml`: `packages/*`, `apps/*`, `e2e`; allow builds for `better-sqlite3`, `esbuild`, `onnxruntime-node`, `protobufjs`, `sharp`.
- [ ] Internal packages export TS sources: `"exports": { ".": "./src/index.ts" }`.
- [ ] `vitest.config.ts` uses `test.projects` = each package/app directory.
- [ ] Run `pnpm install` → succeeds; `node -e "require('better-sqlite3')(':memory:').prepare('select sqlite_version() v').get()"` from `packages/core` prints a version; FTS5 available (`create virtual table t using fts5(x)` succeeds).
- [ ] Commit `chore: scaffold pnpm workspace`.

### Task 2: Contract package

**Files:** `packages/contract/src/*.ts` (see structure), `packages/contract/src/contract.test.ts`.

- [ ] Define every schema from spec §5 with zod 4; export inferred types (`export type ItemSummary = z.infer<typeof ItemSummary>`).
- [ ] `ROUTES`: array of `{ id, method, path, summary, query?, body?, response, stream?: true }` covering every endpoint in spec §5.2.
- [ ] `buildOpenApiDocument()` → OpenAPI 3.1 object using `z.toJSONSchema`.
- [ ] `PROVIDER_PRESETS`: id, label, formats `{anthropic?: baseUrl, openai?: baseUrl}`, suggestedModels, docsUrl, note.
- [ ] Tests: CaptureRequest accepts html/pdf/unavailable tabs and rejects >20 tabs; ChatEvent discriminated union parses each type; `buildOpenApiDocument()` contains a path for every route and is JSON-serialisable; every preset has at least one format.
- [ ] `pnpm vitest run --project contract` → PASS. Commit `feat(contract): API contract v1`.

### Task 3: Core utilities — URL, segmentation, chunking

**Files:** `core/src/url/normalize.ts`, `core/src/text/segment.ts`, `core/src/text/chunk.ts`, `core/src/util/text.ts` + tests.

- [ ] `normalizeUrl(raw): { urlKey, domain, canonicalUrl }` per spec §7.1; `isCapturableUrl(url)`.
- [ ] `segmentWords(text): string[]` (Intl.Segmenter zh, lowercased, word-like only); `segmentForIndex(text): string`; `queryTerms(text): string[]` (dedup, drop stopwords, max 16).
- [ ] `estimateTokens(text)`, `chunkText(text, { targetTokens: 350, overlapTokens: 50, maxChunks: 400 }): string[]`.
- [ ] Tests: tracking params removed and remaining params sorted; `#section` dropped but `#/route` kept; `www.` and trailing slash removed; arXiv abs/pdf/vN/.pdf → same key; openreview forum/pdf → same key; `chrome://` not capturable; Chinese query segments into words and drops `的`; chunker respects target size, overlaps, never returns empty chunks, caps count.
- [ ] Run tests → PASS. Commit `feat(core): url normalization, segmentation, chunking`.

### Task 4: Database, migrations, repositories

**Files:** `core/src/db/{database,migrations}.ts`, `core/src/repo/*.repo.ts`, `core/src/util/{clock,ids,errors}.ts`, tests.

- [ ] `openDatabase(path | ':memory:')`: WAL, `foreign_keys=ON`, `busy_timeout`; `migrate(db)` applies the schema from spec §6 idempotently via `schema_migrations`.
- [ ] Repos are thin classes over prepared statements; items repo keeps `items_fts` in sync (insert/update/delete with segmented text) and manages `item_tags`; chunks repo keeps `chunks_fts` in sync.
- [ ] Tests: migrate twice is a no-op; insert item → FTS row exists with segmented Chinese; deleting item cascades captures, chunks, tags, FTS rows; jobs partial unique index prevents duplicate queued job of same type/item.
- [ ] Commit `feat(core): sqlite schema and repositories`.

### Task 5: Capture service

**Files:** `core/src/services/capture.service.ts` + test.

- [ ] `capture(req: CaptureRequest): CaptureResponse` in one transaction: find-or-create session by `clientSessionKey`; per tab: skip non-capturable; upsert item by `urlKey` (new → created; existing → updated, archived → active, title/favicon refresh, content replace when text hash differs); insert capture if `(item, session)` new (increments `capture_count`, `last_captured_at`, `last_session_id`); enqueue jobs: html → `enrich` + `embed` (only when text changed); pdf → `extract` (mode `pdf_wait`, run after 90 s) and `needsPdfUpload: true`; unavailable → `extract` (mode `fetch`) immediately.
- [ ] `attachPdf(itemId, bytes)`: extract text via `extract/pdf.ts`, store, mark extract done, enqueue enrich + embed.
- [ ] Emits `item.updated` / `session.updated` events.
- [ ] Tests: two tabs same paper (abs + pdf) → one item; retrying identical request is idempotent (same sessionId, capture_count unchanged); recapture in new session increments count and reactivates archived item; restricted URL → `skipped`; html content enqueues enrich+embed; unchanged text does not re-enqueue enrich; user tags survive recapture.
- [ ] Commit `feat(core): capture service with idempotent upsert`.

### Task 6: Job runner

**Files:** `core/src/jobs/{runner,types}.ts` + test.

- [ ] `JobRunner({ jobsRepo, handlers, clock, concurrency: { extract: 3, llm: 2, embed: 1 } })` with `start()`, `stop()`, `kick()`, `drain()` (test helper: run until no ready jobs).
- [ ] Handler returns `void` or throws; retry with backoff 5s/30s/120s up to `max_attempts`; on final failure call handler's `onFailed`.
- [ ] Startup resets `running` → `queued`.
- [ ] Tests (fake clock): success marks done; failure retries with backoff then fails and calls `onFailed`; crash recovery; concurrency limit respected; `kick()` wakes the loop.
- [ ] Commit `feat(core): persistent job runner`.

### Task 7: Search (keyword + vector + RRF)

**Files:** `core/src/search/{fts-query,hybrid,snippet}.ts`, `core/src/embed/{types,fake,vector-index}.ts`, `core/src/services/search.service.ts` + tests.

- [ ] `buildFtsQuery(terms)` → quoted OR expression (escapes quotes); empty → null.
- [ ] `VectorIndex` (load from chunks repo filtered by model, `upsertItem`, `removeItem`, `search(queryVec, { allowItems?, topK })`).
- [ ] `FakeEmbedder` (hashed bag-of-words over `segmentWords`, 256 dims, normalised).
- [ ] `SearchService.search({ q, kinds, tags, domain, from, to, status, sessionId, limit })` → `SearchHit[]` with RRF(k=60) over items_fts, chunks_fts, vectors; filters via allowed item set; snippet ±80 chars around first matched term with highlight ranges.
- [ ] `ItemsService.list(query)` (cursor pagination by `last_captured_at, id`), `get`, `patch`, `bulk`, `delete`, `markOpened`; `facets()`.
- [ ] Tests: Chinese query finds Chinese item; English query finds by chunk text; semantic-only match (fake embedder) surfaces item without keyword overlap in title; filters (kind, time range, tag) restrict results; archived excluded by default; snippet highlights match.
- [ ] Commit `feat(core): hybrid search and item services`.

### Task 8: Core facade + server API (non-LLM routes)

**Files:** `core/src/core.ts`, `core/src/index.ts`, `apps/server/src/{app,config,static}.ts`, `apps/server/src/http/*.ts`, `apps/server/src/routes/{health,captures,items,search,sessions,stats,events,data,openapi}.ts`, `apps/server/src/app.test.ts`, `apps/server/src/security.test.ts`.

- [ ] `createCore({ dbPath, dataDir, clock?, embedder?, llmFactory?, logger? })` wires repos, services, runner, bus; `close()`.
- [ ] `createApp(core, { port, webDir?, dev? })`: security middleware (spec §10), JSON error handler, routes validated with contract schemas, responses validated against contract schemas when `NODE_ENV !== 'production'`.
- [ ] `GET /events` SSE with heartbeat every 15 s.
- [ ] Static hosting with SPA fallback + CSP header; `/api/*` never falls back.
- [ ] Tests: capture → list → get → patch tags → search → delete round-trip; PDF upload path; `/openapi.json` served; Host `evil.com` → 403; Origin `https://evil.com` → 403; Origin `chrome-extension://abc` allowed; POST without JSON content-type → 415; unknown item → 404 with ErrorBody.
- [ ] Commit `feat(server): REST API v1 with security middleware`.

---

## M2 — Intelligence

### Task 9: LLM adapter layer

**Files:** `core/src/llm/{types,errors,json,anthropic,openai,fake,rule-based,factory}.ts`, `core/src/llm/anthropic.test.ts`, `core/src/llm/openai.test.ts`, `core/src/llm/json.test.ts`, `core/src/llm/test-server.ts` (mock HTTP server helper).

- [ ] Types per spec §7.8. Anthropic adapter: official SDK, auth header rule, neutral↔Anthropic message mapping (raw block replay when `rawFormat === 'anthropic'`), streaming via `messages.stream()` + `finalMessage()`, refusal handling, error mapping via SDK error classes. OpenAI adapter: official SDK, neutral↔chat-completions mapping, streamed tool-call accumulation by index, tolerant argument parsing. Both: `listModels()`.
- [ ] `extractJson(text)` tolerant of fences / prose.
- [ ] `ScriptedLlm` (tests) and `RuleBasedLlm` (E2E/demo; enrichment heuristics + search-then-answer chat with `[#id]` citations, `propose_open` on "打开/open", `propose_catch` on "收/catch" with open tabs).
- [ ] `createLlmClient(endpoint)` factory.
- [ ] Tests against a local mock server emitting realistic SSE: text streaming; tool call round-trip (request body contains `tool_result` / `role: tool`); auth headers per base URL; 401 → `auth`; connection refused → `connection`; OpenAI split tool-call argument deltas reassemble; invalid JSON arguments → tool error result.
- [ ] Commit `feat(core): anthropic- and openai-compatible LLM adapters`.

### Task 10: Settings service + routes

**Files:** `core/src/services/settings.service.ts`, `core/src/repo/settings.repo.ts`, `apps/server/src/routes/settings.ts` + tests.

- [ ] Stored shape: `llm.chat`, `llm.background`, `llm.outputLanguage`, `embedding.{mode, localModel, openai}`; env seeding (spec §7.9); `getPublic()` masks keys; `update()` keeps key when omitted, clears on `''`; emits `settings.changed`.
- [ ] `testLlm(endpoint)` sends a tiny prompt, returns latency/sample/error; `listModels()`.
- [ ] On LLM becoming configured: re-enqueue `enrich` for skipped/failed items. On embedding model change: re-enqueue `embed`.
- [ ] Tests: key never returned; partial update keeps key; env seeding applies only when unset; configuring LLM re-enqueues skipped items.
- [ ] Commit `feat(core): settings with masked secrets`.

### Task 11: Extraction, enrichment, embedding, session naming jobs

**Files:** `core/src/extract/{fetcher,html,pdf,extract.job}.ts`, `core/src/enrich/{prompt,parse,enrich.job,session-name.job}.ts`, `core/src/embed/{local,openai,embed.job,factory}.ts`, `core/src/net/proxy.ts` + tests; `scripts/make-fixture-pdf.mjs`.

- [ ] `fetchResource(url, { timeoutMs: 10000, maxBytes })`; `extractHtml(html, url)` via linkedom + Readability; `extractPdf(bytes)` via unpdf.
- [ ] Enrichment prompt + zod-tolerant parsing with one repair retry; stores fields, AI tags (preserving user tags); `skipped` when no LLM.
- [ ] Embed job: chunk → embed (batch 16) → store → update VectorIndex; `skipped` when embeddings off.
- [ ] `LocalEmbedder` (lazy pipeline, q8, cache dir, progress events, e5 prefixes); `OpenAIEmbedder`.
- [ ] Session naming job (≥2 items, after enrichment, fallback to none).
- [ ] Tests: html extraction from fixture; pdf extraction from generated fixture PDF; enrichment with ScriptedLlm (valid JSON, fenced JSON, invalid→repair→ok, invalid twice→failed); embed job populates chunks and makes item searchable semantically; session naming.
- [ ] Commit `feat(core): extraction, enrichment and embedding pipeline`.

### Task 12: Agent + chat service + routes

**Files:** `core/src/agent/{prompt,tools,loop,citations,fallback,chat.service}.ts`, `apps/server/src/routes/{chat,conversations}.ts` + tests.

- [ ] Tools per spec §7.7 with zod input schemas → JSON Schema; executors call services; results compact JSON.
- [ ] `runAgentTurn({ llm, system, history, userContent, tools, onEvent, signal, maxSteps: 6 })`.
- [ ] `ChatService.send(request, onEvent, signal)`: create/load conversation, build `<context>` (time, timezone, surface, open tabs or "同上", previous action outcomes), append-only history, persist user + assistant messages (ui + llm + provider key), citations validation, fallback when no LLM, `conversation_too_long` guard; `applyActionResult()`.
- [ ] SSE route streams ChatEvents; client disconnect aborts.
- [ ] Tests (ScriptedLlm): search→answer emits tool_start/tool_end/text_delta/citations/done in order; invalid citation ids dropped; `propose_open` emits action; `propose_catch` rejects unknown tabIds; history replay on second turn includes prior tool calls; fallback without LLM returns search results; LLM error → `error` event and message status `error`; abort mid-stream saves `aborted`.
- [ ] Commit `feat(core): retrieval agent and chat API`.

---

## M3 — Browser extension

### Task 13: Extension build + background capture engine

**Files:** `apps/extension/{package.json,manifest.json,build.mjs}`, `src/background/*.ts`, `src/content/{extractor,bridge}.ts`, `src/shared/*.ts`, `src/test/chrome-mock.ts`, tests `capture.test.ts`, `wal.test.ts`, `tabs.test.ts`.

- [ ] Manifest per spec §8 (MV3, module service worker, commands, side panel, content script `bridge.js` on `http://localhost/*` + `http://127.0.0.1/*`).
- [ ] `CaptureEngine.capture(tabs, { source, close, sessionName, note })`: filter → extract (concurrency 4, 8 s timeout) → WAL write → batched POST → PDF upload → WAL delete → close tabs (open session page first when closing would empty a window) → badge.
- [ ] WAL in `chrome.storage.local` + `chrome.alarms` retry every minute.
- [ ] Commands, context menus, idle detection, open URLs (optionally as tab group in new window).
- [ ] Bridge router (`runtime.onMessage` for bridge calls; validates sender origin == server origin).
- [ ] Exposes `globalThis.memoryCatch` test hooks (`catchWindow`, `catchTabs`, `setServerUrl`).
- [ ] Tests with chrome mock: restricted tabs skipped; server down → WAL kept, tabs still closed, retry flushes WAL; server up → WAL cleared; PDF upload invoked when `needsPdfUpload`; idle detection excludes active/pinned/audible; closing last tabs opens session page first.
- [ ] Commit `feat(extension): capture engine with WAL and bridge`.

### Task 14: Popup + side panel + icons

**Files:** `src/popup/*`, `src/sidepanel/*`, `scripts/make-icons.mjs`, `apps/extension/icons/*`.

- [ ] Popup per spec §8 (vanilla TS, zh/en strings).
- [ ] Side panel hosts iframe `${serverUrl}/?surface=sidepanel`, implements parent-side bridge (only responds to server-origin iframe), offline screen with start command.
- [ ] Icons generated once and committed.
- [ ] `pnpm --filter @memory-catch/extension build` → `dist/` loadable (manifest valid JSON, all referenced files exist — checked by a build-time assertion).
- [ ] Commit `feat(extension): popup, side panel and icons`.

---

## M4 — Web UI

### Task 15: Client SDK

**Files:** `packages/client/src/*.ts` + tests.

- [ ] `createApiClient({ baseUrl, fetch })` — one typed method per route; `ApiError` with code/status.
- [ ] `parseSSE`, `streamChat`, `chatReducer` (pure), `subscribeServerEvents` (EventSource with backoff reconnect), `createBrowserBridge` (iframe-parent or content-script transport, hello detection with 600 ms timeout, request timeouts), display helpers.
- [ ] Tests: SSE parser handles chunk boundaries, multi-line data, comments; reducer builds an assistant message from a full event sequence and handles error/abort; `splitCitations` parses `[#12]`; bridge request/response round trip with a fake window.
- [ ] Commit `feat(client): framework-agnostic SDK`.

### Task 16: Web app shell, design system, i18n

**Files:** `apps/web/{package.json,index.html,vite.config.ts,tsconfig.json}`, `src/{main.tsx,index.css}`, `src/theme/tokens.css`, `src/app/*`, `src/shared/{api,bridge,i18n,ui}/*`, `eslint.config.js` (boundaries).

- [ ] Vite dev server proxies `/api` to `127.0.0.1:7749`; build to `dist/`.
- [ ] Tokens (light/dark) mapped into Tailwind `@theme`; UI primitives; I18n provider (zh-CN default, en); QueryClient; BridgeProvider; server-events subscription updating caches.
- [ ] App layout (sidebar nav: 资料库 / 对话 / 设置, connection status) and SidePanel layout (tabs: 对话 / 收纳 / 搜索).
- [ ] ESLint boundary rules from spec §4.3; `pnpm lint` passes.
- [ ] Commit `feat(web): app shell, design tokens, i18n`.

### Task 17: Library, search, item, session views

**Files:** `src/features/{library,search,item,session,open}/**` + `LibraryPage.test.tsx`.

- [ ] Library: stats strip ("已帮你关闭 N 个标签页"), onboarding checklist, filter bar (kind/tag/domain/status), session-grouped infinite list, item cards with processing badges, search box → `/search?q=`.
- [ ] Search page with hits + snippets + highlights.
- [ ] Item page: summary, key points, editable tags/note, reader text, meta, capture history, actions (open, archive, delete, reprocess).
- [ ] Session page: rename, open all (bridge → tab group; fallback window.open), item list.
- [ ] Test: library renders sessions/items from a mocked client and shows empty state when no items.
- [ ] Commit `feat(web): library, search, item and session views`.

### Task 18: Chat + capture panel + settings

**Files:** `src/features/{chat,capture,settings}/**` + `ChatView.test.tsx`, `SettingsPage.test.tsx`.

- [ ] Chat: conversation list, message list, streaming bubble with tool trace, citation chips `[#id]` + citation cards, action cards (open / catch with checkboxes) executing via bridge then `POST .../actions/:id`, composer (Enter send, Shift+Enter newline, stop button), suggested prompts, no-model banner.
- [ ] Capture panel (side panel): open tabs of current window with checkboxes, idle filter, catch selected / catch idle.
- [ ] Settings: chat & background endpoint forms with presets, test connection, fetch models; embedding mode; data export / wipe; about (data dir, version, API docs link).
- [ ] Tests: chat view renders streamed text, citation card and action card from reducer state; settings form never shows stored key and sends only changed fields.
- [ ] Commit `feat(web): chat, capture panel and settings`.

---

## M5 — End-to-end, docs, verification

### Task 19: Server entry, build, dev workflow

**Files:** `apps/server/src/main.ts`, `apps/server/build.mjs`, root scripts.

- [ ] `main.ts`: load config, install proxy dispatcher, create data dir, `createCore`, `createApp`, `serve` on 127.0.0.1, start runner, graceful shutdown (SIGINT/SIGTERM).
- [ ] `pnpm build` builds web, extension, server bundle; `pnpm start` serves on 7749; `pnpm dev` runs server (tsx watch) + Vite + extension watch.
- [ ] Manual check: `curl -s localhost:7749/api/v1/health` → ok JSON.
- [ ] Commit `feat: production build and dev workflow`.

### Task 20: Playwright E2E

**Files:** `e2e/{package.json,playwright.config.ts,global-setup.ts,fixtures/site/*,tests/catch-and-recall.spec.ts}`.

- [ ] Global setup: build if needed; start fixture site (127.0.0.1:17750) and server (port 17749, temp home, `MEMORY_CATCH_FAKE_LLM=1`, `MEMORY_CATCH_EMBEDDER=fake`).
- [ ] Test: launch Chromium persistent context with extension; point extension at 17749; open 4 fixture tabs (EN article, ZH article, docs page, PDF); trigger `catchWindow`; assert fixture tabs closed and session page shown; wait for items processed; library lists 4 items; search "sparse attention" hits EN article; search "异步" hits ZH article; chat "find the webhook signature docs" shows citation card; clicking 打开 opens docs URL in a new tab via bridge.
- [ ] `pnpm test:e2e` → PASS.
- [ ] Commit `test: end-to-end catch and recall`.

### Task 21: Docs, smoke script, final verification

**Files:** `README.md`, `docs/product/PRD.md`, `docs/architecture.md`, `docs/api.md`, `scripts/smoke.ts`.

- [ ] README (中文): what/why, quick start (install, build, start, load extension, configure model), scripts, configuration env vars, data location, FAQ (CC Switch proxy reuse, proxies, HF mirror).
- [ ] PRD, architecture (including "how to build a new frontend"), API (endpoint table, SSE events, bridge protocol, link to `/api/v1/openapi.json`).
- [ ] `scripts/smoke.ts`: uses configured settings or env; enrich one sample page and run one chat turn; prints results and token usage. Not run automatically.
- [ ] Full verification: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e`; start server and visually check UI in the built-in browser.
- [ ] Commit `docs: README, PRD, architecture and API reference`.
