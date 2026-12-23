import { Link, useParams } from 'react-router';
import { ArrowLeft, MessageCircle, Pencil, SquareArrowOutUpRight } from 'lucide-react';
import { dayLabel, dayOf } from '@memory-catch/client';
import { useRenameTopic, useTopic } from '../model/useTopics';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemHandlers } from '../../item/view/useItemHandlers';
import { Button, buttonClass, EmptyState, IconButton, PageHeader, Skeleton, useAsk, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { TopicTrend } from './TopicBits';

/** Everything saved about one topic. */
export function TopicPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { ask } = useAsk();
  const id = Number(useParams().id);
  const { data: topic, isLoading, error } = useTopic(id);
  const rename = useRenameTopic();
  const handlers = useItemHandlers();

  if (isLoading) return <Skeleton className="mx-auto mt-10 h-64 max-w-4xl" />;
  if (error || !topic) {
    return (
      <EmptyState
        title={t('topics.notFound')}
        action={
          <Link to="/topics" className="mc-link">
            {t('nav.topics')}
          </Link>
        }
      />
    );
  }
  const onRename = async () => {
    const name = await ask({ title: t('topics.renameTitle'), initial: topic.name, action: t('common.save'), maxLength: 60 });
    if (name && name !== topic.name) rename.mutate({ id: topic.id, name }, { onError: (e) => toast.error(e.message) });
  };
  const day = (iso: string) => dayLabel(dayOf(iso), Date.now(), locale);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-6 py-8">
      <Link to="/topics" className="inline-flex items-center gap-1.5 self-start text-[13px] text-muted hover:text-text">
        <ArrowLeft size={14} />
        {t('nav.topics')}
      </Link>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-1">
            {topic.name}
            <IconButton size="sm" label={t('common.rename')} onClick={() => void onRename()}>
              <Pencil size={14} />
            </IconButton>
          </span>
        }
        note={`${t('library.pages', { n: topic.itemCount })} · ${t('topics.span', { from: day(topic.firstAt), to: day(topic.lastAt) })}`}
        action={
          <>
            <Link to={`/chat?topic=${topic.id}`} className={buttonClass('primary')}>
              <MessageCircle size={15} />
              {t('topics.ask')}
            </Link>
            <Button icon={<SquareArrowOutUpRight size={15} />} title={t('session.openAllHint')} disabled={topic.items.length > 30} onClick={() => handlers.open(topic.items, { groupTitle: topic.name })}>
              {t('session.openAll')}
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-6">
        {topic.keywords.length > 0 && (
          <p className="max-w-lg text-[13px] text-muted">
            {t('topics.about')} {topic.keywords.slice(0, 8).join(' · ')}
          </p>
        )}
        <TopicTrend weekly={topic.weekly} height={44} className="w-64" />
      </div>
      <div className="-mx-3">
        {topic.items.map((item) => (
          <ItemRow key={item.id} item={item} handlers={handlers} />
        ))}
      </div>
    </div>
  );
}
