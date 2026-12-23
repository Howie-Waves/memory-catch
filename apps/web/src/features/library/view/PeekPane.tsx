import { Link } from 'react-router';
import { Archive, ArchiveRestore, BookOpen, ExternalLink, X } from 'lucide-react';
import { relativeTime } from '@memory-catch/client';
import { useItem } from '../../item/model/useItem';
import { NoteEditor, TagEditor } from '../../item/view/ItemSide';
import { itemPath } from '../../item/view/ItemRow';
import { Summary } from '../../item/view/ItemPage';
import { useReaderBlocks } from '../../item/view/ReaderText';
import type { ItemHandlers } from '../../item/view/useItemHandlers';
import { Button, buttonClass, EmptyState, Favicon, IconButton, Markdown, Skeleton } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';

const PREVIEW_BLOCKS = 14;

/** A look at a page without leaving the list. */
export function PeekPane({ id, handlers, onClose }: { id: number; handlers: ItemHandlers; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { data: item, isLoading, error } = useItem(id);
  const { blocks } = useReaderBlocks(item);
  return (
    <aside aria-label={t('library.preview')} className="mc-scroll sticky top-0 hidden h-dvh w-[400px] shrink-0 overflow-y-auto border-l border-border bg-surface xl:block">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur">
        {item && (
          <>
            <Link to={itemPath(item.id)} className={buttonClass('primary', 'sm')}>
              <BookOpen size={14} />
              {t('library.read')}
            </Link>
            <Button size="sm" variant="ghost" icon={<ExternalLink size={14} />} onClick={() => handlers.open([item])}>
              {t('item.open')}
            </Button>
            <IconButton size="sm" label={item.status === 'archived' ? t('item.unarchive') : t('item.archive')} onClick={() => handlers.archive([item.id], item.status !== 'archived')}>
              {item.status === 'archived' ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            </IconButton>
          </>
        )}
        <IconButton size="sm" label={t('common.close')} onClick={onClose} className="ml-auto">
          <X size={16} />
        </IconButton>
      </div>
      {isLoading && <Skeleton className="m-5 h-64" />}
      {error && <EmptyState compact title={t('item.notFound')} />}
      {item && (
        <div className="flex flex-col gap-5 p-5">
          <header>
            <p className="flex items-center gap-2 text-[13px] text-muted">
              <Favicon src={item.faviconUrl} domain={item.domain} size={16} />
              <span className="truncate">{item.domain}</span>
              <span className="ml-auto shrink-0 text-xs text-subtle">{relativeTime(item.lastCapturedAt, Date.now(), locale)}</span>
            </p>
            <h2 className="mt-2 text-lg leading-snug font-semibold">{item.title}</h2>
          </header>
          <Summary item={item} />
          <TagEditor item={item} />
          <NoteEditor item={item} />
          {item.text ? (
            <div className="relative">
              <Markdown blocks={blocks.slice(0, PREVIEW_BLOCKS)} className="text-sm leading-relaxed text-muted" />
              {blocks.length > PREVIEW_BLOCKS && (
                <Link to={itemPath(item.id)} className="mc-link mt-3 inline-block text-[13px]">
                  {t('library.readOn')}
                </Link>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">{t('item.noText')}</p>
          )}
        </div>
      )}
    </aside>
  );
}
