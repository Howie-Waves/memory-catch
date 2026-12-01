import type { ItemKind, Processing, Session } from '@memory-catch/contract';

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
export function overallState(processing: Processing, origin: 'manual' | 'auto' = 'manual'): OverallState {
  const states = [processing.extract, processing.enrich, processing.embed];
  // pages remembered while reading are not sent to the model by default: that is their normal state
  if (origin === 'auto' && processing.enrich === 'skipped' && !states.some((s) => s === 'pending' || s === 'running' || s === 'failed')) return 'ready';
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

export function relativeTime(iso: string, now: number = Date.now(), locale: Locale = 'zh-CN'): string {
  const then = new Date(iso).getTime();
  const minutes = Math.round((now - then) / 60_000);
  const zh = locale === 'zh-CN';
  if (minutes < 1) return zh ? '刚刚' : 'just now';
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return zh ? `${hours} 小时前` : `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return zh ? '昨天' : 'yesterday';
  if (days < 7) return zh ? `${days} 天前` : `${days} days ago`;
  return new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function domainInitial(domain: string): string {
  return (domain.replace(/^www\./, '')[0] ?? '?').toUpperCase();
}
