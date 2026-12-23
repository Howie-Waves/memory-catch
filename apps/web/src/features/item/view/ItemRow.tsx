import { memo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Archive, ArchiveRestore, ExternalLink, Trash2 } from 'lucide-react';
import { clockTime, kindLabel, readingMinutes, relativeTime } from '@memory-catch/client';
import type { ItemSummary, SearchHit } from '@memory-catch/contract';
import { Badge, Favicon, IconButton, Marked } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { Highlight, ProcessingBadge } from './ItemBits';
import type { ItemHandlers } from './useItemHandlers';

/** Where a page is shown in the app; with search words, so that they are marked there too. */
export const itemPath = (id: number, terms?: string[]) => `/items/${id}${terms?.length ? `?hl=${encodeURIComponent(terms.slice(0, 8).join(','))}` : ''}`;

export interface ItemRowProps {
  item: ItemSummary;
  handlers?: Pick<ItemHandlers, 'open'> & Partial<ItemHandlers>;
  hit?: Pick<SearchHit, 'snippet' | 'highlights'>;
  /** Search words to mark in the title. */
  terms?: string[];
  /** Under a heading with the day the time of day is enough. */
  time?: 'clock' | 'relative';
  /** Without summary and tags. */
  compact?: boolean;
  /** Placed before the page's icon (a number, say). */
  lead?: ReactNode;
  /** Something about the page in this place, under its details. */
  note?: ReactNode;
  /** The list around the rows (`selectableList`) shows every checkbox while something is selected. */
  selected?: boolean;
  onToggle?: (id: number, range: boolean) => void;
  /** Under the keyboard's cursor. */
  current?: boolean;
  /** A click on the row itself, next to its links and buttons. */
  onPick?: (id: number) => void;
}

/** One saved page in a list: what it is, why it matters, and what can be done with it. */
export const ItemRow = memo(function ItemRow({ item, handlers, hit, terms, time = 'relative', compact, lead, note, selected, onToggle, current, onPick }: ItemRowProps) {
  const { t, locale } = useI18n();
  const description = hit?.snippet ? <Highlight text={hit.snippet} ranges={hit.highlights} /> : item.summary;
  const archived = item.status === 'archived';
  const read = {
    dateTime: item.lastCapturedAt,
    title: new Date(item.lastCapturedAt).toLocaleString(locale),
    children: time === 'clock' ? clockTime(item.lastCapturedAt, locale) : relativeTime(item.lastCapturedAt, Date.now(), locale),
  };
  return (
    <div
      id={`row-${item.id}`}
      onClick={onPick && ((e) => !(e.target as HTMLElement).closest('a, button, input') && !window.getSelection()?.toString() && onPick(item.id))}
      className={cn(
        // rows out of sight cost nothing, so that lists can be thousands of rows long
        'group @container relative flex scroll-my-24 gap-3 rounded-md px-3 transition-colors [contain-intrinsic-size:auto_62px] [content-visibility:auto]',
        compact ? 'py-1.5' : 'py-2.5',
        selected ? 'bg-mark-soft' : 'hover:bg-surface-2',
        current && 'ring-1 ring-ink/50 ring-inset',
      )}
    >
      {lead}
      <div className="relative mt-[3px] flex h-[18px] w-[18px] shrink-0">
        <Favicon src={item.faviconUrl} domain={item.domain} size={18} className={cn(onToggle && 'group-hover:invisible group-data-selecting/list:invisible')} />
        {onToggle && (
          <input
            type="checkbox"
            aria-label={t('item.select', { title: item.title })}
            checked={Boolean(selected)}
            onChange={() => undefined}
            onClick={(e) => onToggle(item.id, e.shiftKey)}
            className="absolute inset-0 m-auto h-4 w-4 cursor-pointer opacity-0 accent-[var(--mc-ink)] group-hover:opacity-100 group-data-selecting/list:opacity-100 focus-visible:opacity-100"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <Link to={itemPath(item.id, terms)} title={item.title} className="block truncate text-[14.5px] font-medium text-text decoration-mark-line decoration-2 underline-offset-[3px] hover:underline">
          <Marked text={item.title} terms={terms} />
        </Link>
        {!compact && description && <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-muted">{description}</p>}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-subtle">
          <span className="max-w-[16rem] truncate">{item.domain}</span>
          {/* in a narrow list the title needs the whole line */}
          <time {...read} className="tabular-nums @md:hidden" />
          {item.kind && item.kind !== 'other' && <span>{kindLabel(item.kind, locale)}</span>}
          {item.wordCount > 200 && <span>{t('item.minutes', { n: readingMinutes(item.wordCount, item.lang) })}</span>}
          {!compact &&
            item.tags.slice(0, 4).map((tag) => (
              <Link key={tag} to={`/library?tag=${encodeURIComponent(tag)}`} className="hover:text-text hover:underline">
                #{tag}
              </Link>
            ))}
          {archived && <Badge>{t('item.archived')}</Badge>}
          <ProcessingBadge item={item} />
        </div>
        {note}
      </div>
      <time
        {...read}
        className={cn('mt-0.5 shrink-0 text-xs text-subtle tabular-nums @max-md:hidden', handlers && 'group-focus-within:invisible group-hover:invisible')}
      />
      {handlers && (
        <div className="absolute top-1.5 right-2 flex gap-0.5 rounded-md opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <IconButton size="sm" label={t('item.open')} onClick={() => handlers.open([item])}>
            <ExternalLink size={15} />
          </IconButton>
          {handlers.archive && (
            <IconButton size="sm" label={archived ? t('item.unarchive') : t('item.archive')} onClick={() => handlers.archive!([item.id], !archived)}>
              {archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            </IconButton>
          )}
          {handlers.remove && (
            <IconButton size="sm" label={t('item.delete')} onClick={() => void handlers.remove!([item.id])} className="hover:text-danger">
              <Trash2 size={15} />
            </IconButton>
          )}
        </div>
      )}
    </div>
  );
});
