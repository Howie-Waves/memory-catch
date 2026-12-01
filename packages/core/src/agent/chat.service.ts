import {
  ActionResultRequest,
  ChatRequest,
  type ActionResultResponse,
  type AgentAction,
  type ChatEvent,
  type ChatRequestInput,
  type ConversationDetail,
  type ConversationList,
  type MessageStatus,
  type ToolTraceEntry,
  type UIMessage,
} from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { LlmError } from '../llm/errors';
import type { LlmProvider } from '../llm/provider';
import type { LlmMessage } from '../llm/types';
import { parseJson, type MessageRow } from '../repo/rows';
import type { SearchService } from '../search/search.service';
import type { ItemsService } from '../services/items.service';
import type { SessionsService } from '../services/sessions.service';
import type { HistoryService } from '../services/history.service';
import { toIso } from '../util/clock';
import { AppError, errorMessage, notFound } from '../util/errors';
import { newId } from '../util/ids';
import { sha1, truncate } from '../util/text';
import { runAgentTurn } from './loop';
import { buildContextBlock, CHAT_SYSTEM_PROMPT, CHAT_SYSTEM_PROMPT_NO_TOOLS } from './prompt';
import type { LlmClient } from '../llm/types';
import { kindLabel } from './labels';
import { AGENT_TOOLS } from './tools';

/** What is persisted in messages.ui (citations by id; hydrated on read). */
interface StoredUi {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  citationIds: number[];
  actions: AgentAction[];
  toolTrace: ToolTraceEntry[];
  status: MessageStatus;
  error: { code: string; message: string } | null;
}

const MAX_HISTORY_CHARS = 240_000;

/** Providers/models that rejected tool calling in this process; they get retrieval-augmented answers. */
const NO_TOOLS = new Set<string>();

function toolsUnsupported(error: unknown): boolean {
  if (!(error instanceof LlmError)) return false;
  if (error.code !== 'bad_request' && error.code !== 'not_found' && error.code !== 'unknown') return false;
  return /tool|function/i.test(error.detail ?? error.message);
}
const CITATION = /\[#(\d+)\]/g;

export function citedIds(text: string): number[] {
  const ids: number[] = [];
  for (const match of text.matchAll(CITATION)) {
    const id = Number(match[1]);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export interface ChatDeps {
  ctx: CoreContext;
  llm: LlmProvider;
  search: SearchService;
  items: ItemsService;
  sessions: SessionsService;
  history: HistoryService;
}

export class ChatService {
  /** Assistant messages still being written, by conversation: not in the database until the turn ends. */
  private readonly live = new Map<string, StoredUi>();

  constructor(private readonly deps: ChatDeps) {}

  list(): ConversationList {
    return {
      conversations: this.deps.ctx.repos.conversations.list().map((c) => ({
        id: c.id,
        title: c.title,
        createdAt: toIso(c.created_at),
        updatedAt: toIso(c.updated_at),
        messageCount: c.message_count,
      })),
    };
  }

  get(id: string): ConversationDetail {
    const { repos } = this.deps.ctx;
    const conversation = repos.conversations.get(id);
    if (!conversation) throw notFound('会话');
    const messages = repos.conversations.messages(id).map((row) => this.hydrate(parseJson<StoredUi>(row.ui, emptyUi(row))));
    return {
      id: conversation.id,
      title: conversation.title,
      createdAt: toIso(conversation.created_at),
      updatedAt: toIso(conversation.updated_at),
      messageCount: messages.length,
      messages,
    };
  }

  delete(id: string): void {
    if (!this.deps.ctx.repos.conversations.delete(id)) throw notFound('会话');
  }

  /** Records whether the user confirmed an action the assistant proposed. */
  applyActionResult(conversationId: string, actionId: string, input: unknown): ActionResultResponse {
    const body = ActionResultRequest.parse(input);
    const { repos } = this.deps.ctx;
    // confirmed while the assistant is still writing (e.g. right before the side panel closes):
    // record it on the message in flight, which is saved with it when the turn ends
    const pending = this.live.get(conversationId)?.actions.find((a) => a.id === actionId);
    if (pending) {
      pending.state = body.state;
      if (body.result) pending.result = body.result;
      return { action: pending };
    }
    for (const row of repos.conversations.messages(conversationId)) {
      if (row.role !== 'assistant') continue;
      const ui = parseJson<StoredUi>(row.ui, emptyUi(row));
      const action = ui.actions.find((a) => a.id === actionId);
      if (!action) continue;
      action.state = body.state;
      if (body.result) action.result = body.result;
      repos.conversations.updateMessage(row.id, { ui: JSON.stringify(ui) });
      return { action };
    }
    throw notFound('动作');
  }

  /** Runs one chat turn, streaming ChatEvents through `emit`. Never throws after `start` was emitted. */
  async send(input: ChatRequestInput, emit: (event: ChatEvent) => void, signal?: AbortSignal): Promise<void> {
    const request = ChatRequest.parse(input);
    const { repos, clock } = this.deps.ctx;
    const now = clock.now();

    let conversation = request.conversationId ? repos.conversations.get(request.conversationId) : undefined;
    if (request.conversationId && !conversation) throw notFound('会话');
    const rows = conversation ? repos.conversations.messages(conversation.id) : [];
    const llm = this.deps.llm.chat();
    const history = rebuildHistory(rows, llm?.providerKey);
    if (JSON.stringify(history).length > MAX_HISTORY_CHARS) {
      throw new AppError('conversation_too_long', '这个对话已经很长了，开一个新对话效果会更好');
    }
    if (!conversation) {
      conversation = { id: newId('c'), title: truncate(request.message.replace(/\s+/g, ' '), 40), tabs_hash: null, created_at: now, updated_at: now };
      repos.conversations.create(conversation);
    }

    const tabs = request.context?.openTabs;
    const tabsHash = tabs ? sha1(JSON.stringify(tabs.map((t) => [t.tabId, t.url, t.title, t.pinned]))) : null;
    const userContent = `${buildContextBlock({
      now,
      timeZone: request.context?.timezone,
      surface: request.context?.surface ?? 'app',
      openTabs: tabs,
      tabsUnchanged: Boolean(tabs && conversation.tabs_hash === tabsHash),
      actionNotes: previousActionNotes(rows),
      extension: request.context?.extension,
      library: { items: repos.items.countByStatus().total, historyPages: repos.history.count() },
    })}\n\n${request.message}`;

    const userUi: StoredUi = {
      id: newId('m'),
      role: 'user',
      text: request.message,
      createdAt: toIso(now),
      citationIds: [],
      actions: [],
      toolTrace: [],
      status: 'complete',
      error: null,
    };
    repos.conversations.addMessage({
      id: userUi.id,
      conversation_id: conversation.id,
      role: 'user',
      ui: JSON.stringify(userUi),
      llm: JSON.stringify({ role: 'user', content: userContent } satisfies LlmMessage),
      provider_key: null,
      created_at: now,
    });

    const assistant: StoredUi = {
      id: newId('m'),
      role: 'assistant',
      text: '',
      createdAt: toIso(now),
      citationIds: [],
      actions: [],
      toolTrace: [],
      status: 'streaming',
      error: null,
    };
    emit({ type: 'start', conversationId: conversation.id, userMessageId: userUi.id, assistantMessageId: assistant.id });
    this.live.set(conversation.id, assistant);

    let added: LlmMessage[] | null = null;
    let emittedSomething = false;
    // what the user has seen so far, kept in case the turn is cut short (client gone, model error)
    const partial = { text: '', trace: [] as ToolTraceEntry[] };
    const track = (event: Parameters<typeof emit>[0]) => {
      emittedSomething = true;
      if (event.type === 'text_delta') partial.text += event.delta;
      else if (event.type === 'narration') {
        if (partial.text.endsWith(event.text)) partial.text = partial.text.slice(0, partial.text.length - event.text.length).trimEnd();
        partial.trace.push({ id: `note-${partial.trace.length}`, name: 'note', label: event.text.trim(), ok: true, summary: null });
      } else if (event.type === 'tool_start') partial.trace.push({ id: event.id, name: event.name, label: event.label, ok: null, summary: null });
      else if (event.type === 'tool_end') {
        const entry = partial.trace.find((t) => t.id === event.id);
        if (entry) Object.assign(entry, { ok: event.ok, summary: event.summary });
      }
      emit(event);
    };
    const withoutTools = async (client: LlmClient) => {
      const augmented = await this.augmentedPrompt(userContent, request.message);
      repos.conversations.updateMessage(userUi.id, { llm: JSON.stringify({ role: 'user', content: augmented } satisfies LlmMessage) });
      let text = '';
      let final: LlmMessage | undefined;
      for await (const event of client.stream({ system: CHAT_SYSTEM_PROMPT_NO_TOOLS, messages: [...history, { role: 'user', content: augmented }], maxTokens: 2048, signal })) {
        if (event.type === 'text') {
          text += event.delta;
          emit({ type: 'text_delta', delta: event.delta });
        } else final = event.message;
      }
      assistant.text = text.trim();
      added = [final ?? { role: 'assistant', content: text }];
    };
    try {
      if (!llm) {
        assistant.text = await this.fallback(request.message, emit);
      } else if (NO_TOOLS.has(llm.providerKey)) {
        await withoutTools(llm);
      } else {
        const result = await runAgentTurn({
          llm,
          system: CHAT_SYSTEM_PROMPT,
          messages: [...history, { role: 'user', content: userContent }],
          tools: AGENT_TOOLS,
          signal,
          runtime: {
            repos,
            search: this.deps.search,
            items: this.deps.items,
            sessions: this.deps.sessions,
            openTabs: tabs,
            history: this.deps.history,
            proposeAction: (action) => {
              assistant.actions.push(action);
              emit({ type: 'action', action });
            },
          },
          onEvent: track,
        }).catch(async (error: unknown) => {
          // the provider or model has no tool calling: search ourselves and let the model answer from the results
          if (!toolsUnsupported(error) || emittedSomething || signal?.aborted) throw error;
          NO_TOOLS.add(llm.providerKey);
          this.deps.ctx.logger.warn(`模型 ${llm.model} 不支持工具调用，改用"先检索再回答"模式`);
          await withoutTools(llm);
          return null;
        });
        if (result) {
          assistant.text = result.text;
          assistant.toolTrace = result.toolTrace;
          added = result.added;
        }
      }
      const cited = this.deps.items.summaries(citedIds(assistant.text));
      assistant.citationIds = cited.map((item) => item.id);
      if (cited.length) emit({ type: 'citations', items: cited });
      assistant.status = 'complete';
    } catch (error) {
      // keep what was already shown: the answer so far and the steps taken
      if (!assistant.text) assistant.text = partial.text.trim();
      if (!assistant.toolTrace.length) assistant.toolTrace = partial.trace.map((t) => ({ ...t, ok: t.ok ?? false }));
      assistant.citationIds = this.deps.items.summaries(citedIds(assistant.text)).map((item) => item.id);
      if (signal?.aborted || (error instanceof LlmError && error.code === 'aborted')) {
        assistant.status = 'aborted';
      } else {
        const code = error instanceof LlmError ? 'llm_error' : 'internal';
        assistant.status = 'error';
        assistant.error = { code, message: errorMessage(error) };
        this.deps.ctx.logger.warn('对话失败', error);
        emit({ type: 'error', code, message: assistant.error.message });
      }
    }

    // synchronous from here on: no confirmation can slip in between leaving memory and reaching the database
    this.live.delete(conversation.id);
    repos.conversations.addMessage({
      id: assistant.id,
      conversation_id: conversation.id,
      role: 'assistant',
      ui: JSON.stringify(assistant),
      llm: added ? JSON.stringify(added) : null,
      provider_key: llm?.providerKey ?? null,
      created_at: clock.now(),
    });
    repos.conversations.touch(conversation.id, clock.now(), tabsHash ?? conversation.tabs_hash);
    emit({ type: 'done', message: this.hydrate(assistant) });
  }

  /** The user's turn plus the top search results, for models that cannot call the search tool themselves. */
  private async augmentedPrompt(userContent: string, question: string): Promise<string> {
    const res = await this.deps.search.search({ q: question, limit: 8 });
    const results = res.hits.map((hit) =>
      [
        `[#${hit.item.id}] ${hit.item.title}`,
        `网站：${hit.item.domain} · 类型：${kindLabel(hit.item.kind)} · 收纳于：${hit.item.lastCapturedAt.slice(0, 10)}`,
        hit.item.summary ? `摘要：${hit.item.summary}` : '',
        hit.snippet ? `相关片段：${hit.snippet}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
    return `${userContent}\n\n<search_results>\n${results.join('\n\n') || '（没有找到相关收藏）'}\n</search_results>`;
  }

  private async fallback(message: string, emit: (event: ChatEvent) => void): Promise<string> {
    const res = await this.deps.search.search({ q: message, limit: 6 });
    const text = res.hits.length
      ? `还没有配置模型，下面是直接检索的结果（在「设置」里配置模型后，我能理解更复杂的问题）：\n${res.hits
          .map((hit, i) => `${i + 1}. ${hit.item.title} [#${hit.item.id}]`)
          .join('\n')}`
      : '还没有配置模型，我只能做关键词和语义检索，这次没有找到相关收藏。可以换个关键词，或在「设置」里配置模型后再问我。';
    emit({ type: 'text_delta', delta: text });
    return text;
  }

  private hydrate(ui: StoredUi): UIMessage {
    return {
      id: ui.id,
      role: ui.role,
      text: ui.text,
      createdAt: ui.createdAt,
      citations: this.deps.items.summaries(ui.citationIds ?? []),
      actions: ui.actions ?? [],
      toolTrace: ui.toolTrace ?? [],
      status: ui.status,
      error: ui.error ?? null,
    };
  }
}

function emptyUi(row: MessageRow): StoredUi {
  return {
    id: row.id,
    role: row.role,
    text: '',
    createdAt: toIso(row.created_at),
    citationIds: [],
    actions: [],
    toolTrace: [],
    status: 'complete',
    error: null,
  };
}

/**
 * Replays stored turns append-only. Provider-native payloads (thinking blocks,
 * reasoning) are kept only when the same provider/model is still in use.
 */
export function rebuildHistory(rows: MessageRow[], providerKey: string | undefined): LlmMessage[] {
  const history: LlmMessage[] = [];
  for (const row of rows) {
    if (row.role === 'user') {
      const message = parseJson<LlmMessage | null>(row.llm, null);
      if (message) history.push(message);
      continue;
    }
    const entries = parseJson<LlmMessage[] | null>(row.llm, null);
    if (entries?.length) {
      const sameProvider = row.provider_key === providerKey;
      for (const entry of entries) {
        if (entry.role === 'assistant' && !sameProvider) history.push({ role: 'assistant', content: entry.content, toolCalls: entry.toolCalls });
        else history.push(entry);
      }
      continue;
    }
    const ui = parseJson<StoredUi | null>(row.ui, null);
    if (ui?.text) history.push({ role: 'assistant', content: ui.text });
  }
  return history;
}

function previousActionNotes(rows: MessageRow[]): string[] {
  const last = [...rows].reverse().find((row) => row.role === 'assistant');
  if (!last) return [];
  const ui = parseJson<StoredUi | null>(last.ui, null);
  return (ui?.actions ?? [])
    .filter((a) => a.state !== 'proposed')
    .map((a) => {
      const what = a.type === 'open_items' ? `打开 ${a.itemIds.length} 个收藏` : `收纳 ${a.tabs.length} 个标签页`;
      return a.state === 'done' ? `上一轮提议的"${what}"：用户已确认执行。${a.result ?? ''}` : `上一轮提议的"${what}"：用户取消了。`;
    });
}
