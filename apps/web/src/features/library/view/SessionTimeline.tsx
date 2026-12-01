import { Link } from 'react-router';
import { AppWindow, ChevronRight, Clock, Eye, Hand, Link2, MessageCircle, MousePointerClick, PanelTop, SquareArrowOutUpRight } from 'lucide-react';
import type { Session, SessionSource } from '@memory-catch/contract';
import { relativeTime, sessionDisplayName } from '@memory-catch/client';
import { useSessionsFeed } from '../model/useLibrary';
import { useOpenItems } from '../../open/model/useOpenItems';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemRowHandlers } from '../../item/view/useItemRowHandlers';
import { Button, Skeleton, useToast } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';

const SOURCE_ICONS: Record<SessionSource, typeof AppWindow> = {
  window: AppWindow,
  tab: PanelTop,
  idle: Clock,
  selection: Hand,
  agent: MessageCircle,
  context_menu: MousePointerClick,
  link: Link2,
  auto: Eye,
};

function SessionBlock({ session }: { session: Session }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const handlers = useItemRowHandlers();
  const openItems = useOpenItems();
  const Icon = SOURCE_ICONS[session.source];
  const name = sessionDisplayName(session, locale);

  const openAll = async () => {
    try {
      const opened = await openItems(
        session.preview.map((i) => ({ id: i.id, url: i.url })),
        { groupTitle: session.name ?? undefined, newWindow: session.preview.length > 1 },
      );
      toast.success(t('chat.opened', { n: opened }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <section className="rounded-lg border border-border bg-surface shadow-card">
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Icon size={16} className="shrink-0 text-subtle" aria-label={t(`session.source.${session.source}` as MessageKey)} />
        <div className="min-w-0 flex-1">
          <Link to={`/sessions/${session.id}`} className="block truncate font-medium hover:underline">
            {name}
          </Link>
          <p className="text-xs text-muted">
            {relativeTime(session.createdAt, Date.now(), locale)} · {t('library.items', { n: session.itemCount })} · {t(`session.source.${session.source}` as MessageKey)}
          </p>
        </div>
        <Button size="sm" variant="ghost" icon={<SquareArrowOutUpRight size={14} />} onClick={openAll} title={t('session.openAllHint')}>
          {t('library.openAll')}
        </Button>
      </header>
      <div className="p-1.5">
        {session.preview.map((item) => (
          <ItemRow key={item.id} item={item} {...handlers} />
        ))}
        {session.itemCount > session.preview.length && (
          <Link to={`/sessions/${session.id}`} className="flex items-center gap-1 px-3 py-2 text-[13px] text-accent-text hover:underline">
            {t('library.items', { n: session.itemCount })} <ChevronRight size={14} />
          </Link>
        )}
      </div>
    </section>
  );
}

export function SessionTimeline() {
  const { t } = useI18n();
  const feed = useSessionsFeed();
  if (feed.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-40" />
        <Skeleton className="h-28" />
      </div>
    );
  }
  const sessions = feed.data?.pages.flatMap((page) => page.sessions).filter((s) => s.preview.length > 0) ?? [];
  return (
    <div className="space-y-4">
      {sessions.map((session) => (
        <SessionBlock key={session.id} session={session} />
      ))}
      {feed.hasNextPage && (
        <div className="flex justify-center">
          <Button loading={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
            {t('library.loadMore')}
          </Button>
        </div>
      )}
    </div>
  );
}
