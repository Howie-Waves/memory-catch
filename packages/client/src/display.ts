import type { ItemKind, ItemOrigin, Processing, Session } from '@memory-catch/contract';

export type Locale = 'zh-CN' | 'en';

export const KIND_LABELS: Record<ItemKind, Record<Locale, string>> = {
  paper: { 'zh-CN': '论文', en: 'Paper' },
  article: { 'zh-CN': '文章', en: 'Article' },
  docs: { 'zh-CN': '文档', en: 'Docs' },
  repo: { 'zh-CN': '代码仓库', en: 'Repository' },
  video: { 'zh-CN': '视频', en: 'Video' },
  discussion: { 'zh-CN': '讨论', en: 'Discussion' },
  news: { 'zh-CN': '新闻', en: 'News' },
  product: { 'zh-CN': '产品', en: 'Product' },
  reference: { 'zh-CN': '参考资料', en: 'Reference' },
  other: { 'zh-CN': '其他', en: 'Other' },
};

export function kindLabel(kind: ItemKind | null | undefined, locale: Locale = 'zh-CN'): string {
  return kind ? KIND_LABELS[kind][locale] : locale === 'en' ? 'Unsorted' : '未分类';
}

export type OverallState = 'ready' | 'processing' | 'needs_model' | 'failed';

/** One status for an item's whole pipeline, for badges. */
export function overallState(processing: Processing, origin: ItemOrigin = 'manual'): OverallState {
  const states = [processing.extract, processing.enrich, processing.embed];
  // pages remembered while reading and imported bookmarks are not sent to the model by default: that is their normal state
  if (origin !== 'manual' && processing.enrich === 'skipped' && !states.some((s) => s === 'pending' || s === 'running' || s === 'failed')) return 'ready';
  if (states.some((s) => s === 'pending' || s === 'running')) return 'processing';
  if (states.includes('failed')) return 'failed';
  if (processing.enrich === 'skipped') return 'needs_model';
  return 'ready';
}

export function sessionDisplayName(session: Pick<Session, 'name' | 'createdAt' | 'itemCount'> & { source?: Session['source'] }, locale: Locale = 'zh-CN'): string {
  if (session.name) return session.name;
  const when = new Date(session.createdAt);
  if (session.source === 'auto') {
    const day = when.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    return locale === 'en' ? `Pages read on ${day} (${session.itemCount})` : `${day} 看过的 ${session.itemCount} 个页面`;
  }
  if (session.source === 'import') {
    const day = when.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    return locale === 'en' ? `Imported on ${day} (${session.itemCount})` : `${day} 导入的 ${session.itemCount} 个页面`;
  }
  const date = when.toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return locale === 'en' ? `${session.itemCount} tabs · ${date}` : `${date} 收纳的 ${session.itemCount} 个标签页`;
}

export type TextPart = { type: 'text'; text: string } | { type: 'citation'; id: number };

/** Splits assistant text into plain text and [#id] citation markers. */
export function splitCitations(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[#(\d+)\]/g)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ type: 'text', text: text.slice(last, index) });
    parts.push({ type: 'citation', id: Number(match[1]) });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

/** Midnights between two moments, in the user's time zone. */
function daysBetween(from: Date, to: Date): number {
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((midnight(to) - midnight(from)) / 86_400_000);
}

export function relativeTime(iso: string, now: number = Date.now(), locale: Locale = 'zh-CN'): string {
  const then = new Date(iso).getTime();
  const minutes = Math.round((now - then) / 60_000);
  const zh = locale === 'zh-CN';
  if (minutes < 1) return zh ? '刚刚' : 'just now';
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return zh ? `${hours} 小时前` : `${hours} h ago`;
  // "yesterday" is about the calendar, not about 24 hours
  const days = daysBetween(new Date(iso), new Date(now));
  if (days <= 1) return zh ? '昨天' : 'yesterday';
  if (days < 7) return zh ? `${days} 天前` : `${days} days ago`;
  return new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function domainInitial(domain: string): string {
  return (domain.replace(/^www\./, '')[0] ?? '?').toUpperCase();
}

// ---- days -----------------------------------------------------------------------------------

/** The user's local calendar day as YYYY-MM-DD. */
export function dayOf(time: string | number | Date): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "今天", "昨天", "星期三", then "11月20日 星期五", with the year when it is not this one. */
export function dayLabel(day: string, now: number = Date.now(), locale: Locale = 'zh-CN'): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y!, m! - 1, d!);
  const today = new Date(now);
  const age = daysBetween(date, today);
  if (age === 0) return locale === 'en' ? 'Today' : '今天';
  if (age === 1) return locale === 'en' ? 'Yesterday' : '昨天';
  const weekday = date.toLocaleDateString(locale, { weekday: 'long' });
  if (age > 1 && age < 7) return weekday;
  const rest = date.toLocaleDateString(locale, { ...(y === today.getFullYear() ? {} : { year: 'numeric' }), month: locale === 'en' ? 'short' : 'long', day: 'numeric' });
  return locale === 'en' ? `${weekday}, ${rest}` : `${rest} ${weekday}`;
}

/** Splits a list that is already in order of time into days. */
export function groupByDay<T>(list: T[], timeOf: (entry: T) => string): { day: string; entries: T[] }[] {
  const groups: { day: string; entries: T[] }[] = [];
  for (const entry of list) {
    const day = dayOf(timeOf(entry));
    const last = groups.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

export function clockTime(iso: string, locale: Locale = 'zh-CN'): string {
  return new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** How long reading takes; `words` counts Chinese characters and other words alike. */
export function readingMinutes(words: number, lang: string | null | undefined): number {
  return Math.max(1, Math.round(words / (lang?.startsWith('zh') ? 420 : 230)));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** Splits a text at the words to highlight. Longer words win ("稀疏注意力" before "注意力"). */
export function splitTerms(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const words = [...new Set(terms.map((term) => term.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!words.length || !text) return text ? [{ text, hit: false }] : [];
  const pattern = words
    .map((word) => {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+');
      // "rag" must not light up inside "storage"
      return /^[\p{Script=Latin}\p{N}]/u.test(word) ? `(?<![\\p{Script=Latin}\\p{N}])${escaped}` : escaped;
    })
    .join('|');
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(new RegExp(pattern, 'giu'))) {
    const before = parts.at(-1);
    if (match.index > last) parts.push({ text: text.slice(last, match.index), hit: false });
    // words next to each other ("重新" + "渲染") are marked in one stroke
    if (match.index === last && before?.hit) before.text += match[0];
    else parts.push({ text: match[0], hit: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}

// ---- links the user wants to import -----------------------------------------------------------

export interface ParsedLink {
  url: string;
  title: string;
  addedAt?: string;
  tags: string[];
}

const decodeEntities = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ' })[name] ?? '');

/** Folders every browser has: they say nothing about a page. */
const ROOT_FOLDERS = /^(bookmarks?( bar| menu)?|书签栏?|书签工具栏|书签菜单|收藏夹栏?|其他(书签|收藏夹)|other (bookmarks|favorites)|favorites( bar)?|mobile (bookmarks|favorites)|移动设备(书签|收藏夹)|personal toolbar folder)$/i;

/** Reads a bookmark file exported by a browser (the "Netscape" HTML format all of them use). */
export function parseBookmarksHtml(html: string): ParsedLink[] {
  const links: ParsedLink[] = [];
  const folders: string[] = [];
  let pendingFolder: string | null = null;
  for (const match of html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>|<dl[^>]*>|<\/dl>|<a\s([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const tag = match[0].slice(0, 4).toLowerCase();
    if (match[1] !== undefined) pendingFolder = decodeEntities(match[1].replace(/<[^>]+>/g, '')).trim();
    else if (tag.startsWith('<dl')) {
      folders.push(pendingFolder ?? '');
      pendingFolder = null;
    } else if (tag.startsWith('</dl') || tag === '</dl') folders.pop();
    else if (match[2] !== undefined) {
      const href = /href\s*=\s*"([^"]*)"/i.exec(match[2])?.[1];
      if (!href || !/^https?:/i.test(href)) continue;
      const added = Number(/add_date\s*=\s*"(\d+)"/i.exec(match[2])?.[1]);
      links.push({
        url: decodeEntities(href),
        title: decodeEntities((match[3] ?? '').replace(/<[^>]+>/g, '')).trim().slice(0, 1000),
        // seconds since 1970; some browsers write 0
        ...(added > 100_000_000 && added < 100_000_000_000 ? { addedAt: new Date(added * 1000).toISOString() } : {}),
        tags: [...new Set(folders.filter((name) => name && !ROOT_FOLDERS.test(name)).map((name) => name.slice(0, 40)))].slice(-3),
      });
    }
  }
  return links;
}

/** Reads links out of any text: one per line, "address | title" (OneTab), "title address" or Markdown links. */
export function parseLinkList(text: string): ParsedLink[] {
  const links: ParsedLink[] = [];
  for (const line of text.split(/\r?\n/)) {
    const markdown = [...line.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)];
    if (markdown.length) {
      for (const match of markdown) links.push({ url: match[2]!, title: match[1]!.trim(), tags: [] });
      continue;
    }
    const url = /https?:\/\/[^\s<>"'|，。]+/i.exec(line);
    if (!url) continue;
    const title = `${line.slice(0, url.index)} ${line.slice(url.index + url[0].length)}`
      .replace(/^[\s|*•\-–—，。、,：:]+|[\s|，,：:]+$/g, '')
      // the number of a list ("1. …"), but not a title that starts with one ("2024 年…", "3.5 …")
      .replace(/^\d{1,3}[.)、](?!\d)\s*/, '');
    links.push({ url: url[0], title: title.slice(0, 1000), tags: [] });
  }
  return links;
}
