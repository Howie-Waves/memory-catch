import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Archive, ArchiveRestore, ExternalLink, Trash2 } from 'lucide-react';
import { relativeTime } from '@memory-catch/client';
import type { ItemSummary, SearchHit } from '@memory-catch/contract';
import { Badge, Favicon, IconButton } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';
import { Highlight, KindBadge, ProcessingBadge } from './ItemBits';

export interface ItemRowHandlers {
  onOpen?: (item: ItemSummary) => void;
  onArchive?: (item: ItemSummary, archived: boolean) => void;
  onDelete?: (item: ItemSummary) => void;
}

/** One saved page in a list: identity, why it matters (summary/snippet), tags, state and quick actions. */
export function ItemRow({
  item,
  hit,
  compact,
  extra,
  onOpen,
  onArchive,
  onDelete,
}: {
  item: ItemSummary;
  hit?: Pick<SearchHit, 'snippet' | 'highlights' | 'matchedBy'>;
  compact?: boolean;
  extra?: ReactNode;
} & ItemRowHandlers) {
  const { t, locale } = useI18n();
  const description = hit?.snippet ? <Highlight text={hit.snippet} ranges={hit.highlights} /> : item.summary;
  return (
    <div className={cn('group relative flex gap-3 rounded-md px-3 transition-colors hover:bg-surface-2', compact ? 'py-2' : 'py-2.5')}>
      <Favicon src={item.faviconUrl} domain={item.domain} size={compact ? 16 : 18} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <Link
            to={`/items/${item.id}`}
            className="min-w-0 flex-1 truncate font-medium text-text decoration-border-strong underline-offset-2 hover:underline"
            title={item.title}
          >
            {item.title}
          </Link>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="truncate">{item.domain}</span>
          <KindBadge kind={item.kind} />
          <span title={new Date(item.lastCapturedAt).toLocaleString(locale)}>{relativeTime(item.lastCapturedAt, Date.now(), locale)}</span>
          {item.captureCount > 1 && <span>{t('item.capturedTimes', { n: item.captureCount })}</span>}
          {item.status === 'archived' && <Badge tone="neutral">{t('library.filter.archived')}</Badge>}
          {hit?.matchedBy.map((m) => (
            <Badge key={m} tone={m === 'semantic' ? 'accent' : 'neutral'}>
              {t(m === 'semantic' ? 'search.semantic' : 'search.keyword')}
            </Badge>
          ))}
          <ProcessingBadge processing={item.processing} origin={item.origin} />
        </div>
        {!compact && description && <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted">{description}</p>}
        {!compact && item.tags.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {item.tags.slice(0, 5).map((tag) => (
              <Link key={tag} to={`/?tag=${encodeURIComponent(tag)}`} className="rounded-full bg-surface-3 px-2 py-px text-[11px] text-muted hover:text-text">
                #{tag}
              </Link>
            ))}
          </div>
        )}
        {extra}
      </div>
      <div className="flex shrink-0 items-start gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {onOpen && (
          <IconButton size="sm" label={t('item.open')} onClick={() => onOpen(item)}>
            <ExternalLink size={15} />
          </IconButton>
        )}
        {onArchive && (
          <IconButton
            size="sm"
            label={item.status === 'archived' ? t('item.unarchive') : t('item.archive')}
            onClick={() => onArchive(item, item.status !== 'archived')}
          >
            {item.status === 'archived' ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          </IconButton>
        )}
        {onDelete && (
          <IconButton size="sm" label={t('item.delete')} onClick={() => onDelete(item)} className="hover:text-danger">
            <Trash2 size={15} />
          </IconButton>
        )}
      </div>
    </div>
  );
}
