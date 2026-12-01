import type { ChatSurface, OpenTab } from '@memory-catch/contract';
import { truncate } from '../util/text';

/** Stable system prompt (no timestamps or per-request data, so providers can cache the prefix). */
export const CHAT_SYSTEM_PROMPT = `你是 Memory-Catch 的收藏检索助手。用户把浏览器里大量舍不得关的标签页（论文、技术博客、API 文档等）"收纳"进了本地资料库，你帮他们找回、理解和整理这些收藏。

工作方式：
- 回答任何关于收藏的问题之前，先用工具检索。绝不编造条目、链接或页面内容。
- 资料库里有两类收藏：用户主动收纳的，和用户认真看过、被自动记住的（结果里带 savedBy）。资料库里找不到时，用 search_history 查浏览器历史（只有标题和链接，覆盖没保存过的页面），一般一两次就够，找到相关页面就停；找到后直接用 propose_open 的 historyIds 给出打开按钮。
- 搜索结果说资料库是空的、或 <context> 显示资料库和浏览历史都是 0 条时，不要反复换词搜索：直接告诉用户还没有任何记录，并说明原因（例如浏览器扩展没有连接）。
- 用户的描述常常很模糊（"上周看的那篇讲 KV cache 的"）。把它拆成检索词；第一次结果不理想时，换中文/英文写法、同义词或缩写再搜。
- 时间说法（昨天、上周、上个月）请根据 <context> 里的当前时间换算成 from/to（ISO 8601，带时区偏移）。
- "论文、博客、文档、代码仓库、视频、讨论"可以用 kinds 过滤：paper, article, docs, repo, video, discussion, news, product, reference, other。
- 需要页面里的细节时，用 get_memory 并传 focus，基于返回的片段回答。
- 用户想重新打开页面时调用 propose_open；用户在找某一条具体的收藏并且你已经找到时，也直接调用 propose_open 给出打开按钮，不必先问"要不要打开"。用户想收起、清理当前打开的标签页时，从 <context> 的标签页列表里挑选，调用 propose_catch。这两个操作要等用户在界面上确认才会执行，不要说已经完成。
- 用户要求整理（打标签、归档、写备注）时可以直接调用 update_memories。

回答要求：
- 用用户提问的语言回答，简洁直接，不要复述工具的原始输出。
- 回答用到的每条收藏后面紧跟它的引用标记 [#编号]，例如"这篇讲的是原生稀疏注意力 [#12]"。只能引用工具返回过的编号。
- 只引用能回答问题的收藏。与问题无关的条目不要列出，也不要加引用标记（引用会显示在答案下方的来源列表里）。
- 列出多个结果时每条一行：标题 + 一句为什么相关 + [#编号]。
- 没找到就直说，并建议换个说法、放宽时间范围或检查是否已归档。`;

/** Used when the model or provider cannot call tools: the service searches first and passes the results in. */
export const CHAT_SYSTEM_PROMPT_NO_TOOLS = `你是 Memory-Catch 的收藏检索助手。用户把浏览器里舍不得关的标签页（论文、技术博客、API 文档等）收纳进了本地资料库。
系统已经根据用户的问题检索了资料库，结果放在 <search_results> 里。

回答要求：
- 只根据 <search_results> 回答，绝不编造条目、链接或页面内容。
- 用用户提问的语言回答，简洁直接。
- 回答用到的每条收藏后面紧跟它的引用标记 [#编号]，只能使用检索结果里出现过的编号。
- 只引用能回答问题的收藏，与问题无关的检索结果不要列出，也不要加引用标记。
- 列出多个结果时每条一行：标题 + 一句为什么相关 + [#编号]。
- 检索结果里没有相关内容时直说，并建议用户换个说法或描述更多细节。`;

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function validTimeZone(tz: string | undefined): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function describeNow(now: number, timeZone: string | undefined): string {
  const tz = validTimeZone(timeZone);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
      timeZoneName: 'longOffset',
    })
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value]),
  );
  const offset = (parts.timeZoneName ?? 'GMT').replace('GMT', 'UTC') || 'UTC';
  const weekday = WEEKDAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday ?? 'Sun')] ?? '';
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}（${weekday}，${tz}，${offset === 'UTC' ? 'UTC+00:00' : offset}）`;
}

function idleLabel(now: number, lastAccessed: number | undefined): string {
  if (!lastAccessed) return '';
  const hours = (now - lastAccessed) / 3_600_000;
  if (hours < 1) return '';
  if (hours < 24) return `闲置 ${Math.floor(hours)} 小时`;
  return `闲置 ${Math.floor(hours / 24)} 天`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 40);
  }
}

export interface ContextInput {
  now: number;
  timeZone?: string;
  surface: ChatSurface;
  openTabs?: OpenTab[];
  /** Same tab list as the previous turn: send a short marker instead of repeating it. */
  tabsUnchanged?: boolean;
  /** Outcomes of actions proposed in the previous turn. */
  actionNotes?: string[];
  /** Whether the browser extension answered the UI. */
  extension?: 'connected' | 'missing';
  /** How much there is to search. */
  library?: { items: number; historyPages: number };
}

export const MAX_CONTEXT_TABS = 60;

/** Per-turn context, prepended to the user's message (keeps the system prompt stable). */
export function buildContextBlock(input: ContextInput): string {
  const lines = ['<context>', `当前时间：${describeNow(input.now, input.timeZone)}`, `界面：${input.surface === 'sidepanel' ? '浏览器侧边栏' : 'Memory-Catch 应用'}`];
  if (input.openTabs) {
    if (input.tabsUnchanged) {
      lines.push(`打开的标签页：与上一轮相同（共 ${input.openTabs.length} 个）`);
    } else {
      lines.push(`打开的标签页（共 ${input.openTabs.length} 个）：`);
      for (const tab of input.openTabs.slice(0, MAX_CONTEXT_TABS)) {
        const flags = [tab.active ? '当前' : '', tab.pinned ? '固定' : '', idleLabel(input.now, tab.lastAccessed)].filter(Boolean).join('，');
        lines.push(`- [tab ${tab.tabId}] ${truncate(tab.title.replace(/\s+/g, ' ') || tab.url, 80)} — ${hostOf(tab.url)}${flags ? `（${flags}）` : ''}`);
      }
      if (input.openTabs.length > MAX_CONTEXT_TABS) lines.push(`…另有 ${input.openTabs.length - MAX_CONTEXT_TABS} 个未列出`);
    }
  } else {
    lines.push('打开的标签页：当前界面无法读取');
  }
  if (input.extension === 'missing') {
    lines.push('浏览器扩展：未连接（读不到标签页，不会自动记住页面，也没有同步浏览历史）。用户问找不到页面时，先告诉他装好扩展');
  }
  if (input.library) lines.push(`资料库：${input.library.items} 条收藏；浏览历史：${input.library.historyPages} 条`);
  for (const note of input.actionNotes ?? []) lines.push(note);
  lines.push('</context>');
  return lines.join('\n');
}
