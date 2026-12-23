import { Link } from 'react-router';
import { AppWindow, Clock, Eye, FolderInput, Hand, History as HistoryIcon, Link2, MessageCircle, MousePointerClick, PanelTop, SquareArrowOutUpRight } from 'lucide-react';
import type { Session, SessionSource } from '@memory-catch/contract';
import { relativeTime, sessionDisplayName } from '@memory-catch/client';
import { useSessionsFeed } from '../model/useLibrary';
import { ItemRow } from '../../item/view/ItemRow';
import type { ItemHandlers } from '../../item/view/useItemHandlers';
import { Button, Card, Skeleton } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';
import { MoreOnScroll } from './MoreOnScroll';

const SOURCE_ICONS: Record<SessionSource, typeof AppWindow> = {
  window: AppWindow,
  tab: PanelTop,
  idle: Clock,
  selection: Hand,
  agent: MessageCircle,
  context_menu: MousePointerClick,
  link: Link2,
  auto: Eye,
  history: HistoryIcon,
  import: FolderInput,
};

function SessionBlock({ session, handlers }: { session: Session; handlers: ItemHandlers }) {
  const { t, locale } = useI18n();
  const Icon = SOURCE_ICONS[session.source];
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center gap-3 px-4 pt-3 pb-1">
        <Icon size={16} className="shrink-0 text-subtle" aria-label={t(`session.source.${session.source}` as MessageKey)} />
        <div className="min-w-0 flex-1">
          <Link to={`/sessions/${session.id}`} className="block truncate font-semibold hover:underline">
            {sessionDisplayName(session, locale)}
          </Link>
          <p className="text-xs text-subtle">
            {relativeTime(session.createdAt, Date.now(), locale)} · {t('library.pages', { n: session.itemCount })} · {t(`session.source.${session.source}` as MessageKey)}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={<SquareArrowOutUpRight size={14} />}
          title={t('session.openAllHint')}
          onClick={() => handlers.open(session.preview, { groupTitle: session.name ?? undefined })}
        >
          {session.itemCount > session.preview.length ? t('session.openFirst', { n: session.preview.length }) : t('session.openAll')}
        </Button>
      </header>
      <div className="px-1 pb-1.5">
        {session.preview.map((item) => (
          <ItemRow key={item.id} item={item} compact handlers={handlers} />
        ))}
        {session.itemCount > session.preview.length && (
          <Link to={`/sessions/${session.id}`} className="block px-3 py-1.5 text-[13px] text-muted hover:text-text hover:underline">
            {t('library.showAll', { n: session.itemCount })}
          </Link>
        )}
      </div>
    </Card>
  );
}

/** Pages in the batches in which they were saved: a window, a day of reading, an import. */
export function SessionTimeline({ handlers }: { handlers: ItemHandlers }) {
  const feed = useSessionsFeed();
  if (feed.isLoading) return <Skeleton className="h-64" />;
  const sessions = feed.data?.pages.flatMap((page) => page.sessions) ?? [];
  return (
    <div className="flex flex-col gap-4">
      {sessions.filter((session) => session.itemCount > 0).map((session) => (
        <SessionBlock key={session.id} session={session} handlers={handlers} />
      ))}
      <MoreOnScroll feed={feed} />
    </div>
  );
}
