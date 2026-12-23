import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BookmarkPlus, History as HistoryIcon, Search, Trash2 } from 'lucide-react';
import { dayLabel, groupByDay } from '@memory-catch/client';
import { useHistoryFeed } from '../model/useHistory';
import { MoreOnScroll } from '../../library/view/MoreOnScroll';
import { SelectionBar } from '../../library/view/SelectionBar';
import { useDebounced } from '../../search/model/useSearch';
import { useSettings } from '../../settings/model/useSettings';
import { Button, Chip, EmptyState, PageHeader, Skeleton } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { selectableList, useSelection } from '../../../shared/lib/useSelection';
import { useHotkeys } from '../../../shared/lib/hotkeys';
import { HistoryRow } from './HistoryRow';
import { useHistoryHandlers } from './useHistoryHandlers';

/** The browsing history Memory-Catch keeps: to find pages that were never saved, and to throw out what is nobody's business. */
export function HistoryPage() {
  const { t, locale } = useI18n();
  const [params, setParams] = useSearchParams();
  const domain = params.get('domain') ?? '';
  const [text, setText] = useState(params.get('q') ?? '');
  const q = useDebounced(text.trim());
  const feed = useHistoryFeed({ q, domain });
  const { data: settings } = useSettings();
  const handlers = useHistoryHandlers();
  const entries = useMemo(() => feed.data?.pages.flatMap((page) => page.entries) ?? [], [feed.data]);
  const days = useMemo(() => groupByDay(entries, (entry) => entry.lastVisitAt), [entries]);
  const { selected, toggle, clear } = useSelection(useMemo(() => entries.map((entry) => entry.id), [entries]));
  const terms = useMemo(() => q.split(/\s+/).filter(Boolean), [q]);
  const setDomain = useMemo(
    () => (next: string) => {
      const search = new URLSearchParams();
      if (next) search.set('domain', next);
      setParams(search, { replace: true });
    },
    [setParams],
  );
  useEffect(() => clear(), [q, domain, clear]);
  useHotkeys({ escape: clear });

  const total = feed.data?.pages[0]?.total ?? 0;
  const off = settings && !settings.capture.syncHistory;
  const chosen = [...selected];
  return (
    <div className="group/list mx-auto flex w-full max-w-4xl flex-col gap-5 px-6 py-8" {...selectableList(selected.size)}>
      <PageHeader title={t('nav.history')} note={total > 0 && t('history.note', { n: total.toLocaleString() })} />
      {off && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">
          {t('history.off')}{' '}
          <Link to="/settings/privacy" className="font-medium underline">
            {t('nav.settings')}
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-[240px] flex-1 items-center gap-2 rounded-md border border-border-strong/70 bg-surface px-3 focus-within:border-ink">
          <Search size={15} className="shrink-0 text-subtle" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('history.filter')}
            aria-label={t('history.filter')}
            className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-subtle focus:outline-none"
          />
        </label>
        {domain && (
          <Chip active onRemove={() => setDomain('')} removeLabel={t('library.clearFilters')}>
            {domain}
          </Chip>
        )}
      </div>
      {feed.isLoading && <Skeleton className="h-64" />}
      {feed.data && !entries.length && (
        <EmptyState icon={<HistoryIcon size={36} strokeWidth={1.5} />} title={total ? t('history.noMatches') : t('history.empty.title')} body={total ? undefined : t('history.empty.body')} />
      )}
      {days.map(({ day, entries: list }) => (
        <section key={day} aria-label={dayLabel(day, Date.now(), locale)}>
          <h2 className="sticky top-0 z-10 -mx-3 bg-bg/95 px-3 py-2 text-[13px] font-semibold backdrop-blur">{dayLabel(day, Date.now(), locale)}</h2>
          <div className="-mx-3">
            {list.map((entry) => (
              <HistoryRow key={entry.id} entry={entry} handlers={handlers} terms={terms} time="clock" selected={selected.has(entry.id)} onToggle={toggle} onSite={setDomain} />
            ))}
          </div>
        </section>
      ))}
      <MoreOnScroll feed={feed} />
      <SelectionBar count={chosen.length} onClear={clear}>
        <Button
          size="sm"
          variant="ghost"
          icon={<BookmarkPlus size={14} />}
          onClick={() => {
            handlers.save(entries.filter((entry) => selected.has(entry.id) && entry.itemId === null).map((entry) => entry.id));
            clear();
          }}
          disabled={!entries.some((entry) => selected.has(entry.id) && entry.itemId === null)}
        >
          {t('history.save')}
        </Button>
        <Button
          size="sm"
          variant="ghostDanger"
          icon={<Trash2 size={14} />}
          onClick={() => {
            handlers.forget(chosen);
            clear();
          }}
        >
          {t('history.forget')}
        </Button>
      </SelectionBar>
    </div>
  );
}
