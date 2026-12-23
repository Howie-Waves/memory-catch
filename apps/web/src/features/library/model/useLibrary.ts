import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ITEM_KINDS } from '@memory-catch/contract/constants';
import type { ItemFiltersInput, ItemKind, ItemOrigin } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export const PERIODS = { today: 0, week: 6, month: 29, quarter: 89 } as const;
export type Period = keyof typeof PERIODS;
export const ORIGINS = ['manual', 'auto', 'import'] as const satisfies readonly ItemOrigin[];
export type LibraryView = 'days' | 'sessions';

export interface LibraryFilters {
  kind?: ItemKind;
  tag?: string;
  domain?: string;
  origin?: ItemOrigin;
  when?: Period;
  archived: boolean;
}

const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined => allowed.find((entry) => entry === value);

/** Library filters live in the URL, so a view can be bookmarked and survives a reload. */
export function useLibraryFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo<LibraryFilters>(
    () => ({
      kind: oneOf(params.get('kind'), ITEM_KINDS),
      tag: params.get('tag') ?? undefined,
      domain: params.get('domain') ?? undefined,
      origin: oneOf(params.get('origin'), ORIGINS),
      when: oneOf(params.get('when'), Object.keys(PERIODS) as Period[]),
      archived: params.get('status') === 'archived',
    }),
    [params],
  );
  const view: LibraryView = params.get('view') === 'sessions' ? 'sessions' : 'days';

  const update = useCallback(
    (next: LibraryFilters, nextView: LibraryView) => {
      const search = new URLSearchParams();
      if (nextView === 'sessions') search.set('view', 'sessions');
      for (const key of ['kind', 'tag', 'domain', 'origin', 'when'] as const) if (next[key]) search.set(key, next[key]);
      if (next.archived) search.set('status', 'archived');
      setParams(search, { replace: true });
    },
    [setParams],
  );
  // batches have no filters of their own: filtering always shows single pages
  const setFilter = useCallback((patch: Partial<LibraryFilters>) => update({ ...filters, ...patch }, 'days'), [filters, update]);
  const setView = useCallback((next: LibraryView) => update(next === 'sessions' ? { archived: false } : filters, next), [filters, update]);
  const clear = useCallback(() => update({ archived: false }, 'days'), [update]);

  const active = Boolean(filters.kind || filters.tag || filters.domain || filters.origin || filters.when || filters.archived);
  return { filters, setFilter, active, clear, view, setView };
}

export function toItemFilters(filters: LibraryFilters, now = new Date()): ItemFiltersInput {
  const from = filters.when && new Date(now.getFullYear(), now.getMonth(), now.getDate() - PERIODS[filters.when]);
  return {
    kind: filters.kind ? [filters.kind] : undefined,
    tag: filters.tag ? [filters.tag] : undefined,
    domain: filters.domain,
    origin: filters.origin ? [filters.origin] : undefined,
    from: from?.toISOString(),
    status: filters.archived ? 'archived' : 'active',
  };
}

export function useFacets() {
  const api = useApi();
  return useQuery({ queryKey: qk.facets, queryFn: () => api.facets() });
}

/** Capture sessions, newest first, each with a preview of its items. */
export function useSessionsFeed(enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...qk.sessionsRoot, 'feed'],
    queryFn: ({ pageParam }) => api.listSessions({ cursor: pageParam, limit: 10, previewSize: 6 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

/** Saved pages, the most recently read first. */
export function useItemsFeed(filters: ItemFiltersInput, { enabled = true, limit = 40 }: { enabled?: boolean; limit?: number } = {}) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: qk.items({ ...filters, limit }),
    queryFn: ({ pageParam }) => api.listItems({ ...filters, cursor: pageParam, limit }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}
