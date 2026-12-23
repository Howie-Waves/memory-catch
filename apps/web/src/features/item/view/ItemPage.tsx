import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Archive, ArchiveRestore, ArrowLeft, ExternalLink, Trash2 } from 'lucide-react';
import type { ItemDetail } from '@memory-catch/contract';
import { kindLabel, readingMinutes, relativeTime } from '@memory-catch/client';
import { useItem } from '../model/useItem';
import { Badge, Button, EmptyState, Favicon, IconButton, Skeleton } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { useHotkeys } from '../../../shared/lib/hotkeys';
import { cn } from '../../../shared/lib/cn';
import { ProcessingBadge } from './ItemBits';
import { ItemSide } from './ItemSide';
import { Contents, ReaderText, useReaderBlocks } from './ReaderText';
import { ReaderSettings, useReaderPrefs } from './ReaderSettings';
import { useItemHandlers } from './useItemHandlers';

const NO_TERMS: string[] = [];

export function Summary({ item }: { item: Pick<ItemDetail, 'summary' | 'keyPoints'> }) {
  const { t } = useI18n();
  if (!item.summary) return null;
  return (
    <section className="border-l-[3px] border-mark-line pl-4">
      <h2 className="mb-1 text-xs font-semibold text-muted">{t('item.summary')}</h2>
      <p className="text-[15px] leading-relaxed">{item.summary}</p>
      {item.keyPoints.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted marker:text-subtle">
          {item.keyPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Reading a saved page: its text, with what is known about it at the side. */
export function ItemPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const { data: item, isLoading, error } = useItem(id);
  const handlers = useItemHandlers();
  const content = useReaderBlocks(item);
  const { prefs, setPrefs, textClass, widthClass } = useReaderPrefs();
  const [showAll, setShowAll] = useState(false);

  const hl = params.get('hl');
  const terms = useMemo(() => (hl ? hl.split(',').filter(Boolean) : NO_TERMS), [hl]);
  const clearTerms = useCallback(() => setParams({}, { replace: true, preventScrollReset: true }), [setParams]);
  const jump = useCallback((section: string) => {
    setShowAll(true);
    // the section may only be on the page after the rest of the text was drawn
    requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, []);

  const back = useCallback(() => (window.history.length > 1 ? navigate(-1) : navigate('/library')), [navigate]);
  useHotkeys({ escape: back, ...(item ? { o: () => handlers.open([item]), e: () => handlers.archive([item.id], item.status !== 'archived') } : {}) });

  if (isLoading) {
    return (
      <div className="mx-auto flex max-w-[680px] flex-col gap-4 px-6 py-16">
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="mt-6 h-80" />
      </div>
    );
  }
  if (error || !item) {
    return (
      <EmptyState
        title={t('item.notFound')}
        action={
          <Link to="/library" className="mc-link">
            {t('nav.library')}
          </Link>
        }
      />
    );
  }

  const { meta } = item;
  const archived = item.status === 'archived';
  const byline = meta.authors?.length ? `${meta.authors.slice(0, 4).join(', ')}${meta.authors.length > 4 ? ' …' : ''}` : meta.byline;
  const facts = [
    item.kind && item.kind !== 'other' ? kindLabel(item.kind, locale) : null,
    byline,
    meta.publishedAt ? t('item.published', { date: meta.publishedAt.slice(0, 10) }) : null,
    item.wordCount > 200 ? t('item.readingTime', { n: readingMinutes(item.wordCount, item.lang) }) : null,
    t('item.lastRead', { when: relativeTime(item.lastCapturedAt, Date.now(), locale) }),
    item.captureCount > 1 ? t('item.capturedTimes', { n: item.captureCount }) : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-30 flex h-12 items-center gap-1 border-b border-border bg-bg/90 px-4 backdrop-blur">
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={15} />} onClick={back}>
          {t('common.back')}
        </Button>
        <span className="ml-auto" />
        <ReaderSettings prefs={prefs} onChange={setPrefs} />
        <IconButton size="sm" label={archived ? t('item.unarchive') : t('item.archive')} onClick={() => handlers.archive([item.id], !archived)}>
          {archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
        </IconButton>
        <IconButton size="sm" label={t('item.delete')} look="danger" onClick={() => void handlers.remove([item.id]).then((gone) => gone && back())}>
          <Trash2 size={16} />
        </IconButton>
        <Button size="sm" variant="primary" icon={<ExternalLink size={14} />} className="ml-1.5" onClick={() => handlers.open([item])}>
          {t('item.open')}
        </Button>
      </div>

      <div className="mx-auto grid w-full max-w-[1180px] gap-x-12 gap-y-10 px-6 py-8 lg:grid-cols-[minmax(0,1fr)_264px]">
        <article className={cn('mx-auto flex w-full min-w-0 flex-col gap-6', widthClass)}>
          <header className="flex flex-col gap-2.5">
            <a href={item.url} target="_blank" rel="noreferrer" title={item.url} className="flex w-max max-w-full items-center gap-2 text-sm text-muted hover:text-text">
              <Favicon src={item.faviconUrl} domain={item.domain} size={18} />
              <span className="truncate">{meta.siteName ?? item.domain}</span>
            </a>
            <h1 className={cn('text-[28px] leading-snug font-semibold tracking-tight text-balance', prefs.font === 'serif' && 'font-serif')}>{item.title}</h1>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
              {facts.map((fact, i) => (
                <span key={i}>
                  {i > 0 && <span className="mr-2 text-border-strong">·</span>}
                  {fact}
                </span>
              ))}
              {archived && <Badge>{t('item.archived')}</Badge>}
              <ProcessingBadge item={item} />
            </p>
          </header>
          <Summary item={item} />
          <ReaderText item={item} content={content} terms={terms} onClearTerms={clearTerms} className={textClass} showAll={showAll} onShowAll={() => setShowAll(true)} />
        </article>

        <aside className="flex flex-col gap-6 lg:sticky lg:top-20 lg:self-start">
          {content.headings.length > 2 && (
            <div className="hidden lg:block">
              <Contents headings={content.headings} onJump={jump} />
            </div>
          )}
          <ItemSide item={item} />
        </aside>
      </div>
    </div>
  );
}
