import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { HistoryEntry, SearchHit } from '@memory-catch/contract';
import { relativeTime } from '@memory-catch/client';
import { Favicon, Marked } from '../../../shared/ui';
import { useI18n } from '../../../shared/i18n';
import { cn } from '../../../shared/lib/cn';

export interface QuickEntry {
  id: string;
  icon: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  hint?: ReactNode;
  run: () => void;
}
export interface QuickGroup {
  label?: string;
  entries: QuickEntry[];
}

/** Moves through the entries with the arrow keys while the text field keeps the focus. */
export function useQuickKeys(groups: QuickGroup[], { first = false }: { first?: boolean } = {}) {
  const entries = groups.flatMap((group) => group.entries);
  const [picked, setPicked] = useState<string | null>(null);
  const found = entries.findIndex((entry) => entry.id === picked);
  const at = found >= 0 ? found : first && entries.length ? 0 : -1;
  const current = entries[at];
  useEffect(() => {
    if (current) document.getElementById(`quick-${current.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  /** True when the key was used up. */
  const onKey = (e: KeyboardEvent): boolean => {
    if (e.nativeEvent.isComposing || !entries.length) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setPicked(entries[at < 0 ? (step > 0 ? 0 : entries.length - 1) : (at + step + entries.length) % entries.length]!.id);
      return true;
    }
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && current) {
      e.preventDefault();
      current.run();
      return true;
    }
    return false;
  };
  return { current: current?.id ?? null, setCurrent: setPicked, onKey };
}

export function QuickList({ id, groups, current, onHover, className }: { id: string; groups: QuickGroup[]; current: string | null; onHover: (id: string) => void; className?: string }) {
  return (
    <div id={id} role="listbox" className={cn('mc-scroll overflow-y-auto p-1.5', className)}>
      {groups
        .filter((group) => group.entries.length)
        .map((group, g) => (
          <div key={group.label ?? g} role="group" aria-label={group.label} className={cn(g > 0 && 'mt-1.5')}>
            {group.label && <p className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-subtle">{group.label}</p>}
            {group.entries.map((entry) => (
              <div
                key={entry.id}
                id={`quick-${entry.id}`}
                role="option"
                aria-selected={current === entry.id}
                onPointerMove={() => current !== entry.id && onHover(entry.id)}
                // before the text field loses the focus and the list closes
                onPointerDown={(e) => e.preventDefault()}
                onClick={entry.run}
                className={cn('flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm', current === entry.id && 'bg-surface-2')}
              >
                <span className="flex w-4 shrink-0 justify-center text-muted">{entry.icon}</span>
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                {entry.detail && <span className="max-w-[40%] shrink-0 truncate text-xs text-subtle">{entry.detail}</span>}
                {entry.hint && <span className="shrink-0">{entry.hint}</span>}
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

/** Search results as entries of a quick list. */
export function useFoundGroups(found: { hits: SearchHit[]; history: HistoryEntry[]; terms: string[] }, open: { item: (id: number, terms: string[]) => void; history: (entry: HistoryEntry) => void }): QuickGroup[] {
  const { t, locale } = useI18n();
  return [
    {
      label: t('quick.pages'),
      entries: found.hits.map(({ item }) => ({
        id: `item-${item.id}`,
        icon: <Favicon src={item.faviconUrl} domain={item.domain} size={16} />,
        title: <Marked text={item.title} terms={found.terms} />,
        detail: `${item.domain} · ${relativeTime(item.lastCapturedAt, Date.now(), locale)}`,
        run: () => open.item(item.id, found.terms),
      })),
    },
    {
      label: t('quick.history'),
      entries: found.history.map((entry) => ({
        id: `history-${entry.id}`,
        icon: <Favicon src={null} domain={entry.domain} size={16} />,
        title: <Marked text={entry.title || entry.url} terms={found.terms} />,
        detail: `${entry.domain} · ${relativeTime(entry.lastVisitAt, Date.now(), locale)}`,
        run: () => open.history(entry),
      })),
    },
  ];
}
