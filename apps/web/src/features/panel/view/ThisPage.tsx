import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Ban, BookmarkPlus, Check, Eye, MessageCircle, PlugZap, Pause } from 'lucide-react';
import type { PageWatchState } from '@memory-catch/contract';
import { relativeTime } from '@memory-catch/client';
import { useThisPage } from '../model/useThisPage';
import { useCatchTabs } from '../../capture/model/useOpenTabs';
import { NoteEditor, SideSection, TagEditor } from '../../item/view/ItemSide';
import { ItemRow } from '../../item/view/ItemRow';
import { Summary } from '../../item/view/ItemPage';
import { useItem } from '../../item/model/useItem';
import { useItemHandlers } from '../../item/view/useItemHandlers';
import { useRecording } from '../../system/model/useSystem';
import { useBridge } from '../../../shared/bridge/BridgeProvider';
import { Button, buttonClass, EmptyState, Favicon, Skeleton, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

const ICONS: Record<PageWatchState, ReactNode> = {
  remembered: <Check size={15} />,
  reading: <Eye size={15} />,
  excluded: <Ban size={15} />,
  off: <Pause size={15} />,
  unsupported: <Ban size={15} />,
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** What is known about the page next to the side panel, and what else was saved about it. */
export function ThisPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { available, checked } = useBridge();
  const { tab, state, secondsLeft, loading, context } = useThisPage();
  const known = context?.item ?? null;
  const { data: item } = useItem(known?.id ?? NaN);
  const catchTabs = useCatchTabs();
  const handlers = useItemHandlers();
  const recording = useRecording();

  if (checked && !available) return <EmptyState compact icon={<PlugZap size={30} strokeWidth={1.5} />} title={t('extension.missing')} />;
  if (loading || !checked) return <Skeleton className="m-3 h-40" />;
  if (!tab || state === 'unsupported') return <EmptyState compact title={t('panel.noPage')} body={t('panel.noPageHint')} />;

  const save = () =>
    catchTabs.mutate(
      { tabIds: [tab.tabId], close: false, source: 'tab' },
      { onSuccess: (result) => toast.success(result.queued ? t('capture.queued') : t('panel.savedToast')), onError: (e) => toast.error(e.message) },
    );
  // saved earlier counts as remembered, whatever the extension is doing with this visit
  const shown: PageWatchState = known ? 'remembered' : (state ?? 'reading');
  const line: Record<PageWatchState, string> = {
    remembered: known ? t('panel.saved', { when: relativeTime(known.lastCapturedAt, Date.now(), locale) }) : t('panel.state.remembered'),
    reading: secondsLeft === null ? t('panel.state.watching') : t('panel.state.reading', { n: Math.ceil(secondsLeft) }),
    excluded: t('panel.state.excluded'),
    off: t(recording.state === 'paused' ? 'panel.state.paused' : 'panel.state.off'),
    unsupported: '',
  };

  return (
    <div className="flex flex-col gap-5 p-4">
      <header className="flex flex-col gap-2">
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <Favicon src={tab.favIconUrl} domain={hostOf(tab.url)} size={16} />
          <span className="truncate">{hostOf(tab.url)}</span>
        </p>
        <h1 className="line-clamp-3 text-[17px] leading-snug font-semibold">{known?.title ?? tab.title}</h1>
        <p role="status" className={cn('flex items-center gap-2 text-[13px]', shown === 'remembered' ? 'text-success' : 'text-muted')}>
          {ICONS[shown]}
          {line[shown]}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {known ? (
          <>
            <Link to={`/chat?item=${known.id}`} className={buttonClass('primary')}>
              <MessageCircle size={15} />
              {t('item.askAbout')}
            </Link>
            <Link to={`/items/${known.id}`} className={buttonClass()}>
              {t('panel.openSaved')}
            </Link>
          </>
        ) : (
          <Button variant="primary" icon={<BookmarkPlus size={15} />} loading={catchTabs.isPending} onClick={save}>
            {t('panel.saveNow')}
          </Button>
        )}
      </div>

      {item && item.id === known?.id && (
        <>
          <Summary item={item} />
          <SideSection title={t('item.tags')}>
            <TagEditor item={item} />
          </SideSection>
          <SideSection title={t('item.note')}>
            <NoteEditor item={item} />
          </SideSection>
        </>
      )}

      {context && context.related.length > 0 && (
        <SideSection title={t('panel.related')}>
          <div className="-mx-3">
            {context.related.map(({ item: other }) => (
              <ItemRow key={other.id} item={other} compact handlers={{ open: handlers.open }} />
            ))}
          </div>
        </SideSection>
      )}
      {context && !context.related.length && !known && <p className="text-[13px] text-subtle">{t('panel.nothingRelated')}</p>}
    </div>
  );
}
