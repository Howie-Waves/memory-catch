import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ExternalLink, Inbox, X } from 'lucide-react';
import { dayLabel, dayOf, groupByDay, relativeTime } from '@memory-catch/client';
import type { ResurfacedItem } from '@memory-catch/contract';
import { useActivity, useResurface, useSnooze } from '../model/useHome';
import { useItemsFeed } from '../../library/model/useLibrary';
import { useOnboarding, useStats } from '../../system/model/useSystem';
import { busiest, recentCount, useTopics } from '../../topics/model/useTopics';
import { TopicTrend } from '../../topics/view/TopicBits';
import { Omnibox, searchPath } from '../../search/view/Omnibox';
import { OnboardingCard } from '../../system/view/OnboardingCard';
import { itemPath, ItemRow } from '../../item/view/ItemRow';
import { useItemHandlers } from '../../item/view/useItemHandlers';
import { Bars, Card, EmptyState, Favicon, IconButton, SectionTitle, Skeleton } from '../../../shared/ui';
import { useI18n, type MessageKey } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

const EXAMPLES: MessageKey[] = ['home.example.1', 'home.example.2', 'home.example.3'];

function MoreLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-text">
      {children}
      <ArrowRight size={13} />
    </Link>
  );
}

/** The pages of the last day something was read: today, on most days. */
function LatestPages() {
  const { t, locale } = useI18n();
  const feed = useItemsFeed({}, { limit: 12 });
  const handlers = useItemHandlers();
  const [latest] = useMemo(() => groupByDay(feed.data?.pages[0]?.items ?? [], (item) => item.lastCapturedAt), [feed.data]);
  if (feed.isLoading) return <Skeleton className="h-64" />;
  if (!latest) return null;
  return (
    <section>
      <SectionTitle action={<MoreLink to="/library">{t('nav.library')}</MoreLink>}>{t('home.read', { day: dayLabel(latest.day, Date.now(), locale) })}</SectionTitle>
      <div className="-mx-3">
        {latest.entries.map((item) => (
          <ItemRow key={item.id} item={item} handlers={handlers} time="clock" />
        ))}
      </div>
    </section>
  );
}

function ResurfaceCard({ entry, onOpen, onLater }: { entry: ResurfacedItem; onOpen: () => void; onLater: () => void }) {
  const { t, locale } = useI18n();
  const { item, because } = entry;
  return (
    <Card className="group relative flex flex-col gap-1.5 p-4 transition-colors hover:border-border-strong">
      <p className="flex items-center gap-2 pr-14 text-xs text-subtle">
        <Favicon src={item.faviconUrl} domain={item.domain} size={14} />
        <span className="truncate">{item.domain}</span>
      </p>
      <h3 className="line-clamp-2 text-[15px] leading-snug font-medium">
        <Link to={itemPath(item.id)} className="after:absolute after:inset-0">
          {item.title}
        </Link>
      </h3>
      <p className="mt-auto pt-1 text-xs text-muted">
        {because ? t('home.because', { title: because.title }) : t('home.neverReopened', { when: relativeTime(item.lastCapturedAt, Date.now(), locale) })}
      </p>
      <div className="absolute top-2.5 right-2.5 z-10 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <IconButton size="sm" label={t('item.open')} onClick={onOpen}>
          <ExternalLink size={14} />
        </IconButton>
        <IconButton size="sm" label={t('home.later')} onClick={onLater}>
          <X size={14} />
        </IconButton>
      </div>
    </Card>
  );
}

function Resurface() {
  const { t } = useI18n();
  const { data } = useResurface();
  const snooze = useSnooze();
  const handlers = useItemHandlers();
  if (!data?.items.length) return null;
  return (
    <section>
      <SectionTitle>{t('home.resurface')}</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.items.map((entry) => (
          <ResurfaceCard key={entry.item.id} entry={entry} onOpen={() => handlers.open([entry.item])} onLater={() => snooze.mutate(entry.item.id)} />
        ))}
      </div>
    </section>
  );
}

function Activity() {
  const { t, locale } = useI18n();
  const { data: days } = useActivity(30);
  if (!days?.length) return null;
  const today = days.at(-1)!;
  const total = days.reduce((sum, day) => sum + day.read + day.saved, 0);
  if (!total) return null;
  const text = (read: number, saved: number) => (saved ? t('home.dayBoth', { read, saved }) : t('home.dayRead', { read }));
  return (
    <section>
      <SectionTitle>{t('home.activity')}</SectionTitle>
      <Bars
        label={t('home.activityLabel', { n: total })}
        height={64}
        bars={days.map((day) => ({ value: day.read + day.saved, text: text(day.read, day.saved), label: dayLabel(day.day, Date.now(), locale) }))}
      />
      <p className="mt-1.5 flex justify-between text-xs text-subtle">
        <span>{t('home.daysAgo')}</span>
        <span>{today.read + today.saved ? t('home.todayCount', { n: today.read + today.saved }) : t('home.todayNone')}</span>
      </p>
    </section>
  );
}

function BusyTopics() {
  const { t } = useI18n();
  const { data } = useTopics();
  const topics = busiest(data?.topics ?? [], 4);
  if (!topics.length) return null;
  return (
    <section>
      <SectionTitle action={<MoreLink to="/topics">{t('home.allTopics')}</MoreLink>}>{t('home.topics')}</SectionTitle>
      <ul className="-mx-2">
        {topics.map((topic) => (
          <li key={topic.id} className="group relative flex items-center gap-4 rounded-md px-2 py-2 hover:bg-surface-2">
            <div className="min-w-0 flex-1">
              <Link to={`/topics/${topic.id}`} className="block truncate text-sm font-medium after:absolute after:inset-0">
                {topic.name}
              </Link>
              <p className="text-xs text-subtle">{t('home.topicRecent', { n: recentCount(topic) })}</p>
            </div>
            <TopicTrend weekly={topic.weekly} height={24} className="z-10 w-20 shrink-0" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What Memory-Catch did for the user so far. */
function Numbers() {
  const { t, locale } = useI18n();
  const { data } = useStats();
  if (!data) return null;
  const number = (n: number) => n.toLocaleString(locale);
  const rows: [string, string, string][] = [
    [t('stats.items'), number(data.items.total), '/library'],
    [t('stats.history'), number(data.history), '/history'],
    [t('stats.closed'), number(data.tabsClosed), '/library?view=sessions'],
    [t('stats.opens'), number(data.opens), '/library'],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border pt-5">
      {rows.map(([label, value, to]) => (
        <Link key={label} to={to} className="group flex flex-col-reverse">
          <dt className="text-xs text-subtle group-hover:text-text">{label}</dt>
          <dd className="text-xl font-semibold">{value}</dd>
        </Link>
      ))}
    </dl>
  );
}

/** The start page: ask for anything, see what was read today and what deserves another look. */
export function HomePage() {
  const { t, locale } = useI18n();
  const stats = useStats();
  const onboarding = useOnboarding();
  const empty = stats.data?.items.total === 0;
  const today = new Date();
  return (
    <div className={cn('mx-auto grid w-full gap-x-14 gap-y-10 px-8 pt-12 pb-16', empty ? 'max-w-[760px]' : 'max-w-[1120px] lg:grid-cols-[minmax(0,1fr)_280px]')}>
      <div className="flex min-w-0 flex-col gap-10">
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-muted">
            <time dateTime={dayOf(today)}>{today.toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'long' })}</time>
          </p>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{t('home.title')}</h1>
          <Omnibox autoFocus />
          {!empty && (
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[13px]">
              <span className="text-subtle">{t('home.try')}</span>
              {EXAMPLES.map((key) => (
                <Link key={key} to={searchPath(t(key))} className="mc-link">
                  {t(key)}
                </Link>
              ))}
            </p>
          )}
        </div>
        <OnboardingCard />
        {empty && onboarding.visible ? null : empty ? (
          <EmptyState icon={<Inbox size={36} strokeWidth={1.5} />} title={t('library.empty.title')} body={t('library.empty.body')} />
        ) : (
          <>
            <LatestPages />
            <Resurface />
          </>
        )}
      </div>
      {!empty && (
        <aside className="flex min-w-0 flex-col gap-9 lg:pt-8">
          <Activity />
          <BusyTopics />
          <Numbers />
        </aside>
      )}
    </div>
  );
}
