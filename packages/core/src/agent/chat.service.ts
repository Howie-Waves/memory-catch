import {
  ActionResultRequest,
  ChatRequest,
  PatchConversationRequest,
  type ActionResultResponse,
  type AgentAction,
  type ChatEvent,
  type ChatFocus,
  type ChatRequestInput,
  type ConversationDetail,
  type ConversationList,
  type ConversationSummary,
  type ItemSummary,
  type MessageStatus,
  type ToolTraceEntry,
  type UIMessage,
} from '@memory-catch/contract';
import type { CoreContext } from '../context';
import { LlmError } from '../llm/errors';
import type { LlmProvider } from '../llm/provider';
import type { LlmMessage } from '../llm/types';
import type { InsightsService } from '../insights/insights.service';
import type { TopicsService } from '../insights/topics.service';
import { parseJson, type ConversationRow, type MessageRow } from '../repo/rows';
import type { SearchService } from '../search/search.service';
import type { ItemsService } from '../services/items.service';
import type { SessionsService } from '../services/sessions.service';
import type { HistoryService } from '../services/history.service';
import { toIso } from '../util/clock';
import { AppError, errorMessage, notFound } from '../util/errors';
import { newId } from '../util/ids';
import { sha1, truncate } from '../util/text';
import { citedIds, dropUnknownCitations } from './citations';
import { runAgentTurn } from './loop';
import { buildContextBlock, CHAT_SYSTEM_PROMPT, CHAT_SYSTEM_PROMPT_NO_TOOLS, describeFocusPage, describeFocusTopic } from './prompt';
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
  /** Saved pages the model was shown in this turn: later answers may cite them too. */
  shownIds?: number[];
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

export interface ChatDeps {
  ctx: CoreContext;
  llm: LlmProvider;
  search: SearchService;
  items: ItemsService;
  sessions: SessionsService;
  history: HistoryService;
  topics: TopicsService;
  insights: InsightsService;
}

export class ChatService {
  /** Assistant messages still being written, by conversation: not in the database until the turn ends. */
  private readonly live = new Map<string, StoredUi>();

  constructor(private readonly deps: ChatDeps) {}

  list(): ConversationList {
    return { conversations: this.deps.ctx.repos.conversations.list().map((c) => this.summary(c, c.message_count)) };
  }

  private summary(row: ConversationRow, messageCount: number): ConversationSummary {
    const focus = parseJson<ChatFocus | null>(row.focus, null);
    const title = focus ? this.focusTitle(focus) : null;
    return {
      id: row.id,
      title: row.title,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
      messageCount,
      // the page may have been deleted since, the topic dissolved
      focus: focus && title !== null ? { ...focus, title } : null,
    };
  }

  private focusTitle(focus: ChatFocus): string | null {
    const { repos } = this.deps.ctx;
    return (focus.type === 'item' ? repos.items.getSummaryRow(focus.id)?.title : repos.topics.get(focus.id)?.name) ?? null;
  }

  rename(id: string, input: unknown): ConversationSummary {
    const { title } = PatchConversationRequest.parse(input);
    const { conversations } = this.deps.ctx.repos;
    if (!conversations.rename(id, title)) throw notFound('会话');
    return this.summary(conversations.get(id)!, conversations.messages(id).length);
  }

  get(id: string): ConversationDetail {
    const { repos } = this.deps.ctx;
    const conversation = repos.conversations.get(id);
    if (!conversation) throw notFound('会话');
    const messages = repos.conversations.messages(id).map((row) => this.hydrate(parseJson<StoredUi>(row.ui, emptyUi(row))));
    return { ...this.summary(conversation, messages.length), messages };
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
    if (request.retry) {
      const lastQuestion = rows.findLastIndex((row) => row.role === 'user');
      if (lastQuestion >= 0) repos.conversations.deleteMessages(rows.splice(lastQuestion).map((row) => row.id));
    }
    const llm = this.deps.llm.chat();
    const history = rebuildHistory(rows, llm?.providerKey);
    if (JSON.stringify(history).length > MAX_HISTORY_CHARS) {
      throw new AppError('conversation_too_long', '这个对话已经很长了，开一个新对话效果会更好');
    }
    if (!conversation) {
      const about = request.context?.focus;
      conversation = {
        id: newId('c'),
        title: truncate(request.message.replace(/\s+/g, ' '), 40),
        tabs_hash: null,
        focus: about && this.focusTitle(about) !== null ? JSON.stringify({ type: about.type, id: about.id }) : null,
        created_at: now,
        updated_at: now,
      };
      repos.conversations.create(conversation);
    }
    const shown = new Set(rows.flatMap((row) => shownBefore(row)));
    const focus = await this.describeFocus(parseJson<ChatFocus | null>(conversation.focus, null), request.message, shown);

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
      focus,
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
      const augmented = await this.augmentedPrompt(userContent, request.message, shown);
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
        assistant.text = await this.fallback(request.message, emit, shown);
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
            topics: this.deps.topics,
            insights: this.deps.insights,
            shown: (ids) => ids.forEach((id) => shown.add(id)),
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
      const cited = this.cite(assistant, shown);
      if (cited.length) emit({ type: 'citations', items: cited });
      assistant.status = 'complete';
    } catch (error) {
      // keep what was already shown: the answer so far and the steps taken
      if (!assistant.text) assistant.text = partial.text.trim();
      if (!assistant.toolTrace.length) assistant.toolTrace = partial.trace.map((t) => ({ ...t, ok: t.ok ?? false }));
      this.cite(assistant, shown);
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

    assistant.shownIds = [...shown];
    // synchronous from here on: no confirmation can slip in between leaving memory and reaching the database
    this.live.delete(conversation.id);
    if (!repos.conversations.get(conversation.id)) return; // deleted while the answer was being written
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

  /** Settles which pages the answer cites; marks of pages the model was never shown are made up and go. */
  private cite(message: StoredUi, shown: Set<number>): ItemSummary[] {
    message.text = dropUnknownCitations(message.text, shown);
    const cited = this.deps.items.summaries(citedIds(message.text));
    message.citationIds = cited.map((item) => item.id);
    return cited;
  }

  /** What the conversation is about, with the parts of the page that matter for this question. */
  private async describeFocus(focus: ChatFocus | null, question: string, shown: Set<number>): Promise<string | undefined> {
    if (!focus) return undefined;
    const { repos } = this.deps.ctx;
    if (focus.type === 'topic') {
      if (!repos.topics.activeMembers().some((member) => member.topic_id === focus.id)) return undefined; // dissolved since
      const topic = this.deps.topics.get(focus.id);
      const pages = topic.items.slice(0, 25);
      pages.forEach((page) => shown.add(page.id));
      return describeFocusTopic({ name: topic.name, keywords: topic.keywords, pages, total: topic.items.length });
    }
    const row = repos.items.getRow(focus.id);
    if (!row) return undefined;
    shown.add(row.id);
    const passages = row.text ? await this.deps.search.passages(row.id, question, 5) : [];
    return describeFocusPage({ id: row.id, title: row.title, domain: row.domain, summary: row.summary, keyPoints: parseJson<string[]>(row.key_points, []), note: row.note, passages });
  }

  /** The user's turn plus the top search results, for models that cannot call the search tool themselves. */
  private async augmentedPrompt(userContent: string, question: string, shown: Set<number>): Promise<string> {
    const res = await this.deps.search.search({ q: question, limit: 8, history: false });
    res.hits.forEach((hit) => shown.add(hit.item.id));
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

  private async fallback(message: string, emit: (event: ChatEvent) => void, shown: Set<number>): Promise<string> {
    const res = await this.deps.search.search({ q: message, limit: 6, history: false });
    res.hits.forEach((hit) => shown.add(hit.item.id));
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

/** Pages shown to the model in an earlier turn (older messages only recorded what was cited). */
function shownBefore(row: MessageRow): number[] {
  if (row.role !== 'assistant') return [];
  const ui = parseJson<Partial<StoredUi>>(row.ui, {});
  return ui.shownIds ?? ui.citationIds ?? [];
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
