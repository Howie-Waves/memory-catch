import { Link } from 'react-router';
import { RefreshCw, Shapes } from 'lucide-react';
import { relativeTime } from '@memory-catch/client';
import type { Topic } from '@memory-catch/contract';
import { useRefreshTopics, useTopics } from '../model/useTopics';
import { Button, Card, EmptyState, Favicon, PageHeader, Skeleton, useToast } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { TopicTrend } from './TopicBits';

function TopicCard({ topic }: { topic: Topic }) {
  const { t, locale } = useI18n();
  return (
    <Card className="group relative flex flex-col gap-3 p-4 transition-colors hover:border-border-strong">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">
            <Link to={`/topics/${topic.id}`} className="after:absolute after:inset-0">
              {topic.name}
            </Link>
          </h2>
          <p className="text-xs text-subtle">
            {t('library.pages', { n: topic.itemCount })} · {t('topics.lastRead', { when: relativeTime(topic.lastAt, Date.now(), locale) })}
          </p>
        </div>
        <TopicTrend weekly={topic.weekly} className="z-10 w-28 shrink-0" />
      </div>
      <ul className="space-y-1">
        {topic.preview.slice(0, 3).map((item) => (
          <li key={item.id} className="flex items-center gap-2 text-[13px] text-muted">
            <Favicon src={item.faviconUrl} domain={item.domain} size={14} />
            <span className="truncate">{item.title}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What the user reads about, found by Memory-Catch itself. */
export function TopicsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { data, isLoading } = useTopics();
  const refresh = useRefreshTopics();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
      <PageHeader
        title={t('nav.topics')}
        note={data?.available && data.updatedAt && t('topics.updated', { when: relativeTime(data.updatedAt, Date.now(), locale) })}
        action={
          data?.available && (
            <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} loading={refresh.isPending} onClick={() => refresh.mutate(undefined, { onError: (e) => toast.error(e.message) })}>
              {t('topics.refresh')}
            </Button>
          )
        }
      />
      {isLoading && <Skeleton className="h-64" />}
      {data && data.topics.length === 0 && (
        <EmptyState icon={<Shapes size={36} strokeWidth={1.5} />} title={t('topics.empty.title')} body={data.available ? t('topics.empty.none') : t('topics.empty.body')} />
      )}
      {data && data.topics.length > 0 && (
        <>
          <div className="grid gap-3.5 md:grid-cols-2">
            {data.topics.map((topic) => (
              <TopicCard key={topic.id} topic={topic} />
            ))}
          </div>
          {data.unsorted > 0 && <p className="text-[13px] text-subtle">{t('topics.unsorted', { n: data.unsorted })}</p>}
        </>
      )}
    </div>
  );
}
