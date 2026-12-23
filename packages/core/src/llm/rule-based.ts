import { guessKind } from '../capture/heuristics';
import { queryTerms } from '../text/segment';
import { TASK_MARKERS } from './markers';
import {
  collect,
  type AssistantMessage,
  type LlmClient,
  type LlmCompletion,
  type LlmMessage,
  type LlmRequest,
  type LlmStreamEvent,
} from './types';

let counter = 0;
const id = () => `rb_${++counter}`;

function lastUserText(messages: LlmMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === 'user') return m.content;
  }
  return '';
}

/** The user's own words, without the <context> block the agent prepends. */
function userQuestion(content: string): string {
  return content.replace(/<context>[\s\S]*?<\/context>/, '').trim();
}

function topTerms(text: string, n: number): string[] {
  const counts = new Map<string, number>();
  for (const term of queryTerms(text, 400)) counts.set(term, (counts.get(term) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([term]) => term.length > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([term]) => term);
}

function sentences(text: string): string[] {
  return text
    .replace(/^#{1,6} .*$/gm, '')
    .replace(/^\s*(?:[-*+>]|\d+\.)\s+/gm, '')
    .replace(/[*`|]/g, '')
    .split(/(?<=[。！？!?.])\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);
}

interface SearchResultItem {
  id: number;
  title: string;
  domain?: string;
}

/**
 * Deterministic stand-in for a real model (MEMORY_CATCH_FAKE_LLM=1). It really
 * calls the agent's tools and cites results, so E2E tests and demos exercise the
 * full pipeline without network access or cost. It is not smart.
 */
export class RuleBasedLlm implements LlmClient {
  readonly format = 'fake' as const;
  readonly model = 'rule-based';
  readonly providerKey = 'fake|rule-based|rule-based';

  async *stream(request: LlmRequest): AsyncIterable<LlmStreamEvent> {
    const message = this.respond(request);
    const text = message.content;
    for (let i = 0; i < text.length; i += 8) yield { type: 'text', delta: text.slice(i, i + 8) };
    yield {
      type: 'done',
      message,
      stopReason: message.toolCalls?.length ? 'tool_use' : 'end',
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }

  complete(request: Omit<LlmRequest, 'tools'>): Promise<LlmCompletion> {
    return collect(this.stream(request));
  }

  async listModels(): Promise<string[]> {
    return [this.model];
  }

  private respond(request: LlmRequest): AssistantMessage {
    if (request.system.startsWith(TASK_MARKERS.enrich)) return { role: 'assistant', content: this.enrich(lastUserText(request.messages)) };
    if (request.system.startsWith(TASK_MARKERS.sessionName)) {
      const terms = topTerms(lastUserText(request.messages), 2);
      return { role: 'assistant', content: terms.length ? `${terms.join(' · ')} 相关资料` : '一组网页' };
    }
    if (request.system.startsWith(TASK_MARKERS.topicName)) return { role: 'assistant', content: /初步名字：(.*)/.exec(lastUserText(request.messages))?.[1] ?? '' };
    if (request.system.startsWith(TASK_MARKERS.connectionTest)) return { role: 'assistant', content: 'OK' };
    return this.chat(request);
  }

  private enrich(input: string): string {
    const title = /标题：(.*)/.exec(input)?.[1]?.trim() ?? '';
    const url = /网址：(.*)/.exec(input)?.[1]?.trim() ?? '';
    const domain = /站点：(.*)/.exec(input)?.[1]?.trim() ?? '';
    const body = input.split(/正文[^\n]*\n/)[1]?.replace(/<\/page>[\s\S]*$/, '') ?? '';
    const parts = sentences(body);
    const cjk = (body.match(/[一-鿿]/g)?.length ?? 0) > body.length * 0.2;
    const terms = topTerms(`${title} ${title} ${body}`, 12);
    return JSON.stringify({
      summary: (parts[0] ?? title).slice(0, 140),
      kind: guessKind(url, domain) ?? 'article',
      tags: terms.slice(0, 3),
      keywords: terms,
      keyPoints: parts.slice(0, 3).map((s) => s.slice(0, 120)),
      language: cjk ? 'zh' : 'en',
    });
  }

  private chat(request: LlmRequest): AssistantMessage {
    const messages = request.messages;
    const last = messages.at(-1);
    const question = userQuestion(lastUserText(messages));
    const wantsOpen = /打开|重新打开|\bopen\b/i.test(question);
    const wantsCatch = /收起|收纳|关掉|关闭|\bcatch\b|clean up/i.test(question);

    if (last?.role === 'user') {
      if (wantsCatch) {
        const tabs = [...lastUserText(messages).matchAll(/- \[tab (\d+)\] (.*?) — /g)].map((m) => ({ id: Number(m[1]), title: m[2]! }));
        const terms = queryTerms(question.replace(/收起来|收纳|关掉|关闭|标签页?|都|把|和|有关|相关|的/g, ' '));
        const picked = tabs.filter((tab) => terms.some((term) => tab.title.toLowerCase().includes(term)));
        const chosen = picked.length ? picked : tabs;
        if (chosen.length) {
          return {
            role: 'assistant',
            content: `我挑出了 ${chosen.length} 个相关的标签页，确认后收纳。`,
            toolCalls: [{ id: id(), name: 'propose_catch', input: { tabIds: chosen.map((t) => t.id), sessionName: terms.join(' ') || undefined } }],
          };
        }
      }
      const filler = /我之前|之前|好像|刚才|瞄了一眼|看了一眼|是吗|你把|也给我|给我|帮我|找一下|找找|找了|一首叫|一首|一篇|一下|请|重新打开|打开|那篇|那个|标签页?|[《》？?。，,！!]/g;
      const query = question.replace(filler, ' ').replace(/\s+/g, ' ').trim() || question;
      return { role: 'assistant', content: '', toolCalls: [{ id: id(), name: 'search_memories', input: { query, limit: 5 } }] };
    }

    // after tool results: summarise the latest search, optionally propose opening
    const results = this.latestSearchResults(messages);
    const proposedOpen = messages.some((m) => m.role === 'assistant' && m.toolCalls?.some((c) => c.name === 'propose_open'));
    const proposedCatch = messages.some((m) => m.role === 'assistant' && m.toolCalls?.some((c) => c.name === 'propose_catch'));
    if (proposedCatch) return { role: 'assistant', content: '请在下方确认要收纳的标签页。' };

    // nothing saved: look in the browser history, like a real model is told to
    const lastResult = last?.role === 'tool_results' ? last.results[0] : undefined;
    if (lastResult?.name === 'search_memories' && !results.length) {
      const asked = [...messages].reverse().find((m) => m.role === 'assistant' && m.toolCalls?.some((c) => c.name === 'search_memories'));
      const query = (asked?.role === 'assistant' ? asked.toolCalls?.find((c) => c.name === 'search_memories')?.input : undefined) as { query?: string } | undefined;
      return { role: 'assistant', content: '', toolCalls: [{ id: id(), name: 'search_history', input: { query: query?.query ?? question, limit: 5 } }] };
    }
    if (lastResult?.name === 'search_history' && !proposedOpen) {
      const visits = (() => {
        try {
          return ((JSON.parse(lastResult.content) as { results?: { historyId: number; title: string }[] }).results ?? []);
        } catch {
          return [];
        }
      })();
      if (!visits.length) return { role: 'assistant', content: '收藏和浏览历史里都没有找到相关的页面。' };
      if (wantsOpen) {
        return {
          role: 'assistant',
          content: `在浏览历史里找到了：${visits[0]!.title}`,
          toolCalls: [{ id: id(), name: 'propose_open', input: { historyIds: [visits[0]!.historyId] } }],
        };
      }
      return { role: 'assistant', content: `在浏览历史里找到了这些（还没保存过）：\n${visits.map((v, i) => `${i + 1}. ${v.title}`).join('\n')}` };
    }
    if (proposedOpen && lastResult?.name === 'propose_open' && !results.length) return { role: 'assistant', content: '点下面的按钮就能打开。' };
    if (wantsOpen && results.length && !proposedOpen) {
      return {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: id(), name: 'propose_open', input: { ids: results.slice(0, 3).map((r) => r.id) } }],
      };
    }
    if (!results.length) return { role: 'assistant', content: '没有在你的收藏里找到相关内容，换个关键词试试？' };
    const lines = results.slice(0, 5).map((r, i) => `${i + 1}. ${r.title} [#${r.id}]`);
    return { role: 'assistant', content: `我在你的收藏里找到了这些：\n${lines.join('\n')}` };
  }

  private latestSearchResults(messages: LlmMessage[]): SearchResultItem[] {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]!;
      if (m.role !== 'tool_results') continue;
      for (const result of m.results) {
        if (result.name !== 'search_memories' && result.name !== 'list_memories') continue;
        try {
          const parsed = JSON.parse(result.content) as { results?: SearchResultItem[]; items?: SearchResultItem[] };
          return parsed.results ?? parsed.items ?? [];
        } catch {
          return [];
        }
      }
    }
    return [];
  }
}
