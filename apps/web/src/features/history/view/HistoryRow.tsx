import { memo } from 'react';
import { Link } from 'react-router';
import { Ban, BookmarkPlus, Check, EllipsisVertical, EyeOff, ExternalLink, Globe, Trash2 } from 'lucide-react';
import { clockTime, relativeTime } from '@memory-catch/client';
import type { HistoryEntry } from '@memory-catch/contract';
import { Favicon, IconButton, Marked, Menu, MenuItem, MenuSeparator } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import type { HistoryHandlers } from './useHistoryHandlers';

export interface HistoryRowProps {
  entry: HistoryEntry;
  handlers: HistoryHandlers;
  terms?: string[];
  time?: 'clock' | 'relative';
  /** The list around the rows (`selectableList`) shows every checkbox while something is selected. */
  selected?: boolean;
  onToggle?: (id: number, range: boolean) => void;
  /** Shows only pages of this site. */
  onSite?: (domain: string) => void;
}

/** One page from the browsing history: only its title and address are known. */
export const HistoryRow = memo(function HistoryRow({ entry, handlers, terms, time = 'relative', selected, onToggle, onSite }: HistoryRowProps) {
  const { t, locale } = useI18n();
  const title = entry.title || entry.url;
  return (
    <div className={cn('group @container relative flex items-center gap-3 rounded-md px-3 py-1.5 transition-colors', selected ? 'bg-mark-soft' : 'hover:bg-surface-2')}>
      {time === 'clock' && <time className="w-10 shrink-0 text-xs text-subtle tabular-nums">{clockTime(entry.lastVisitAt, locale)}</time>}
      <div className="relative flex h-4 w-4 shrink-0">
        <Favicon src={null} domain={entry.domain} size={16} className={cn(onToggle && 'group-hover:invisible group-data-selecting/list:invisible')} />
        {onToggle && (
          <input
            type="checkbox"
            aria-label={t('item.select', { title })}
            checked={Boolean(selected)}
            onChange={() => undefined}
            onClick={(e) => onToggle(entry.id, e.shiftKey)}
            className="absolute inset-0 m-auto h-4 w-4 cursor-pointer opacity-0 accent-[var(--mc-ink)] group-hover:opacity-100 group-data-selecting/list:opacity-100 focus-visible:opacity-100"
          />
        )}
      </div>
      <a
        href={entry.url}
        title={`${title}\n${entry.url}`}
        onClick={(e) => {
          // through the extension when it is there, so that the page opens next to this one
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          handlers.open([entry]);
        }}
        className="min-w-0 truncate text-sm decoration-mark-line decoration-2 underline-offset-[3px] hover:underline"
      >
        <Marked text={title} terms={terms} />
      </a>
      {onSite ? (
        <button type="button" onClick={() => onSite(entry.domain)} title={t('history.onlySite', { domain: entry.domain })} className="max-w-[14rem] shrink-0 truncate text-xs text-subtle hover:text-text hover:underline @max-md:max-w-[7rem]">
          {entry.domain}
        </button>
      ) : (
        <span className="max-w-[14rem] shrink-0 truncate text-xs text-subtle @max-md:max-w-[7rem]">{entry.domain}</span>
      )}
      <span className="ml-auto" />
      {entry.visitCount > 1 && <span className="shrink-0 text-xs text-subtle tabular-nums group-hover:hidden @max-md:hidden">{t('history.visits', { n: entry.visitCount })}</span>}
      {time === 'relative' && <time className="shrink-0 text-xs text-subtle group-hover:hidden">{relativeTime(entry.lastVisitAt, Date.now(), locale)}</time>}
      {entry.itemId !== null ? (
        <Link to={`/items/${entry.itemId}`} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success hover:underline">
          <Check size={13} />
          {t('history.saved')}
        </Link>
      ) : (
        <button type="button" onClick={() => handlers.save([entry.id])} className="hidden shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium text-muted group-focus-within:inline-flex group-hover:inline-flex hover:bg-surface-3 hover:text-text">
          <BookmarkPlus size={13} />
          {t('history.save')}
        </button>
      )}
      <div className="-my-1 hidden shrink-0 group-focus-within:flex group-hover:flex">
        <IconButton size="sm" label={t('item.open')} onClick={() => handlers.open([entry])}>
          <ExternalLink size={14} />
        </IconButton>
        <Menu
          label={t('common.more')}
          trigger={<EllipsisVertical size={14} />}
          triggerClassName="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-surface-3/70 hover:text-text"
        >
          {onSite && (
            <MenuItem icon={<Globe size={14} />} onSelect={() => onSite(entry.domain)}>
              {t('history.onlySite', { domain: entry.domain })}
            </MenuItem>
          )}
          <MenuItem icon={<Trash2 size={14} />} onSelect={() => handlers.forget([entry.id])}>
            {t('history.forget')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<EyeOff size={14} />} onSelect={() => void handlers.forgetSite(entry.domain, false)}>
            {t('history.forgetSite', { domain: entry.domain })}
          </MenuItem>
          <MenuItem icon={<Ban size={14} />} danger onSelect={() => void handlers.forgetSite(entry.domain, true)}>
            {t('history.neverSite', { domain: entry.domain })}
          </MenuItem>
        </Menu>
      </div>
    </div>
  );
});
