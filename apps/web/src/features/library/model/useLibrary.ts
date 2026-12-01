import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ITEM_KINDS, type ItemFiltersInput, type ItemKind, type ItemSummary } from '@memory-catch/contract';
import { useApi } from '../../../shared/api/client';
import { patchItemEverywhere, removeItemEverywhere } from '../../../shared/api/cache';
import { qk } from '../../../shared/api/queryKeys';

export interface LibraryFilters {
  kind?: ItemKind;
  tag?: string;
  domain?: string;
  archived: boolean;
}

/** Library filters live in the URL so views are shareable and survive reloads. */
export function useLibraryFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo<LibraryFilters>(() => {
    const kind = params.get('kind');
    return {
      kind: kind && (ITEM_KINDS as readonly string[]).includes(kind) ? (kind as ItemKind) : undefined,
      tag: params.get('tag') ?? undefined,
      domain: params.get('domain') ?? undefined,
      archived: params.get('status') === 'archived',
    };
  }, [params]);

  const setFilter = useCallback(
    (patch: Partial<LibraryFilters>) => {
      const next = { ...filters, ...patch };
      const search = new URLSearchParams();
      if (next.kind) search.set('kind', next.kind);
      if (next.tag) search.set('tag', next.tag);
      if (next.domain) search.set('domain', next.domain);
      if (next.archived) search.set('status', 'archived');
      setParams(search, { replace: true });
    },
    [filters, setParams],
  );

  const active = Boolean(filters.kind || filters.tag || filters.domain || filters.archived);
  const clear = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams]);
  return { filters, setFilter, active, clear };
}

export function toItemFilters(filters: LibraryFilters): ItemFiltersInput {
  return {
    kind: filters.kind ? [filters.kind] : undefined,
    tag: filters.tag ? [filters.tag] : undefined,
    domain: filters.domain,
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
    queryFn: ({ pageParam }) => api.listSessions({ cursor: pageParam, limit: 8, previewSize: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

/** Flat item list for filtered views. */
export function useItemsFeed(filters: ItemFiltersInput, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: qk.items(filters),
    queryFn: ({ pageParam }) => api.listItems({ ...filters, cursor: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

/** Archive / delete / reprocess with optimistic cache updates. */
export function useItemActions() {
  const api = useApi();
  const client = useQueryClient();
  const refreshCounts = () => {
    void client.invalidateQueries({ queryKey: qk.stats });
    void client.invalidateQueries({ queryKey: qk.facets });
  };

  const setArchived = useMutation({
    mutationFn: ({ item, archived }: { item: ItemSummary; archived: boolean }) =>
      api.patchItem(item.id, { status: archived ? 'archived' : 'active' }),
    onSuccess: (detail) => {
      patchItemEverywhere(client, detail);
      void client.invalidateQueries({ queryKey: qk.itemsRoot });
      refreshCounts();
    },
  });
  const remove = useMutation({
    mutationFn: (item: ItemSummary) => api.deleteItem(item.id),
    onSuccess: (_res, item) => {
      removeItemEverywhere(client, item.id);
      refreshCounts();
    },
  });
  const reprocess = useMutation({
    mutationFn: (item: ItemSummary) => api.reprocessItem(item.id),
    onSuccess: (summary) => patchItemEverywhere(client, summary),
  });
  return { setArchived, remove, reprocess };
}
