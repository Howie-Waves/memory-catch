import { ItemKind, type AgentAction, type HistoryEntry, type ItemMeta, type ItemSummary, type OpenTab } from '@memory-catch/contract';
import { z } from 'zod';
import type { InsightsService } from '../insights/insights.service';
import type { TopicsService } from '../insights/topics.service';
import type { Repos } from '../repo';
import { parseDateBound } from '../repo/filters';
import { parseJson } from '../repo/rows';
import type { SearchService } from '../search/search.service';
import type { ItemsService } from '../services/items.service';
import type { SessionsService } from '../services/sessions.service';
import type { HistoryService } from '../services/history.service';
import { toIso } from '../util/clock';
import { newId } from '../util/ids';
import type { LlmToolSpec } from '../llm/types';

export interface ToolRuntime {
  repos: Repos;
  search: SearchService;
  items: ItemsService;
  sessions: SessionsService;
  /** Tabs open in the browser right now (only when the UI could read them through the extension). */
  openTabs: OpenTab[] | undefined;
  /** The browser history mirror (pages visited, also ones never saved). */
  history: HistoryService;
  topics: TopicsService;
  insights: InsightsService;
  proposeAction(action: AgentAction): void;
  /** Notes which saved pages the model has been shown: only those can be cited. */
  shown(ids: number[]): void;
}

export interface ToolOutput {
  content: unknown;
  summary: string;
  isError?: boolean;
}

export interface AgentTool<I = any> {
  name: string;
  description: string;
  schema: z.ZodType<I>;
  label(input: I): string;
  run(input: I, runtime: ToolRuntime): Promise<ToolOutput>;
}

const DateTime = z.string().max(64).describe('ISO 8601 date or date-time with offset, e.g. 2026-11-23T00:00:00+08:00');

const SAVED_BY: Partial<Record<ItemSummary['origin'], string>> = {
  auto: 'remembered automatically while the user read it',
  import: 'imported bookmark',
};

function compactItem(item: ItemSummary) {
  const savedBy = SAVED_BY[item.origin];
  return {
    id: item.id,
    ...(savedBy ? { savedBy } : {}),
    ...(item.status === 'archived' ? { archived: true } : {}),
    title: item.title,
    url: item.url,
    domain: item.domain,
    kind: item.kind,
    capturedAt: item.lastCapturedAt,
    summary: item.summary,
    tags: item.tags,
    ...(item.note ? { note: item.note } : {}),
  };
}

function compactVisit(entry: HistoryEntry) {
  return {
    historyId: entry.id,
    title: entry.title,
    url: entry.url,
    domain: entry.domain,
    lastVisitAt: entry.lastVisitAt,
    visits: entry.visitCount,
    ...(entry.itemId !== null ? { savedAsItem: entry.itemId } : {}),
  };
}

function define<I>(tool: AgentTool<I>): AgentTool<I> {
  return tool;
}

const searchMemories = define({
  name: 'search_memories',
  description:
    'Search the user\'s saved pages (hybrid keyword + semantic search over titles, summaries, tags, notes and full text). ' +
    'Chinese and English words for the same thing are matched with each other; still try another phrasing when the first try is weak. ' +
    'Returns items with an id to cite as [#id], and `unsavedPages`: matching pages from the browser history that were never saved.',
  schema: z.object({
    query: z.string().min(1).max(300).describe('Search terms or a short description of what the page is about'),
    kinds: z.array(ItemKind).max(10).optional().describe('Only these kinds of pages'),
    tags: z.array(z.string().max(40)).max(10).optional().describe('Only pages that have all of these tags'),
    domain: z.string().max(200).optional().describe('Only pages from this site, e.g. arxiv.org'),
    from: DateTime.optional().describe('Captured at or after this time'),
    to: DateTime.optional().describe('Captured at or before this time'),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  label: (input) => `搜索：${input.query}`,
  async run(input, rt) {
    const res = await rt.search.search({
      q: input.query,
      kind: input.kinds,
      tag: input.tags,
      domain: input.domain,
      from: input.from,
      to: input.to,
      limit: input.limit ?? 8,
    });
    // pages the user only visited: worth knowing when the library has little to offer
    const visits = res.hits.length < 3 || res.loose ? res.history.slice(0, 5).map(compactVisit) : [];
    const unsaved = visits.length ? { unsavedPages: visits, unsavedNote: 'No saved content: do not cite these; offer them with propose_open(historyIds).' } : {};
    if (!res.hits.length) {
      const total = rt.repos.items.countByStatus().total;
      return {
        content: {
          results: [],
          libraryTotal: total,
          ...unsaved,
          ...(total === 0 ? { note: 'The library is empty: nothing has been saved or remembered yet. Do not search again; try search_history instead.' } : {}),
        },
        summary: visits.length ? `收藏里没有，浏览历史里有 ${visits.length} 条` : total === 0 ? '资料库还是空的' : '没有找到',
      };
    }
    rt.shown(res.hits.map((hit) => hit.item.id));
    return {
      content: {
        results: res.hits.map((hit) => ({ ...compactItem(hit.item), snippet: hit.snippet })),
        ...(res.relaxed ? { note: 'Nothing matched the time, site or tag in the query; these match the other words only. Tell the user.' } : {}),
        ...(res.loose ? { caution: 'None of these contain the words; they are only close in meaning and may be unrelated.' } : {}),
        ...unsaved,
      },
      summary: `找到 ${res.hits.length} 条`,
    };
  },
});

const listMemories = define({
  name: 'list_memories',
  description:
    'Browse saved pages newest first, optionally filtered by capture time, kind, tag, domain or capture session. ' +
    'Use for questions like "what did I save yesterday?" where there is no topic to search for.',
  schema: z.object({
    from: DateTime.optional(),
    to: DateTime.optional(),
    kinds: z.array(ItemKind).max(10).optional(),
    tags: z.array(z.string().max(40)).max(10).optional(),
    domain: z.string().max(200).optional(),
    sessionId: z.number().int().optional().describe('Only pages from this capture session'),
    topicId: z.number().int().optional().describe('Only pages of this topic (ids from get_library_overview)'),
    limit: z.number().int().min(1).max(30).optional(),
  }),
  label: () => '按时间浏览收藏',
  async run(input, rt) {
    const res = rt.items.list({
      from: input.from,
      to: input.to,
      kind: input.kinds,
      tag: input.tags,
      domain: input.domain,
      sessionId: input.sessionId,
      topicId: input.topicId,
      status: 'all',
      limit: input.limit ?? 15,
    });
    rt.shown(res.items.map((item) => item.id));
    return { content: { items: res.items.map(compactItem), more: res.nextCursor !== null }, summary: `列出 ${res.items.length} 条` };
  },
});

const getMemory = define({
  name: 'get_memory',
  description:
    'Read one saved page in detail: summary, key points, metadata, note and an excerpt of its text. ' +
    'Pass `focus` to get the passages most relevant to a specific question about the page content.',
  schema: z.object({
    id: z.number().int().describe('Item id from a previous result'),
    focus: z.string().max(300).optional().describe('What you need to find inside the page'),
  }),
  label: (input) => `查看 [#${input.id}]`,
  async run(input, rt) {
    const row = rt.repos.items.getRow(input.id);
    if (!row) return { content: { error: `item ${input.id} does not exist` }, summary: '条目不存在', isError: true };
    const [item] = rt.items.summaries([input.id]);
    const meta = parseJson<ItemMeta>(row.meta, {});
    const passages = input.focus ? await rt.search.passages(input.id, input.focus) : [];
    rt.shown([input.id]);
    return {
      content: {
        ...compactItem(item!),
        captureCount: row.capture_count,
        keyPoints: parseJson<string[]>(row.key_points, []),
        meta: { authors: meta.authors, publishedAt: meta.publishedAt, siteName: meta.siteName, doi: meta.doi, description: meta.description },
        ...(passages.length ? { relevantPassages: passages } : { excerpt: row.text?.slice(0, 1500) ?? null }),
      },
      summary: item!.title,
    };
  },
});

const findRelated = define({
  name: 'find_related',
  description: 'Saved pages that are close in meaning to one saved page, best first. Use it for "anything else like this?" or to gather sources on the same subject.',
  schema: z.object({ id: z.number().int().describe('Item id from a previous result'), limit: z.number().int().min(1).max(12).optional() }),
  label: (input) => `找和 [#${input.id}] 相关的`,
  async run(input, rt) {
    if (!rt.repos.items.getSummaryRow(input.id)) return { content: { error: `item ${input.id} does not exist` }, summary: '条目不存在', isError: true };
    const { related } = rt.insights.related(input.id, { limit: input.limit ?? 6 });
    rt.shown(related.map(({ item }) => item.id));
    return { content: { results: related.map(({ item, score }) => ({ ...compactItem(item), closeness: score })) }, summary: related.length ? `找到 ${related.length} 条` : '没有相近的' };
  },
});

const listSessions = define({
  name: 'list_sessions',
  description: 'List capture sessions (batches of tabs the user caught together), newest first, with a few sample titles each.',
  schema: z.object({ from: DateTime.optional(), to: DateTime.optional(), limit: z.number().int().min(1).max(20).optional() }),
  label: () => '查看收纳批次',
  async run(input, rt) {
    const res = rt.sessions.list({ from: input.from, to: input.to, limit: input.limit ?? 8, previewSize: 5 });
    rt.shown(res.sessions.flatMap((s) => s.preview.map((p) => p.id)));
    return {
      content: {
        sessions: res.sessions.map((s) => ({
          id: s.id,
          name: s.name,
          createdAt: s.createdAt,
          itemCount: s.itemCount,
          sample: s.preview.map((p) => ({ id: p.id, title: p.title })),
        })),
      },
      summary: `${res.sessions.length} 个批次`,
    };
  },
});

const overview = define({
  name: 'get_library_overview',
  description: 'Overview of the whole library: counts per kind, topics found automatically, most used tags and sites, and recent capture sessions.',
  schema: z.object({}),
  label: () => '查看资料库概况',
  async run(_input, rt) {
    const facets = rt.items.facets();
    const counts = rt.repos.items.countByStatus();
    const recent = rt.sessions.list({ limit: 5, previewSize: 0 });
    return {
      content: {
        totals: counts,
        kinds: facets.kinds,
        topics: rt.topics.list().topics.slice(0, 20).map((t) => ({ id: t.id, name: t.name, pages: t.itemCount, lastAt: t.lastAt })),
        topTags: facets.tags.slice(0, 25),
        topDomains: facets.domains.slice(0, 12),
        recentSessions: recent.sessions.map((s) => ({ id: s.id, name: s.name, createdAt: s.createdAt, itemCount: s.itemCount })),
      },
      summary: `共 ${counts.active} 条收藏`,
    };
  },
});

const updateMemories = define({
  name: 'update_memories',
  description: 'Organise saved pages: add or remove tags, archive or unarchive, or set a note. Changes are applied immediately and are reversible.',
  schema: z.object({
    ids: z.array(z.number().int()).min(1).max(50),
    addTags: z.array(z.string().min(1).max(40)).max(10).optional(),
    removeTags: z.array(z.string().min(1).max(40)).max(10).optional(),
    archive: z.boolean().optional().describe('true = archive, false = move back to the active library'),
    note: z.string().max(2000).optional().describe('Added to the note of every listed item (what the user wrote before stays)'),
  }),
  label: (input) => `整理 ${input.ids.length} 条收藏`,
  async run(input, rt) {
    const existing = input.ids.filter((id) => rt.repos.items.getSummaryRow(id));
    if (!existing.length) return { content: { error: 'none of these ids exist' }, summary: '条目不存在', isError: true };
    if (input.addTags?.length) rt.items.bulk({ ids: existing, action: 'add_tags', tags: input.addTags });
    if (input.removeTags?.length) rt.items.bulk({ ids: existing, action: 'remove_tags', tags: input.removeTags });
    if (input.archive !== undefined) rt.items.bulk({ ids: existing, action: input.archive ? 'archive' : 'unarchive' });
    if (input.note?.trim()) {
      for (const item of rt.items.summaries(existing)) rt.items.patch(item.id, { note: item.note ? `${item.note}\n${input.note.trim()}` : input.note.trim() });
    }
    return { content: { updated: existing.length, missing: input.ids.filter((id) => !existing.includes(id)) }, summary: `已整理 ${existing.length} 条` };
  },
});

const searchHistory = define({
  name: 'search_history',
  description:
    "Search the user's browser history (page titles and links only, last 180 days): pages they visited but never saved, " +
    'or visited before Memory-Catch was installed. Use it when the library has nothing. Returns history ids for propose_open. ' +
    'One or two searches with the key words of the title (a name, a topic) are usually enough: stop as soon as you find matching pages.',
  schema: z.object({
    query: z.string().max(300).describe('Words from the page title or site; empty for the latest visits in the time range'),
    from: DateTime.optional().describe('Visited at or after this time'),
    to: DateTime.optional().describe('Visited at or before this time'),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  label: (input) => (input.query ? `搜索浏览历史：${input.query}` : '查看最近的浏览历史'),
  async run(input, rt) {
    const hits = rt.history.search(input.query, {
      from: parseDateBound(input.from, 'start'),
      to: parseDateBound(input.to, 'end'),
      limit: input.limit ?? 8,
    });
    if (!hits.length) {
      const synced = rt.history.count();
      return {
        content: {
          results: [],
          ...(synced === 0 ? { note: 'No browser history has been synced: the browser extension is probably not installed or not connected.' } : {}),
        },
        summary: synced === 0 ? '还没有同步到浏览历史' : '没有找到',
      };
    }
    return {
      content: {
        results: hits.map(compactVisit),
        note: 'History pages have no saved content; do not cite them with [#…]. Offer them with propose_open(historyIds).',
      },
      summary: `找到 ${hits.length} 条浏览记录`,
    };
  },
});

const proposeOpen = define({
  name: 'propose_open',
  description:
    'Offer to reopen pages in the browser: saved items by id, and/or browser-history pages by historyId. ' +
    'The UI shows an "open" button; nothing opens until the user confirms. Never claim the pages are already open.',
  schema: z.object({
    ids: z.array(z.number().int()).max(20).optional().describe('Saved item ids'),
    historyIds: z.array(z.number().int()).max(20).optional().describe('historyId values from search_history'),
    groupTitle: z.string().max(60).optional().describe('Name for the tab group when opening several pages'),
  }),
  label: (input) => `准备打开 ${(input.ids?.length ?? 0) + (input.historyIds?.length ?? 0)} 个页面`,
  async run(input, rt) {
    const ids = (input.ids ?? []).filter((id) => rt.repos.items.getSummaryRow(id));
    const pages = rt.repos.history.get(input.historyIds ?? []).map((row) => ({ url: row.url, title: row.title || row.url }));
    if (!ids.length && !pages.length) return { content: { error: 'none of these ids exist' }, summary: '条目不存在', isError: true };
    rt.proposeAction({ id: newId('act'), type: 'open_items', itemIds: ids, ...(pages.length ? { pages } : {}), groupTitle: input.groupTitle, state: 'proposed' });
    const count = ids.length + pages.length;
    return { content: { proposed: true, count, note: 'An open button is shown to the user; wait for confirmation.' }, summary: '等待用户确认' };
  },
});

const proposeCatch = define({
  name: 'propose_catch',
  description:
    'Offer to catch (save and close) tabs that are open in the browser right now, chosen from the tab list in <context>. ' +
    'The user reviews and confirms in the UI; never claim the tabs were closed.',
  schema: z.object({
    tabIds: z.array(z.number().int()).min(1).max(200).describe('tab ids from the <context> list'),
    sessionName: z.string().max(60).optional().describe('Short name for this batch'),
    closeAfter: z.boolean().optional().describe('Close the tabs after saving (default true)'),
  }),
  label: (input) => `挑选 ${input.tabIds.length} 个标签页`,
  async run(input, rt) {
    if (!rt.openTabs?.length) {
      return {
        content: { error: 'Open tabs are not available here. Ask the user to use the browser side panel with the extension installed.' },
        summary: '无法读取标签页',
        isError: true,
      };
    }
    const byId = new Map(rt.openTabs.map((tab) => [tab.tabId, tab]));
    const tabs = input.tabIds.flatMap((id) => {
      const tab = byId.get(id);
      return tab ? [{ tabId: tab.tabId, title: tab.title, url: tab.url }] : [];
    });
    if (!tabs.length) return { content: { error: 'tabIds are not in the open tab list' }, summary: '标签页不存在', isError: true };
    rt.proposeAction({
      id: newId('act'),
      type: 'catch_tabs',
      tabs,
      sessionName: input.sessionName,
      closeAfter: input.closeAfter ?? true,
      state: 'proposed',
    });
    return { content: { proposed: true, count: tabs.length }, summary: '等待用户确认' };
  },
});

export const AGENT_TOOLS: AgentTool[] = [
  searchMemories,
  searchHistory,
  listMemories,
  getMemory,
  findRelated,
  listSessions,
  overview,
  updateMemories,
  proposeOpen,
  proposeCatch,
];

/** JSON Schemas for the model, generated once from the zod schemas (stable order → prompt-cache friendly). */
export const AGENT_TOOL_SPECS: LlmToolSpec[] = AGENT_TOOLS.map((tool) => {
  const schema = z.toJSONSchema(tool.schema, { io: 'input' }) as Record<string, unknown>;
  delete schema.$schema;
  return { name: tool.name, description: tool.description, inputSchema: schema };
});

export function nowIso(ms: number): string {
  return toIso(ms);
}
