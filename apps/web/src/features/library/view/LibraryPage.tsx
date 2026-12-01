import { Inbox } from 'lucide-react';
import { toItemFilters, useItemsFeed, useLibraryFilters } from '../model/useLibrary';
import { useStats } from '../../system/model/useSystem';
import { Omnibox } from '../../search/view/Omnibox';
import { OnboardingCard } from '../../system/view/OnboardingCard';
import { ItemRow } from '../../item/view/ItemRow';
import { useItemRowHandlers } from '../../item/view/useItemRowHandlers';
import { Button, Card, EmptyState, Skeleton } from '../../../shared/ui';
import { useT } from '../../../shared/i18n';
import { FilterBar } from './FilterBar';
import { SessionTimeline } from './SessionTimeline';
import { StatsStrip } from './StatsStrip';

function FilteredList() {
  const t = useT();
  const { filters, clear } = useLibraryFilters();
  const feed = useItemsFeed(toItemFilters(filters));
  const handlers = useItemRowHandlers();
  if (feed.isLoading) return <Skeleton className="h-48" />;
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  if (!items.length) {
    return <EmptyState title={t('library.noMatches')} action={<Button onClick={clear}>{t('library.clearFilters')}</Button>} />;
  }
  return (
    <Card className="p-1.5">
      {items.map((item) => (
        <ItemRow key={item.id} item={item} {...handlers} />
      ))}
      {feed.hasNextPage && (
        <div className="flex justify-center p-2">
          <Button loading={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
            {t('library.loadMore')}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function LibraryPage() {
  const t = useT();
  const { active } = useLibraryFilters();
  const stats = useStats();
  const empty = stats.data?.items.total === 0;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-8">
      <Omnibox autoFocus />
      <OnboardingCard />
      <StatsStrip />
      {empty ? (
        <EmptyState icon={<Inbox size={40} strokeWidth={1.5} />} title={t('library.empty.title')} body={t('library.empty.body')} />
      ) : (
        <>
          <FilterBar />
          {active ? <FilteredList /> : <SessionTimeline />}
        </>
      )}
    </div>
  );
}
