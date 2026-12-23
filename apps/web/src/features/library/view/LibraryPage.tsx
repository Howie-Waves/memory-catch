import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Archive, ArchiveRestore, Inbox, SquareArrowOutUpRight, Tag, Trash2 } from 'lucide-react';
import { dayLabel, groupByDay } from '@memory-catch/client';
import type { ItemSummary } from '@memory-catch/contract';
import { toItemFilters, useItemsFeed, useLibraryFilters, type LibraryFilters, type LibraryView } from '../model/useLibrary';
import { useStats } from '../../system/model/useSystem';
import { itemPath, ItemRow } from '../../item/view/ItemRow';
import { useItemHandlers, type ItemHandlers } from '../../item/view/useItemHandlers';
import { Button, EmptyState, PageHeader, Skeleton, Tabs } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { useHotkeys } from '../../../shared/lib/hotkeys';
import { selectableList, useSelection } from '../../../shared/lib/useSelection';
import { FilterBar } from './FilterBar';
import { MoreOnScroll } from './MoreOnScroll';
import { PeekPane } from './PeekPane';
import { SelectionBar } from './SelectionBar';
import { SessionTimeline } from './SessionTimeline';

/** The keyboard's place in the list: j and k move it, the page under it can be opened, picked or filed away. */
function useCursor(items: ItemSummary[]) {
  const [id, setId] = useState<number | null>(null);
  const at = items.findIndex((item) => item.id === id);
  const move = useCallback(
    (step: number) => {
      const next = items[at < 0 ? 0 : Math.min(items.length - 1, Math.max(0, at + step))];
      if (!next) return;
      setId(next.id);
      document.getElementById(`row-${next.id}`)?.scrollIntoView({ block: 'nearest' });
    },
    [items, at],
  );
  return { current: items[at], move, setId };
}

function Days({
  handlers,
  clear,
  filters,
  peek,
  onPeek,
}: {
  handlers: ItemHandlers;
  clear: () => void;
  filters: LibraryFilters;
  /** The page shown in the preview, if any. */
  peek: number | null;
  onPeek: (id: number | null) => void;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const query = useMemo(() => toItemFilters(filters), [filters]);
  const feed = useItemsFeed(query);
  const items = useMemo(() => feed.data?.pages.flatMap((page) => page.items) ?? [], [feed.data]);
  const days = useMemo(() => groupByDay(items, (item) => item.lastCapturedAt), [items]);
  const { selected, toggle, clear: clearSelection } = useSelection(useMemo(() => items.map((item) => item.id), [items]));
  const { current, move, setId } = useCursor(items);
  const chosen = [...selected];
  // shortcuts work on the selection, or on the page under the cursor
  const targets = chosen.length ? items.filter((item) => selected.has(item.id)) : current ? [current] : [];

  useEffect(() => clearSelection(), [query, clearSelection]);
  // the preview follows the cursor
  useEffect(() => {
    if (peek !== null && current && current.id !== peek) onPeek(current.id);
  }, [peek, current, onPeek]);
  const pick = useCallback(
    (id: number) => {
      setId(id);
      onPeek(id);
    },
    [setId, onPeek],
  );
  useHotkeys({
    j: () => move(1),
    arrowdown: () => move(1),
    k: () => move(-1),
    arrowup: () => move(-1),
    enter: () => current && navigate(itemPath(current.id)),
    space: () => (current ? onPeek(peek === null ? current.id : null) : move(1)),
    x: () => current && toggle(current.id),
    o: () => targets.length && handlers.open(targets),
    e: () => {
      if (!targets.length) return;
      if (!chosen.length) move(1);
      handlers.archive(targets.map((item) => item.id), !filters.archived);
      clearSelection();
    },
    escape: () => (peek !== null ? onPeek(null) : chosen.length ? clearSelection() : setId(null)),
  });

  if (feed.isLoading) return <Skeleton className="h-64" />;
  if (!items.length) return <EmptyState title={t('library.noMatches')} action={<Button onClick={clear}>{t('library.clearFilters')}</Button>} />;

  return (
    <>
      <div className="group/list flex flex-col gap-6" {...selectableList(selected.size)}>
        {days.map(({ day, entries }) => (
          <section key={day} aria-label={dayLabel(day, Date.now(), locale)}>
            <h2 className="sticky top-0 z-10 -mx-3 flex items-baseline gap-2 bg-bg/95 px-3 py-2 text-[13px] font-semibold backdrop-blur">
              {dayLabel(day, Date.now(), locale)}
              <span className="text-xs font-normal text-subtle tabular-nums">{entries.length}</span>
            </h2>
            <div className="-mx-3">
              {entries.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  handlers={handlers}
                  time="clock"
                  selected={selected.has(item.id)}
                  onToggle={toggle}
                  current={current?.id === item.id}
                  onPick={pick}
                />
              ))}
            </div>
          </section>
        ))}
        <MoreOnScroll feed={feed} />
      </div>
      <SelectionBar count={chosen.length} onClear={clearSelection}>
        <Button size="sm" variant="ghost" icon={<SquareArrowOutUpRight size={14} />} onClick={() => handlers.open(targets)}>
          {t('selection.open')}
        </Button>
        <Button size="sm" variant="ghost" icon={<Tag size={14} />} onClick={() => void handlers.addTags(chosen)}>
          {t('selection.tag')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={filters.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
          onClick={() => {
            handlers.archive(chosen, !filters.archived);
            clearSelection();
          }}
        >
          {filters.archived ? t('item.unarchive') : t('item.archive')}
        </Button>
        <Button size="sm" variant="ghostDanger" icon={<Trash2 size={14} />} onClick={() => void handlers.remove(chosen).then((gone) => gone && clearSelection())}>
          {t('item.delete')}
        </Button>
      </SelectionBar>
    </>
  );
}

/** Everything that was ever saved, by day or by batch. */
export function LibraryPage() {
  const { t } = useI18n();
  const { filters, setFilter, active, clear, view, setView } = useLibraryFilters();
  const stats = useStats();
  const handlers = useItemHandlers();
  const [peek, setPeek] = useState<number | null>(null);
  const empty = stats.data?.items.total === 0;
  return (
    <div className="flex min-h-full">
      <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-5 px-6 py-8">
        <PageHeader
          title={t('nav.library')}
          note={stats.data && !empty && t('library.pages', { n: (filters.archived ? stats.data.items.archived : stats.data.items.active).toLocaleString() })}
          action={
            !empty && (
              <Tabs<LibraryView>
                label={t('library.view')}
                value={view}
                onChange={setView}
                options={[
                  { value: 'days', label: t('library.view.days') },
                  { value: 'sessions', label: t('library.view.sessions') },
                ]}
              />
            )
          }
        />
        {empty ? (
          <EmptyState icon={<Inbox size={36} strokeWidth={1.5} />} title={t('library.empty.title')} body={t('library.empty.body')} />
        ) : (
          <>
            <FilterBar filters={filters} setFilter={setFilter} active={active} clear={clear} />
            {view === 'sessions' ? <SessionTimeline handlers={handlers} /> : <Days handlers={handlers} filters={filters} clear={clear} peek={peek} onPeek={setPeek} />}
          </>
        )}
      </div>
      {peek !== null && view === 'days' && <PeekPane id={peek} handlers={handlers} onClose={() => setPeek(null)} />}
    </div>
  );
}
